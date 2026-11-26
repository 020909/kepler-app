/**
 * The hypothesis files on disk, read and tested.
 *
 * `kepler test` and the window call this, and neither has a second copy of the arithmetic: the
 * files are parsed here, the rows are read here, and the verdict comes from `shared/hypothesis`,
 * which is pure. A belief that is tested by one code path in CI and another in the app is two
 * beliefs wearing one name.
 *
 * A file that cannot be parsed is a refusal naming its line rather than a hypothesis silently
 * skipped: a belief that disappears from the run is a belief somebody will think was tested.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parseDocument } from 'yaml';
import { readTakes, type Take } from '../rollout/index.ts';
import {
  evaluate,
  parseCondition,
  verdictLine,
  type EpisodeRow,
  type Hypothesis,
  type HypothesisEvidence,
  type HypothesisResult,
} from '../../shared/hypothesis.ts';

export interface HypothesisFile extends Hypothesis {
  /** The file it came from, so a refusal or a verdict can name it. */
  readonly file: string;
}

export interface TestedHypothesis {
  readonly hypothesis: HypothesisFile;
  readonly result: HypothesisResult;
  /** The line a person reads, in the shape the spec prints. */
  readonly line: string;
}

export interface HypothesisFolder {
  readonly files: readonly HypothesisFile[];
  /** One sentence per file that could not be read, naming the file and the reason. */
  readonly refusals: readonly string[];
  readonly tested: readonly TestedHypothesis[];
  /** The digest of the corpus every file in the folder was tested against. */
  readonly corpus: string;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/**
 * One file, as a hypothesis or as the sentence that says why it is not one.
 *
 * The parser collects syntax errors instead of throwing, so they are raised here rather than
 * left to look like an empty file: a hypothesis whose YAML does not parse is not a hypothesis
 * with no predicate.
 */
export function parseHypothesis(source: string, file: string): { hypothesis: HypothesisFile | null; refusal: string | null } {
  const document = parseDocument(source);
  if (document.errors.length > 0) {
    const first = document.errors[0]!;
    return { hypothesis: null, refusal: `${path.basename(file)}: ${first.message}` };
  }
  const body = document.toJS() as Record<string, unknown> | null;
  if (body === null || typeof body !== 'object') {
    return { hypothesis: null, refusal: `${path.basename(file)}: the file holds no fields` };
  }

  const id = text(body['id']);
  const claim = text(body['claim']);
  const scope = text(body['scope']);
  const predicate = text(body['predicate']);
  const discriminator = text(body['discriminator']);
  const missing = [
    id === null ? 'id' : null,
    claim === null ? 'claim' : null,
    scope === null ? 'scope' : null,
    predicate === null ? 'predicate' : null,
    discriminator === null ? 'discriminator' : null,
  ].filter((name): name is string => name !== null);
  if (missing.length > 0) {
    return { hypothesis: null, refusal: `${path.basename(file)}: a hypothesis needs ${missing.join(', ')}` };
  }

  const parsed = parseCondition(predicate!);
  if (parsed.condition === null) {
    return { hypothesis: null, refusal: `${path.basename(file)}: ${parsed.refusal ?? 'the predicate does not parse'}` };
  }

  const threshold = typeof body['threshold'] === 'number' ? body['threshold'] : 0.2;
  const direction = body['direction'] === 'lower' ? 'lower' : 'higher';
  const evidence = evidenceOf(body['evidence']);
  return {
    hypothesis: {
      id: id!,
      claim: claim!,
      scope: resolveScope(scope!, file),
      condition: parsed.condition,
      discriminator: discriminator!,
      direction,
      threshold,
      evidence,
      file,
    },
    refusal: null,
  };
}

function evidenceOf(raw: unknown): HypothesisEvidence | null {
  if (raw === null || typeof raw !== 'object') return null;
  const body = raw as Record<string, unknown>;
  const corpus = text(body['corpus']);
  const testedAt = text(body['tested_at']);
  if (corpus === null || testedAt === null) return null;
  const interval = Array.isArray(body['interval']) && body['interval'].length === 2
    ? ([Number(body['interval'][0]), Number(body['interval'][1])] as const)
    : null;
  return {
    corpus,
    testedAt,
    subset: text(body['subset']) ?? '0/0',
    complement: text(body['complement']) ?? '0/0',
    interval: interval !== null && interval.every((value) => Number.isFinite(value)) ? interval : null,
  };
}

/** A relative scope resolves against the hypothesis file, so a folder can be moved together. */
function resolveScope(scope: string, file: string): string {
  return path.isAbsolute(scope) ? scope : path.resolve(path.dirname(file), scope);
}

/** A take, as a flat record a predicate can read. Absent fields stay absent rather than zero. */
export function rowsOf(takes: readonly Take[]): EpisodeRow[] {
  return takes.map((take) => {
    const fields: Record<string, number | string | boolean> = {
      episode: take.episode,
      seed: take.seed,
      success: take.success,
      coverage: take.coverage,
      best_coverage: take.bestCoverage,
      steps: take.steps,
      env: take.env,
      policy: take.policy,
    };
    for (const [name, value] of Object.entries(take.params)) fields[`param.${name}`] = value;
    return { fields };
  });
}

/** A digest of the rows, in a stable order, so "the corpus moved" is a fact rather than a hunch. */
export function corpusDigest(rows: readonly EpisodeRow[]): string {
  const canonical = rows
    .map((row) => Object.keys(row.fields).sort().map((key) => `${key}=${String(row.fields[key])}`).join(';'))
    .sort()
    .join('\n');
  return `sha256:${createHash('sha256').update(canonical).digest('hex').slice(0, 16)}`;
}

/** Every `*.yaml` in a folder, tested against the corpus its own scope names. */
export async function testFolder(folder: string, nowMs: number = Date.now()): Promise<HypothesisFolder> {
  const names = (await readdir(folder).catch(() => [] as string[])).filter((name) => /\.ya?ml$/.test(name)).sort();
  const files: HypothesisFile[] = [];
  const refusals: string[] = [];
  for (const name of names) {
    const file = path.join(folder, name);
    const parsed = parseHypothesis(await readFile(file, 'utf8'), file);
    if (parsed.hypothesis === null) {
      if (parsed.refusal !== null) refusals.push(parsed.refusal);
      continue;
    }
    files.push(parsed.hypothesis);
  }

  const tested: TestedHypothesis[] = [];
  const digests = new Map<string, string>();
  for (const hypothesis of files) {
    const takes = await readTakes(hypothesis.scope);
    const rows = rowsOf(takes);
    const digest = corpusDigest(rows);
    digests.set(hypothesis.scope, digest);
    const result = evaluate(hypothesis, rows, digest);
    tested.push({ hypothesis, result, line: verdictLine(hypothesis, result, nowMs) });
  }

  return {
    files,
    refusals,
    tested,
    corpus: [...new Set(digests.values())].join(', ') || corpusDigest([]),
  };
}

/** What the exit code means, so CI and a person read the same rule. */
export function exitCodeOf(folder: HypothesisFolder): number {
  if (folder.tested.some((entry) => entry.result.verdict === 'refuted')) return 1;
  if (folder.tested.some((entry) => entry.result.verdict === 'stale')) return 2;
  if (folder.refusals.length > 0) return 3;
  return 0;
}
