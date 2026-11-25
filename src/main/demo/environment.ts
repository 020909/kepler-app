/**
 * The environment, built for real and then used by a real run.
 *
 * This is the acceptance for the step, and it does the whole chain rather than a piece of it:
 * build an environment under a throwaway data directory with the real installer, resolve the
 * interpreter the way a run does, and start one episode with it. A harness that stubbed the
 * install would prove the plumbing and nothing about whether a stranger's machine can run a
 * simulation.
 */
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { Launcher } from '../launch/index.ts';
import { AttemptBook } from '../attempts/index.ts';
import { readTakes, type Take } from '../rollout/index.ts';
import { rolloutArgv } from '../../shared/rollout.ts';
import { BASE_CANDIDATES, buildEnvironment, environmentAt, findBase, resolveInterpreter, usableEnvironment } from '../env/index.ts';
import type { EnvProgress } from '../../shared/environment.ts';
import { simScripts, type SimRoots } from '../sim/index.ts';

export interface EnvironmentRun {
  readonly built: boolean;
  readonly steps: readonly string[];
  readonly python: string;
  readonly takes: readonly Take[];
  readonly state: string;
  readonly exitCode: number | null;
  readonly buildMs: number;
  readonly runMs: number;
  readonly load: readonly number[];
  readonly base: string;
  readonly baseVersion: string;
  readonly tried: readonly { readonly command: string; readonly version: string | null }[];
}

export async function runEnvironmentLab(options: {
  /** A configured interpreter, or null to find the first one this machine has that fits. */
  readonly base: string | null;
  /**
   * Where the runner lives, resolved by the caller the way the application resolves it.
   *
   * This used to be `process.cwd()`, which is the repository while a developer runs the harness and
   * is whatever folder a stranger launched the installed app from — so the lab could only ever pass
   * from a checkout. A packaged Kepler ships its own `sim/` inside the bundle, and a harness that
   * cannot find it cannot say whether an installed app can run anything.
   */
  readonly roots: SimRoots;
  readonly episodes: number;
}): Promise<EnvironmentRun> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kepler-env-lab-'));
  const steps: string[] = [];
  const report = (progress: EnvProgress): void => {
    if (progress.kind === 'step') steps.push(progress.text);
    else if (progress.kind === 'done') steps.push(`built: ${progress.python}`);
    else if (progress.kind === 'failed') steps.push(`failed: ${progress.reason}`);
  };
  try {
    /** Nothing there to begin with, which is the state a stranger's machine is in. */
    const before = await usableEnvironment(root);
    const chosen = options.base === null ? await findBase(BASE_CANDIDATES) : { base: options.base, version: 'given', tried: [] };
    const started = Date.now();
    const python = await buildEnvironment({ root, base: chosen.base }, report);
    const buildMs = Date.now() - started;

    /** Resolved the way a run resolves it: what was configured, then what was built. */
    const resolved = await resolveInterpreter(root);

    const book = new AttemptBook({ file: path.join(root, 'attempts.db') });
    const launcher = new Launcher({ book });
    const out = path.join(root, 'takes');
    const plan = {
      attemptId: 'env-lab',
      argv: rolloutArgv({
        python: resolved,
        repoRoot: options.roots.root,
        episodes: options.episodes,
        seed: 1000,
        policy: 'expert',
        out,
      }),
      cwd: options.roots.root,
      configFile: simScripts(options.roots).rollout,
    };
    const runStarted = Date.now();
    launcher.submit(plan);
    let record = launcher.read(plan.attemptId);
    while (record.state === 'starting' || record.state === 'running') {
      await new Promise((resolve) => setTimeout(resolve, 100));
      record = launcher.read(plan.attemptId);
    }
    const runMs = Date.now() - runStarted;
    const takes = await readTakes(out);
    book.close();

    return {
      built: before === null,
      steps,
      python: resolved === python && resolved === environmentAt(root).python ? resolved : `${resolved} (unexpected)`,
      takes,
      state: record.state,
      exitCode: record.exitCode,
      buildMs,
      runMs,
      load: os.loadavg(),
      base: chosen.base,
      baseVersion: chosen.version,
      tried: chosen.tried,
    };
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => undefined);
  }
}
