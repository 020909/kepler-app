// @vitest-environment node
/**
 * The replay is bounded and cancellable: an abandoned comparison must not leave a stepping process.
 *
 * A worker mid-solve does not notice a closed pipe until it writes again, so the cancellation path
 * kills the process group rather than waiting for a polite exit. The proof is the process id: the
 * test records each worker as it starts, cancels one second into a thirty-second run, and then asks
 * the operating system whether those processes still exist.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { compareSolvers, CrossSimError, type SolverConfig } from '../src/main/sim/cross-sim.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const SCRIPT = path.join(ROOT, 'sim', 'mujoco_worker.py');
const PANDA = path.join(ROOT, '.cache', 'conformance', 'mujoco-menagerie', 'franka_emika_panda', 'scene.xml');
const available = existsSync(PYTHON) && existsSync(PANDA) && spawnSync(PYTHON, ['-c', 'import mujoco'], { timeout: 10_000 }).status === 0;

const newton: SolverConfig = { name: 'newton-euler', solver: 'newton', integrator: 'euler', iterations: 100, timestep: 0.002 };
const cg: SolverConfig = { name: 'cg-rk4', solver: 'cg', integrator: 'rk4', iterations: 20, timestep: 0.002 };

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(!available)('the replay budget', () => {
  it('records the bound it ran under', async () => {
    const report = await compareSolvers({ python: PYTHON, script: SCRIPT, modelPath: PANDA, left: newton, right: newton, seconds: 0.2 });
    expect(report.budget.perEngineMs).toBe(60_000);
    expect(report.budget.totalMs).toBe(120_000);
    expect(report.budget.elapsedMs).toBeGreaterThan(0);
    expect(report.budget.elapsedMs).toBeLessThan(120_000);
  }, 180_000);

  it('cancels a run in flight and leaves no worker behind', async () => {
    const pids: number[] = [];
    const controller = new AbortController();
    const started = Date.now();
    const run = compareSolvers({
      python: PYTHON,
      script: SCRIPT,
      modelPath: PANDA,
      left: newton,
      right: cg,
      seconds: 30,
      signal: controller.signal,
      onWorkerStart: (info) => pids.push(info.pid),
    });
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    controller.abort();
    await expect(run).rejects.toBeInstanceOf(CrossSimError);
    await expect(run).rejects.toThrow(/cancelled/);
    expect(Date.now() - started).toBeLessThan(20_000);
    expect(pids.length).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 750));
    for (const pid of pids) expect(alive(pid)).toBe(false);
  }, 180_000);

  it('refuses a signal that was already aborted instead of starting a worker', async () => {
    const controller = new AbortController();
    controller.abort();
    const pids: number[] = [];
    await expect(
      compareSolvers({
        python: PYTHON,
        script: SCRIPT,
        modelPath: PANDA,
        left: newton,
        right: cg,
        seconds: 1,
        signal: controller.signal,
        onWorkerStart: (info) => pids.push(info.pid),
      }),
    ).rejects.toThrow(/cancelled/);
    expect(pids).toHaveLength(0);
  }, 120_000);
});
