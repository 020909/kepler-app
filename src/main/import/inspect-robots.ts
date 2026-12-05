/**
 * Inspect Robots logs, read with Kepler's statistics (K31).
 *
 * Inspect Robots (Robocurve, MIT) runs any policy on any robot or simulator and writes one JSON log
 * per evaluation (schema versions 1 to 3): `eval` says what ran (task, policy, embodiment, seed),
 * and `samples` holds one entry per scene with `epochs`, one score dict per trial, a score being a
 * number or null for an abstention or an errored trial. It reports per-run metrics only.
 *
 * Kepler turns a log into a result folder it already knows how to read: every trial is a row keyed
 * by (task:scene, trial), each scene is a cluster for the interval, and two logs of the same
 * benchmark compare trial by trial. A trial with no score is counted as errored and left out, never
 * as a failure. A score of 0.5 or more is a success (scores are 0/1 for success graders; a partial
 * credit score is cut at the midpoint, and the sentence says so).
 */
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { EpisodeRow } from '../model-test/score.ts';

export interface InspectSample {
  readonly scene_id?: string | number;
  readonly status?: string;
  readonly epochs?: readonly (Record<string, number | null> | null)[];
  readonly scene_metadata?: Record<string, unknown>;
}

export interface InspectLog {
  readonly version?: number;
  readonly status?: string;
  readonly eval?: {
    readonly task?: string;
    readonly policy?: string;
    readonly embodiment?: string;
    readonly seed?: number | null;
    readonly policy_checkpoint?: string | null;
    readonly benchmark?: { readonly name?: string; readonly version?: string } | null;
  };
  readonly samples?: readonly InspectSample[];
}

export interface InspectReading {
  readonly task: string;
  readonly policy: string;
  readonly embodiment: string | null;
  readonly checkpoint: string | null;
  readonly scoreKey: string;
  readonly rows: readonly EpisodeRow[];
  readonly errored: number;
  readonly continuous: boolean;
  readonly sha256: string;
}

const SUPPORTED = new Set([1, 2, 3]);

/** The score a trial is judged by: `success` when the grader gives one, otherwise the only (or first) key. */
function scoreKeyOf(samples: readonly InspectSample[]): string | null {
  const keys = new Set<string>();
  for (const sample of samples) for (const trial of sample.epochs ?? []) if (trial !== null) for (const key of Object.keys(trial)) keys.add(key);
  if (keys.has('success')) return 'success';
  return [...keys].sort()[0] ?? null;
}

export function readInspectLog(text: string): InspectReading {
  let log: InspectLog;
  try {
    log = JSON.parse(text) as InspectLog;
  } catch {
    throw new Error('this file is not JSON, so it is not an Inspect Robots log');
  }
  if (typeof log.version !== 'number' || !SUPPORTED.has(log.version)) {
    throw new Error(`this log is schema version ${String(log.version)}, and Kepler reads Inspect Robots logs of versions 1 to 3`);
  }
  if (log.status !== undefined && log.status !== 'success') {
    throw new Error(`this evaluation ended "${log.status}", and a partial run is never scored`);
  }
  const samples = log.samples ?? [];
  const task = log.eval?.benchmark?.name ?? log.eval?.task ?? 'inspect';
  const key = scoreKeyOf(samples);
  if (key === null) throw new Error('this log has no scored trials');
  const rows: EpisodeRow[] = [];
  let errored = 0;
  let continuous = false;
  for (const [index, sample] of samples.entries()) {
    const scene = String(sample.scene_id ?? index);
    for (const [trial, scores] of (sample.epochs ?? []).entries()) {
      const value = scores?.[key];
      if (value === null || value === undefined || !Number.isFinite(value)) {
        errored += 1;
        continue;
      }
      if (value !== 0 && value !== 1) continuous = true;
      rows.push({
        label: 'a',
        task_group: `${task}:${scene}`,
        task_id: 0,
        episode: trial,
        seed: trial,
        success: value >= 0.5,
        sum_reward: value,
        max_reward: value,
        video: null,
      });
    }
  }
  if (rows.length === 0) throw new Error('every trial in this log errored or abstained, so there is nothing to score');
  return {
    task,
    policy: log.eval?.policy ?? 'policy',
    embodiment: log.eval?.embodiment ?? null,
    checkpoint: log.eval?.policy_checkpoint ?? null,
    scoreKey: key,
    rows,
    errored,
    continuous,
    sha256: createHash('sha256').update(text).digest('hex'),
  };
}

/** Write the log as a Kepler result folder: the receipt, the rows, a LeRobot-shaped summary, the original. */
export async function writeInspectFolder(file: string, into: string, runId: string): Promise<{ folder: string; reading: InspectReading }> {
  const text = await readFile(file, 'utf8');
  const reading = readInspectLog(text);
  const folder = path.join(into, `${runId}`);
  await mkdir(path.join(folder, 'runs', 'a', 'round-0'), { recursive: true });
  await mkdir(path.join(folder, 'source'), { recursive: true });
  await copyFile(file, path.join(folder, 'source', path.basename(file)));
  const successes = reading.rows.filter((row) => row.success).length;
  const scenes = new Set(reading.rows.map((row) => row.task_group)).size;
  const benchmark = `inspect:${reading.task}`;
  await writeFile(
    path.join(folder, 'run.json'),
    `${JSON.stringify(
      {
        run: runId,
        status: 'done',
        config: {
          pin: 'inspect-robots',
          seed: 0,
          episodesPerTask: Math.max(...[...new Set(reading.rows.map((row) => row.task_group))].map((group) => reading.rows.filter((row) => row.task_group === group).length)),
          benchmark: { id: benchmark },
          models: [{ label: 'a', id: reading.policy, revision: reading.checkpoint ?? `log:${reading.sha256.slice(0, 16)}`, name: reading.policy }],
        },
        stop: null,
        source: { kind: 'inspect-robots', file: path.basename(file), sha256: reading.sha256, scoreKey: reading.scoreKey, errored: reading.errored, embodiment: reading.embodiment, scenes },
      },
      null,
      2,
    )}\n`,
  );
  await writeFile(path.join(folder, 'kepler_episodes.json'), `${JSON.stringify({ version: 1, run: runId, rows: reading.rows }, null, 2)}\n`);
  await writeFile(
    path.join(folder, 'runs', 'a', 'round-0', 'eval_info.json'),
    `${JSON.stringify({ overall: { n_success: successes, n_episodes: reading.rows.length }, source: 'inspect-robots' }, null, 2)}\n`,
  );
  return { folder, reading };
}

/** The line and sentence a person reads about an import. */
export function importSentence(reading: InspectReading): { line: string; sentence: string } {
  const errored = reading.errored === 0 ? '' : ` ${String(reading.errored)} trial${reading.errored === 1 ? '' : 's'} errored or abstained and are left out, not counted as failures.`;
  const cut = reading.continuous ? ` Scores were partial credit ("${reading.scoreKey}"), cut at 0.5 for success.` : '';
  return {
    line: 'Imported from Inspect Robots',
    sentence: `${reading.policy}${reading.embodiment === null ? '' : ` on ${reading.embodiment}`}, ${String(reading.rows.length)} trials read from the log (sha256 ${reading.sha256.slice(0, 12)}…) and scored by Kepler, each scene a cluster.${errored}${cut}`,
  };
}
