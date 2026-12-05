import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { EpisodeRow } from '../model-test/score.ts';

/**
 * K31: results from an Isaac Lab-Arena experiment (NVIDIA, Apache-2.0), scored with Kepler's
 * statistics. Arena's EpisodeRecorderManager appends one JSON object per finished episode to
 * `episode_results[_rebuild<N>][_rank<R>].jsonl`, with the core fields
 *
 *   job_name, env_id, episode_in_env, seed, success (true, false or null), episode_length,
 *   language_instruction, timestamp, and replay_source_record_index when starts are replayed
 *
 * Arena itself prints a success rate per run. Kepler adds what it leaves out: an interval clustered
 * by job, and two checkpoints compared episode by episode on the same starts. An episode Arena
 * recorded without a success term (null) is left out and counted, never scored as a failure.
 *
 * Pairing: replayed starts pair by their source record; otherwise an episode is the same start in
 * another run when job, rebuild, environment and episode index match under the same seed, which is
 * how Arena's seeded resets are laid out.
 */

const RESULTS_FILE = /^episode_results(?:_rebuild(\d+))?(?:_rank(\d+))?\.jsonl$/;
const REPORT_DIR = 'report';
const MAX_FILES = 512;

export interface ArenaReading {
  readonly experiment: string;
  readonly jobs: readonly string[];
  readonly seed: number;
  readonly rows: readonly EpisodeRow[];
  /** Episodes recorded without a success term, left out. */
  readonly unscored: number;
  /** Lines that were not JSON objects, skipped. */
  readonly badLines: number;
  readonly files: readonly string[];
  readonly sha256: string;
}

async function resultsFiles(root: string, depth = 0): Promise<string[]> {
  if (depth > 6) return [];
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const found: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      if (depth === 0 && entry.name === REPORT_DIR) continue;
      found.push(...(await resultsFiles(full, depth + 1)));
    } else if (entry.isFile() && RESULTS_FILE.test(entry.name)) {
      found.push(full);
    }
    if (found.length > MAX_FILES) break;
  }
  return found.sort();
}

