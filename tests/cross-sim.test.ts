// @vitest-environment node
/**
 * The solver-variant comparison on the real worker.
 *
 * Two configurations of one model must be deterministic against themselves and must be able to
 * disagree with each other. The report is labelled `solver-variant` because that is what it is; a
 * test that called it a second engine would be the lie this chunk exists to avoid.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareSolvers, type SolverConfig } from '../src/main/sim/cross-sim.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const MODEL = path.join(ROOT, '.cache', 'conformance', 'mujoco-menagerie', 'franka_emika_panda', 'scene.xml');
const available = existsSync(PYTHON) && existsSync(MODEL) && spawnSync(PYTHON, ['-c', 'import mujoco'], { timeout: 10_000 }).status === 0;

const newton: SolverConfig = { name: 'newton-euler', solver: 'newton', integrator: 'euler', iterations: 100, timestep: 0.002 };
const cg: SolverConfig = { name: 'cg-rk4', solver: 'cg', integrator: 'rk4', iterations: 20, timestep: 0.002 };
const environment = { python: PYTHON, script: path.join(ROOT, 'sim', 'mujoco_worker.py'), modelPath: MODEL };

describe.skipIf(!available)('the solver-variant comparison', () => {
  it('is deterministic against itself', async () => {
    const first = await compareSolvers({ ...environment, left: newton, right: newton, seconds: 1 });
    expect(first.maxDivergence).toBe(0);
    expect(first.firstDivergenceT).toBeNull();
    expect(first.leftHash).toBe(first.rightHash);
    expect(first.sentence).toContain('solver variant, not a second engine');
  }, 60_000);

  it('reports where two configurations part company', async () => {
    const report = await compareSolvers({ ...environment, left: newton, right: cg, seconds: 1 });
    expect(report.kind).toBe('solver-variant');
    expect(report.frames).toBeGreaterThan(10);
    expect(Number.isFinite(report.maxDivergence)).toBe(true);
    expect(report.sentence).toContain('solver variant');
  }, 60_000);
});
