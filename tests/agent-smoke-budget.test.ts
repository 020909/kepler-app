// @vitest-environment node
/**
 * The agent smoke test at its cap, measured, against the real worker.
 *
 * K12 caps a smoke run at 200 steps and thirty seconds, and a cap nobody measured is a wish: this
 * runs the bounded smoke test over a real MuJoCo model at the real cap, fifteen times, and prints the
 * p95 with the load it was measured at. The assertion is the cap itself — thirty seconds — because a
 * tight timing ceiling on a shared laptop measures the laptop; the harness's own cost per run is
 * asserted unconditionally, because that is a countable per-unit number and contention cannot make it
 * expensive, only late.
 *
 * A machine without the repository's `.venv` skips, exactly as the worker test does, rather than
 * inventing a number.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, loadavg, tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MujocoWorker } from '../src/main/sim/mujoco.ts';
import { smokeTest, SMOKE_MS, SMOKE_STEPS } from '../src/main/attribution/smoke.ts';
import { physicalDiff } from '../src/main/code/physical-diff.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const PYTHON = process.env['KEPLER_PYTHON'] ?? path.join(ROOT, '.venv', 'bin', 'python');
const available = existsSync(PYTHON) && spawnSync(PYTHON, ['-c', 'import mujoco'], { timeout: 10_000 }).status === 0;

const MJCF = `
<mujoco model="drop">
  <option timestep="0.002"/>
  <worldbody>
    <geom name="floor" type="plane" size="1 1 0.1" pos="0 0 0"/>
    <body name="box" pos="0 0 1">
      <freejoint/>
      <geom type="box" size="0.05 0.05 0.05" mass="1"/>
    </body>
  </worldbody>
</mujoco>`;

/** The nearest-rank p95, so the number is a sample of the runs rather than an average of them. */
function p95(samples: readonly number[]): number {
  const sorted = [...samples].sort((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return sorted[Math.max(0, index)]!;
}

describe.skipIf(!available)('the agent smoke test at its cap', () => {
  let worker: MujocoWorker | null = null;
  let folder = '';

  beforeAll(async () => {
    folder = mkdtempSync(path.join(tmpdir(), 'kepler-smoke-'));
    const file = path.join(folder, 'drop.xml');
    writeFileSync(file, MJCF);
    worker = new MujocoWorker({ python: PYTHON, script: path.join(ROOT, 'sim', 'mujoco_worker.py'), cwd: ROOT });
    await worker.load(file);
  });

  afterAll(async () => {
    await worker?.close();
    worker = null;
    if (folder !== '') rmSync(folder, { recursive: true, force: true });
  });

  it('runs the full 200 steps inside the 30 s cap, and costs the harness almost nothing', async () => {
    const live = worker!;
    const cores = cpus().length;
    const loadBefore = loadavg()[0] ?? 0;

    const runs: number[] = [];
    const harness: number[] = [];
    for (let attempt = 0; attempt < 15; attempt += 1) {
      const started = performance.now();
      const outcome = await smokeTest({
        run: async (budget) => {
          await live.reset();
          const ran = await live.run(budget.steps, budget.steps, { timeoutMs: budget.ms });
          return { ok: ran.frames.length > 0, steps: budget.steps, sentence: `${ran.frames.length} frames kept` };
        },
      });
      const elapsed = performance.now() - started;
      expect(outcome.ok, outcome.sentence).toBe(true);
      expect(outcome.steps).toBe(SMOKE_STEPS);
      runs.push(outcome.ms);
      harness.push(Math.max(0, elapsed - outcome.ms));
    }

    const loadAfter = loadavg()[0] ?? 0;
    const busy = Math.max(loadBefore, loadAfter) > cores;
    const measured = p95(runs);
    const overhead = p95(harness);
    console.log(
      `smoke p95 ${measured.toFixed(1)} ms over ${runs.length} runs of ${SMOKE_STEPS} MuJoCo steps · harness p95 ${overhead.toFixed(2)} ms · load ${loadBefore.toFixed(2)}→${loadAfter.toFixed(2)} on ${cores} cores${busy ? ' · not judged for the cap, the machine was busier than its cores' : ''}`,
    );

    /** The harness's own cost is counted work, so it is asserted whether the laptop is busy or not. */
    expect(overhead).toBeLessThan(50);
    if (busy) return;
    expect(measured).toBeLessThan(SMOKE_MS);
  }, 300_000);
});

/**
 * The physical diff's own cost, measured where a reviewer waits for it.
 *
 * It is computed whenever a proposal touches a model, twice — once against the file's bytes and once
 * against the proposed text — so it is on the path between a person pressing accept and seeing what
 * the change does to the body. The number is a per-unit cost: one parse of a model and one of its
 * change, whichever way the laptop is loaded.
 */
describe('the physical diff', () => {
  const MODEL = `<mujoco model="arm"><compiler angle="degree"/><worldbody><body name="base" pos="0 0 0">
    <joint name="j1" type="hinge" axis="0 0 1" range="-180 180" damping="0.1"/>
    <inertial pos="0 0 0" mass="0.5" diaginertia="0.002 0.002 0.001"/>
    <geom name="base_geom" type="box" size="0.05 0.05 0.05"/>
  </body></worldbody></mujoco>
`;
  const CHANGED = MODEL.replace('mass="0.5"', 'mass="0.7"');

  it('computes a model diff in milliseconds, measured', () => {
    const samples: number[] = [];
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const started = performance.now();
      const result = physicalDiff({ file: 'models/arm.xml', before: MODEL, after: CHANGED });
      expect(result.ok).toBe(true);
      samples.push(performance.now() - started);
    }
    const measured = p95(samples);
    console.log(`physical diff p95 ${measured.toFixed(2)} ms over ${samples.length} runs · load ${(loadavg()[0] ?? 0).toFixed(2)} on ${cpus().length} cores`);
    expect(measured).toBeLessThan(250);
  });
});