function int(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

/** Read every episode results file under an experiment folder, or one results file. */
export async function readArenaResults(target: string): Promise<ArenaReading> {
  const info = await stat(target).catch(() => null);
  if (info === null) throw new Error(`${target} does not exist`);
  const files = info.isDirectory() ? await resultsFiles(target) : RESULTS_FILE.test(path.basename(target)) ? [target] : [];
  if (files.length === 0) throw new Error('No Isaac Lab-Arena episode results here: Arena writes episode_results*.jsonl in the experiment output folder');
  const hash = createHash('sha256');
  const rows: EpisodeRow[] = [];
  let unscored = 0;
  let badLines = 0;
  const seeds = new Set<number>();
  for (const file of files) {
    const name = RESULTS_FILE.exec(path.basename(file))!;
    const rebuild = name[1] === undefined ? 0 : Number(name[1]);
    const text = await readFile(file, 'utf8');
    hash.update(`${path.relative(info.isDirectory() ? target : path.dirname(target), file)}\n${text}`);
    for (const line of text.split('\n')) {
      if (line.trim() === '') continue;
      let record: Record<string, unknown>;
      try {
        const parsed = JSON.parse(line) as unknown;
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('not an object');
        record = parsed as Record<string, unknown>;
      } catch {
        badLines += 1;
        continue;
      }
      const env = int(record['env_id']);
      const episode = int(record['episode_in_env']);
      if (env === null || episode === null) {
        badLines += 1;
        continue;
      }
      const success = record['success'];
      if (typeof success !== 'boolean') {
        unscored += 1;
        continue;
      }
      const seed = int(record['seed']);
      if (seed !== null) seeds.add(seed);
      const job = typeof record['job_name'] === 'string' && /^[\w.:-]{1,64}$/.test(record['job_name']) ? record['job_name'] : 'default';
      const replay = int(record['replay_source_record_index']);
      /** One number per start: the replayed record, or rebuild, environment and episode in that order. */
      const start = replay ?? rebuild * 100_000_000 + env * 100_000 + episode;
      rows.push({
        label: 'a',
        task_group: job,
        task_id: 0,
        episode: rows.length,
        seed: start,
        success,
        sum_reward: success ? 1 : 0,
        max_reward: success ? 1 : 0,
        video: null,
      });
    }
  }
  if (rows.length === 0) throw new Error(`Arena recorded ${String(unscored)} episodes but none with a success term, so there is nothing to score`);
  const keys = new Set(rows.map((row) => `${String(row.task_group)}/${String(row.seed)}`));
  if (keys.size !== rows.length) throw new Error('Two episodes in these results claim the same start; were two experiments mixed in one folder?');
  return {
    experiment: path.basename(info.isDirectory() ? target : path.dirname(target)),
    jobs: [...new Set(rows.map((row) => String(row.task_group)))].sort(),
    seed: seeds.size === 1 ? [...seeds][0]! : 0,
    rows,
    unscored,
    badLines,
    files: files.map((file) => path.relative(info.isDirectory() ? target : path.dirname(target), file)),
    sha256: hash.digest('hex'),
  };
}

/** The benchmark an import is filed under: its jobs, so two runs of the same jobs compare. */
export function arenaBenchmark(reading: ArenaReading): string {
  const joined = reading.jobs.join('+');
  return `arena:${joined.length <= 120 ? joined : `${joined.slice(0, 100)}+${String(reading.jobs.length)}-jobs`}`;
}

/** Write the results as a Kepler result folder: receipt, rows, a LeRobot-shaped summary, the originals. */
export async function writeArenaFolder(target: string, into: string, runId: string, modelName: string | null): Promise<{ folder: string; reading: ArenaReading }> {
  const reading = await readArenaResults(target);
  const folder = path.join(into, runId);
  await mkdir(path.join(folder, 'runs', 'a', 'round-0'), { recursive: true });
  const base = (await stat(target)).isDirectory() ? target : path.dirname(target);
  for (const file of reading.files) {
    const copy = path.join(folder, 'source', file);
    await mkdir(path.dirname(copy), { recursive: true });
    await copyFile(path.join(base, file), copy);
  }
  const model = modelName ?? reading.experiment;
  const successes = reading.rows.filter((row) => row.success).length;
  const perJob = reading.jobs.map((job) => reading.rows.filter((row) => row.task_group === job).length);
  await writeFile(
    path.join(folder, 'run.json'),
    `${JSON.stringify(
      {
        run: runId,
        status: 'done',
        config: {
          pin: 'isaac-lab-arena',
          seed: reading.seed,
          episodesPerTask: Math.max(...perJob),
          benchmark: { id: arenaBenchmark(reading) },
          models: [{ label: 'a', id: model, revision: `results:${reading.sha256.slice(0, 16)}`, name: model }],
        },
        stop: null,
        source: { kind: 'isaac-lab-arena', experiment: reading.experiment, files: reading.files, sha256: reading.sha256, unscored: reading.unscored, badLines: reading.badLines },
      },
      null,
      2,
    )}\n`,
  );
  await writeFile(path.join(folder, 'kepler_episodes.json'), `${JSON.stringify({ version: 1, run: runId, rows: reading.rows }, null, 2)}\n`);
  await writeFile(path.join(folder, 'runs', 'a', 'round-0', 'eval_info.json'), `${JSON.stringify({ overall: { n_success: successes, n_episodes: reading.rows.length }, source: 'isaac-lab-arena' }, null, 2)}\n`);
  return { folder, reading };
}

export function arenaSentence(reading: ArenaReading): { line: string; sentence: string } {
  const left = reading.unscored === 0 ? '' : ` ${String(reading.unscored)} episode${reading.unscored === 1 ? '' : 's'} had no success term and are left out, not counted as failures.`;
  const bad = reading.badLines === 0 ? '' : ` ${String(reading.badLines)} line${reading.badLines === 1 ? ' was' : 's were'} not an episode record and skipped.`;
  return {
    line: 'Imported from Isaac Lab-Arena',
    sentence: `${reading.experiment}: ${String(reading.rows.length)} episodes across ${String(reading.jobs.length)} job${reading.jobs.length === 1 ? '' : 's'} read from ${String(reading.files.length)} results file${reading.files.length === 1 ? '' : 's'} (sha256 ${reading.sha256.slice(0, 12)}…) and scored by Kepler, each job a cluster.${left}${bad}`,
  };
}
