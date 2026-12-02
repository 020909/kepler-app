// @vitest-environment jsdom
/**
 * The cross-simulator demo as a test: the path `docs/demo-cross-sim.md` walks, over the real worker.
 *
 * The demo is only worth the path it walks, so this runs it twice from nothing — two fresh worker
 * processes per comparison, no cached report — and asserts the second run names the same link at the
 * same millisecond as the first. That is what "one-command reset" has to mean for a demo whose whole
 * claim is reproducibility: run it again and get the same disagreement.
 *
 * The panel is then rendered with the report this test measured, so the surface is exercised against
 * a real divergence rather than a fixture with convenient numbers.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { compareSolvers } from '../src/main/sim/cross-sim.ts';
import { CrossSimPanel } from '../src/renderer/src/stations/compare/CrossSimPanel.tsx';
import type { CrossSimReport } from '../src/shared/simulator-cross-sim.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = path.resolve(import.meta.dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const SCRIPT = path.join(ROOT, 'sim', 'mujoco_worker.py');
const PANDA = path.join(ROOT, '.cache', 'conformance', 'mujoco-menagerie', 'franka_emika_panda', 'scene.xml');
const available = existsSync(PYTHON) && existsSync(PANDA) && spawnSync(PYTHON, ['-c', 'import mujoco'], { timeout: 10_000 }).status === 0;

/** The demo, from nothing: two fresh workers, one model, one command stream. */
async function demo(): Promise<CrossSimReport> {
  return compareSolvers({
    python: PYTHON,
    script: SCRIPT,
    modelPath: PANDA,
    left: { name: 'newton-euler', solver: 'newton', integrator: 'euler', iterations: 100, timestep: 0.002 },
    right: { name: 'cg-rk4', solver: 'cg', integrator: 'rk4', iterations: 20, timestep: 0.002 },
    seconds: 0.6,
    ctrlMode: 'hold',
  });
}

describe('the demo script', () => {
  it('names the reset command it asks a person to run', () => {
    const document = readFileSync(path.join(ROOT, 'docs', 'demo-cross-sim.md'), 'utf8');
    expect(document).toContain('npx vitest run tests/demo-cross-sim.test.ts');
    expect(document).toContain('solver variant, not a second engine');
    expect(document.toLowerCase()).not.toContain('physics verified');
  });
});

describe.skipIf(!available)('the cross-simulator demo', () => {
  it('gives the same link at the same millisecond on a second run from a reset', async () => {
    const first = await demo();
    const second = await demo();
    expect(first.kind).toBe('solver-variant');
    expect(second.firstDivergenceT).toBe(first.firstDivergenceT);
    expect(second.worst?.link).toBe(first.worst?.link);
    expect(second.leftHash).toBe(first.leftHash);
    expect(second.rightHash).toBe(first.rightHash);
    expect(second.sentence).toBe(first.sentence);
    expect(first.sentence).toContain('solver variant, not a second engine');
  }, 240_000);

  it('drives the panel with the report the run measured', async () => {
    const report = await demo();
    const container = document.createElement('div');
    document.body.append(container);
    const root: Root = createRoot(container);
    act(() => root.render(<CrossSimPanel report={report} />));
    expect(container.textContent).toContain('solver variant, not a second engine');
    expect(container.textContent).toContain(report.worst?.link ?? 'no link');
    expect(container.querySelectorAll('.cross-sim-link').length).toBe(report.links.length);
    expect(container.querySelector('[data-testid="first-divergence"]')).not.toBeNull();
    expect(container.textContent).toContain('newton-euler');
    expect(container.textContent).toContain('cg-rk4');
    act(() => root.unmount());
    container.remove();
  }, 240_000);
});
