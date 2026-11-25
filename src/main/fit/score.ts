/**
 * A checkpoint, run against the arm it replaced.
 *
 * A fit that hands back `checkpoint.json` has produced a file, not a result. The result is what
 * happens when that file drives the environment over the same episodes the controller drove, and
 * `compareRuns` — the same arithmetic the Compare station uses — says whether the difference can be
 * told apart from the noise inside the two runs.
 *
 * Both arms are real attempts: they go through the application's own launcher, they are recorded in
 * the book, and their takes are read from disk by the application's reader. The baseline runs first
 * and the learned arm second, never together, because this machine has eight threads and a person
 * using them.
 */
import { statSync } from 'node:fs';
import path from 'node:path';
import type { AttemptRecord } from '../../shared/attempt.ts';
import type { LaunchPlan } from '../../shared/attempt.ts';
import type { RolloutPolicy } from '../../shared/rollout.ts';
import { rolloutArgv } from '../../shared/rollout.ts';
import { readTakes } from '../rollout/index.ts';
import { compareRuns, summarise, type RunComparison, type RunSummary } from '../rollout/compare.ts';

/** What a launcher has to be for this to work: the local one, or a test's stand-in. */
export interface ScoreLauncher {
  submit(plan: LaunchPlan): AttemptRecord;
  read(attemptId: string): AttemptRecord;
}

export interface FitScore {
  /** The file that was driven, by path, so the sentence can be checked against it. */
  readonly checkpoint: string;
  readonly learned: RunSummary;
  readonly baseline: RunSummary;
  readonly comparison: RunComparison;
  /** The two attempts, in the order they ran, so a reader can open either folder. */
  readonly attempts: readonly string[];
  readonly episodes: number;
}

const ENDED: readonly string[] = ['exited', 'refused', 'unknown'];

/**
 * The checkpoint, or a refusal that names the path.
 *
 * A fit whose output did not include a checkpoint is a fit that produced nothing to run, and the
 * sentence says which file was missing rather than reporting a zero coverage as a result.
 */
function checkpointAt(file: string): string {
  const found = statSync(file, { throwIfNoEntry: false });
  if (found === undefined || !found.isFile()) {
    throw new Error(`no checkpoint at ${file}: the fit produced no file to drive, so there is nothing to measure`);
  }
  return file;
}

export async function scoreFit(options: {
  readonly launcher: ScoreLauncher;
  readonly python: string;
  readonly repoRoot: string;
  readonly checkpoint: string;
  readonly into: string;
  /** The arm the checkpoint replaces. The shipped controller unless somebody says otherwise. */
  readonly baseline?: RolloutPolicy | undefined;
  readonly episodes: number;
  readonly seed?: number | undefined;
  /** The identity for each arm, so the surface's own naming scheme reaches the book. */
  readonly attemptId: (arm: string) => string;
  /** The runner itself, which a launcher records as the config it resolves against. */
  readonly runner: string;
}): Promise<FitScore> {
  const checkpoint = checkpointAt(path.resolve(options.checkpoint));
  const seed = options.seed ?? 1000;
  const attempts: string[] = [];

  const arm = async (name: string, policy: RolloutPolicy, extra: { checkpoint?: string }): Promise<RunSummary> => {
    const attemptId = options.attemptId(name);
    attempts.push(attemptId);
    const out = path.join(options.into, name);
    const plan: LaunchPlan = {
      attemptId,
      argv: rolloutArgv({
        python: options.python,
        repoRoot: options.repoRoot,
        episodes: options.episodes,
        seed,
        policy,
        out,
        ...extra,
      }),
      cwd: options.repoRoot,
      configFile: options.runner,
    };
    options.launcher.submit(plan);
    let record = options.launcher.read(attemptId);
    while (!ENDED.includes(record.state)) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      record = options.launcher.read(attemptId);
    }
    if (record.state !== 'exited' || record.exitCode !== 0) {
      throw new Error(
        `the ${name} arm did not finish: ${record.state} with exit ${String(record.exitCode)}. A comparison against a run that did not happen is not a comparison`,
      );
    }
    const takes = await readTakes(out);
    if (takes.length === 0) {
      throw new Error(`the ${name} arm wrote no takes into ${out}, so there is nothing to compare`);
    }
    return summarise(attemptId, takes);
  };

  const baseline = await arm('baseline', options.baseline ?? 'expert', {});
  const learned = await arm('learned', 'checkpoint', { checkpoint });

  return {
    checkpoint,
    learned,
    baseline,
    comparison: compareRuns(baseline, learned),
    attempts,
    episodes: options.episodes,
  };
}
