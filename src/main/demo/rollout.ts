/**
 * Launches a rollout through the application's own launcher and reads what came back.
 *
 * This is the acceptance for step 27, and it is deliberately not a shortcut: the attempt is
 * submitted by `Launcher.submit`, the child is a real python stepping a real environment, the
 * lines are the launcher's own, and the takes are read from disk by the application's reader.
 * A runner that only works while a folder in `/tmp` survives is a stub with a straight face, so
 * this takes the interpreter from the caller and refuses plainly when it is not there.
 */
import os from 'node:os';
import path from 'node:path';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { Launcher } from '../launch/index.ts';
import { AttemptBook } from '../attempts/index.ts';
import { writeFile } from 'node:fs/promises';
import { readTakes, type Take } from '../rollout/index.ts';
import { compareRuns, summarise, type RunComparison } from '../rollout/compare.ts';
import { rolloutArgv, type RolloutRequest } from '../../shared/rollout.ts';
import { simScripts, simRoots } from '../sim/index.ts';

export interface RolloutRun {
  /** Two runs of the same environment that differ by one parameter, and what can be said. */
  readonly comparison: RunComparison;
  readonly attempts: number;
  readonly takes: readonly Take[];
  readonly exitCode: number | null;
  readonly state: string;
  readonly lines: number;
  readonly argv: readonly string[];
  readonly wallMs: number;
  readonly load: readonly number[];
  readonly successes: number;
  readonly meanCoverage: number;
  readonly bestCoverage: number;
}

export async function runRolloutLab(options: {
  readonly python: string;
  readonly repoRoot: string;
  readonly episodes: number;
}): Promise<RolloutRun> {
  await access(options.python).catch(() => {
    throw new Error(`no interpreter at ${options.python}: this harness never invents one`);
  });
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'kepler-rollout-'));
  const book = new AttemptBook({ file: path.join(workspace, 'attempts.db') });
  const events: string[] = [];
  const launcher = new Launcher({ book, onEvent: (_id, event) => events.push(event.kind) });
  try {
    const request: RolloutRequest = {
      python: options.python,
      repoRoot: options.repoRoot,
      episodes: options.episodes,
      seed: 1000,
      policy: 'expert',
      out: path.join(workspace, 'takes'),
    };
    const started = Date.now();
    const plan = {
      attemptId: 'rollout-lab',
      argv: rolloutArgv(request),
      cwd: options.repoRoot,
      configFile: simScripts(simRoots({ packaged: false, resourcesPath: '', cwd: options.repoRoot })).rollout,
    };
    launcher.submit(plan);

    /**
     * The launcher never holds a promise open for the caller, so the record is read until the
     * attempt has ended. A poll here is honest: the surface does the same thing on a timer.
     */
    let record = launcher.read(plan.attemptId);
    while (record.state === 'starting' || record.state === 'running') {
      await new Promise((resolve) => setTimeout(resolve, 100));
      record = launcher.read(plan.attemptId);
    }

    const takes = await readTakes(request.out);

    /**
     * The loop's other half: the same run again with one parameter moved, compared with the
     * arithmetic that already exists rather than with an opinion about two numbers.
     */
    const moved = path.join(workspace, 'expert-moved.json');
    await writeFile(moved, JSON.stringify({ torque_gain: 20 }));
    const secondPlan = {
      ...plan,
      attemptId: 'rollout-lab-moved',
      argv: rolloutArgv({ ...request, out: path.join(workspace, 'takes-moved'), config: moved }),
    };
    launcher.submit(secondPlan);
    let second = launcher.read(secondPlan.attemptId);
    while (second.state === 'starting' || second.state === 'running') {
      await new Promise((resolve) => setTimeout(resolve, 100));
      second = launcher.read(secondPlan.attemptId);
    }
    const moved_ = await readTakes(path.join(workspace, 'takes-moved'));
    const comparison = compareRuns(summarise(plan.attemptId, takes), summarise(secondPlan.attemptId, moved_));

    const coverage = takes.map((take) => take.coverage);
    return {
      comparison,
      attempts: 2,
      takes,
      exitCode: record.exitCode,
      state: record.state,
      lines: record.lines,
      argv: plan.argv,
      wallMs: Date.now() - started,
      load: os.loadavg(),
      successes: takes.filter((take) => take.success).length,
      meanCoverage: coverage.length === 0 ? 0 : coverage.reduce((sum, value) => sum + value, 0) / coverage.length,
      bestCoverage: coverage.length === 0 ? 0 : Math.max(...coverage),
    };
  } finally {
    book.close();
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
  }
}
