/**
 * Finding the fossils and reading them without trusting them.
 *
 * Three things happen in real labs and all three would corrupt an ordering
 * silently, so each is detected rather than assumed away: a directory with neither
 * folder, a file caught half written, and a machine whose clock moved backwards
 * between two attempts.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type {
  ClockSource,
  FileStatus,
  FossilKind,
  TrainConfigSummary,
} from '../../shared/fossil.ts';
import { hashFileInline } from '../hashing/blake3.ts';

export interface FoundFile {
  readonly absolutePath: string;
  readonly relativePath: string;
  readonly kind: FossilKind;
}

const CONFIG_FILE = 'train_config.json';
const EVAL_FILE = 'eval_info.json';

/**
 * Every training config and evaluation under a root, following the layout of
 * `outputs/<kind>/<date>/<time>_<job>/` when it is there and finding the files
 * wherever they are when it is not, because a copied evaluation is still an
 * evaluation.
 */
export async function findFossils(root: string): Promise<FoundFile[]> {
  const found: FoundFile[] = [];

  async function walk(relative: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(path.join(root, relative), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const next = relative === '' ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name === '.git' || entry.name === 'node_modules') continue;
        await walk(next);
      } else if (entry.isFile()) {
        if (entry.name === CONFIG_FILE) found.push({ absolutePath: path.join(root, next), relativePath: next, kind: 'train' });
        else if (entry.name === EVAL_FILE) found.push({ absolutePath: path.join(root, next), relativePath: next, kind: 'eval' });
      }
    }
  }

  await walk('');
  return found.sort((a, b) => (a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0));
}

const DIRECTORY_STAMP = /(?:^|\/)(\d{4}-\d{2}-\d{2})\/(\d{2}-\d{2}-\d{2})_([^/]+)(?:\/|$)/;

export interface JobStamp {
  readonly stamp: string | null;
  readonly job: string;
  /** Milliseconds in the machine's own zone, from the directory name only. */
  readonly atMs: number | null;
}

/**
 * The job's name and the time it claims, from the path the lab's launcher wrote.
 * The time is read as local to the machine that wrote it, which is all the name
 * can mean: no zone is recorded in it, and inventing one would be a lie about a
 * measurement.
 */
export function readJobStamp(relativePath: string, fallbackName: string): JobStamp {
  const match = DIRECTORY_STAMP.exec(relativePath);
  if (!match) {
    return { stamp: null, job: fallbackName, atMs: null };
  }
  const [, date, time, job] = match as unknown as [string, string, string, string];
  const stamp = `${date}/${time}`;
  const atMs = Date.parse(`${date}T${time.replace(/-/g, ':')}`);
  return { stamp, job, atMs: Number.isNaN(atMs) ? null : atMs };
}

export function compareStamps(a: { stamp: string | null }, b: { stamp: string | null }): number {
  if (a.stamp === b.stamp) return 0;
  if (a.stamp === null) return 1;
  if (b.stamp === null) return -1;
  return a.stamp < b.stamp ? -1 : 1;
}

export interface ParsedFile<T> {
  readonly status: FileStatus;
  readonly value: T | null;
  readonly note: string | null;
  readonly size: number;
  readonly mtimeMs: number;
  readonly hash: string;
}

/**
 * Reads a fossil and hashes the bytes it read. A file caught mid write is a
 * partial, named as one: its bytes are hashed because the file existed, its content
 * is not trusted, and the ingest continues.
 */
export async function readFossil<T>(absolutePath: string): Promise<ParsedFile<T>> {
  const { size, mtimeMs } = await stat(absolutePath);
  const bytes = await readFile(absolutePath);
  const hash = await hashFileInline(absolutePath).then((result) => result.hex);

  if (bytes.length === 0) {
    return { status: 'unreadable', value: null, note: 'the file is empty, which is a write that did not finish', size, mtimeMs, hash };
  }

  let text: string;
  try {
    text = bytes.toString('utf8');
  } catch {
    return { status: 'unreadable', value: null, note: 'the file does not decode as text', size, mtimeMs, hash };
  }

  try {
    return { status: 'read', value: JSON.parse(text) as T, note: null, size, mtimeMs, hash };
  } catch (error) {
    const message = error instanceof SyntaxError ? error.message : String(error);
    return {
      status: 'partial',
      value: null,
      note: `the file does not parse as JSON, so it was read while it was being written (${message})`,
      size,
      mtimeMs,
      hash,
    };
  }
}

function numberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

export function summariseTrainConfig(raw: unknown): TrainConfigSummary {
  const config = (raw ?? {}) as Record<string, unknown>;
  const dataset = (config['dataset'] ?? {}) as Record<string, unknown>;
  const policy = (config['policy'] ?? {}) as Record<string, unknown>;
  const evalConfig = (config['eval'] ?? {}) as Record<string, unknown>;
  return {
    datasetRepo: stringOrNull(dataset['repo_id']),
    datasetRevision: stringOrNull(dataset['revision']),
    policyType: stringOrNull(policy['type']),
    batchSize: numberOrNull(config['batch_size']),
    steps: numberOrNull(config['steps']),
    seed: numberOrNull(config['seed']),
    resume: typeof config['resume'] === 'boolean' ? config['resume'] : null,
    evalFreq: numberOrNull(evalConfig['freq']) ?? numberOrNull(config['eval_freq']),
    outputDir: stringOrNull(config['output_dir']),
    jobName: stringOrNull(config['job_name']),
  };
}

export interface EvalSummary {
  readonly rollouts: number;
  readonly successes: number;
  readonly rate: number;
  readonly seedMin: number | null;
  readonly seedMax: number | null;
  readonly seedsContiguous: boolean;
  readonly evalSeconds: number | null;
  readonly statedRate: number | null;
  readonly perEpisode: readonly {
    episodeIx: number;
    seed: number;
    success: boolean;
    sumReward: number;
    maxReward: number;
  }[];
}

/**
 * Reads an evaluation the way it is actually written: `per_episode` with a seed on
 * every rollout and an `aggregated` block that already claims a rate. The rate is
 * recomputed from the rollouts rather than taken from the summary, and the summary
 * is kept so a disagreement can be shown instead of hidden.
 */
export function summariseEvalInfo(raw: unknown): EvalSummary | null {
  const info = (raw ?? {}) as Record<string, unknown>;
  const episodes = info['per_episode'];
  if (!Array.isArray(episodes)) return null;

  const parsed = episodes.map((entry) => {
    const row = entry as Record<string, unknown>;
    return {
      episodeIx: numberOrNull(row['episode_ix']) ?? numberOrNull(row['episode_index']) ?? 0,
      seed: numberOrNull(row['seed']) ?? Number.NaN,
      success: row['success'] === true,
      sumReward: numberOrNull(row['sum_reward']) ?? Number.NaN,
      maxReward: numberOrNull(row['max_reward']) ?? Number.NaN,
    };
  });

  const successes = parsed.filter((entry) => entry.success).length;
  const seeds = parsed.map((entry) => entry.seed).filter((seed) => Number.isFinite(seed));
  const seedMin = seeds.length > 0 ? Math.min(...seeds) : null;
  const seedMax = seeds.length > 0 ? Math.max(...seeds) : null;
  const contiguous =
    seeds.length === parsed.length &&
    seedMin !== null &&
    seedMax !== null &&
    new Set(seeds).size === seeds.length &&
    seedMax - seedMin + 1 === seeds.length;

  const aggregated = (info['aggregated'] ?? {}) as Record<string, unknown>;
  return {
    rollouts: parsed.length,
    successes,
    rate: parsed.length === 0 ? 0 : Number(((successes / parsed.length) * 100).toFixed(1)),
    seedMin,
    seedMax,
    seedsContiguous: contiguous,
    evalSeconds: numberOrNull(aggregated['eval_s']),
    statedRate: numberOrNull(aggregated['pc_success']),
    perEpisode: parsed,
  };
}

export { clockSourceOf };

function clockSourceOf(stamp: string | null): ClockSource {
  return stamp === null ? 'file-time' : 'directory-name';
}
