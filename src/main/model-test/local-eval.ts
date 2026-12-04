/**
 * Model tests on this machine (K31 Task 1.4), for Apple Silicon and Linux.
 *
 * The same job that runs on Kaggle runs here: `sim/kepler_model_test_kernel.py` with the install
 * skipped and LeRobot's interpreter named, writing straight into the run's folder. LeRobot 0.7.0
 * lives in its own environment, `<userData>/lerobot-venv`, built from a Python 3.12 or 3.13 on
 * first use with the extras the test needs and rebuilt when a later test needs more.
 *
 * On an Intel Mac this never runs: PyTorch 2.7+ has no wheel for it, and the start is refused with
 * "This Mac can't run current LeRobot (needs PyTorch 2.7+); use Kaggle."
 */
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { buildEnvironment, interpreterVersion, spawnRunner, usableEnvironment, environmentAt, type CommandRunner } from '../env/index.ts';
import { LEROBOT_ENV_FOLDER, LEROBOT_PYTHON_MIN, lerobotPackages, type EnvironmentMarker } from '../../shared/environment.ts';

/** Interpreters that can carry LeRobot 0.7.0 (3.12 or 3.13), in the order they are tried. */
export const LEROBOT_BASE_CANDIDATES: readonly string[] = [
  '/opt/homebrew/bin/python3.13',
  '/opt/homebrew/bin/python3.12',
  '/usr/local/bin/python3.13',
  '/usr/local/bin/python3.12',
  '/usr/bin/python3.13',
  '/usr/bin/python3.12',
  '/usr/bin/python3',
];

export async function findLerobotBase(candidates: readonly string[] = LEROBOT_BASE_CANDIDATES, run: CommandRunner = spawnRunner): Promise<string> {
  const tried: string[] = [];
  for (const candidate of candidates) {
    const version = await interpreterVersion(candidate, run).catch(() => null);
    tried.push(`${candidate} ${version === null ? 'is not there' : `is ${String(version[0])}.${String(version[1])}`}`);
    if (version !== null && version[0] === 3 && version[1] >= LEROBOT_PYTHON_MIN[1] && version[1] < 14) return candidate;
  }
  throw new Error(`LeRobot 0.7.0 needs Python 3.12 or 3.13 and none was found: ${tried.join(', ')}`);
}

/** The extras an existing LeRobot environment was built with, read from its marker. */
async function builtExtras(root: string): Promise<Set<string> | null> {
  const text = await readFile(environmentAt(root, LEROBOT_ENV_FOLDER).marker, 'utf8').catch(() => null);
  if (text === null) return null;
  const marker = JSON.parse(text) as EnvironmentMarker;
  const pin = marker.packages.find((entry) => entry.name.startsWith('lerobot['));
  const inside = pin === undefined ? null : /^lerobot\[([^\]]*)\]$/.exec(pin.name)?.[1];
  return inside === null || inside === undefined ? null : new Set(inside.split(',').filter((extra) => extra !== ''));
}

/**
 * An interpreter with LeRobot 0.7.0 and at least these extras: the existing environment when it
 * has them all, otherwise a rebuild with everything it had plus what this test needs.
 */
export async function prepareLerobot(
  root: string,
  extras: readonly string[],
  options: { readonly run?: CommandRunner; readonly candidates?: readonly string[] } = {},
): Promise<string> {
  const ready = await usableEnvironment(root, LEROBOT_ENV_FOLDER);
  const have = await builtExtras(root);
  if (ready !== null && have !== null && extras.every((extra) => have.has(extra))) return ready;
  const wanted = [...new Set([...(have ?? []), ...extras])].sort();
  const base = await findLerobotBase(options.candidates, options.run);
  return buildEnvironment({
    root,
    base,
    env: { folder: LEROBOT_ENV_FOLDER, pins: lerobotPackages(wanted) },
    ...(options.run === undefined ? {} : { run: options.run }),
  });
}

/** Run the job's file with LeRobot's interpreter; the exit code is the answer, the receipt the detail. */
export function runLocalJob(python: string, kernelFile: string, env: Readonly<Record<string, string>>): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(python, [kernelFile], { env: { ...process.env, ...env }, stdio: 'ignore' });
    child.on('error', () => resolve(127));
    child.on('close', (code) => resolve(code ?? 1));
  });
}

/** The local runner the service is given in the app. */
export function localRunner(root: string): { platform: string; prepare: (extras: readonly string[]) => Promise<string>; run: typeof runLocalJob } {
  return { platform: `${process.platform}-${process.arch}`, prepare: (extras) => prepareLerobot(root, extras), run: runLocalJob };
}
