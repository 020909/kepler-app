// @vitest-environment node
/**
 * The trajectory replay, on the real worker.
 *
 * One command stream, two physics configurations, aligned by time. The tests here are the ones that
 * can fail for a physics reason rather than a plumbing one: an identical configuration must not
 * drift at all, a contact-stiffness difference must stay silent until there is a contact and then
 * speak, and the engine-level row must carry the three numbers it promises.
 *
 * The planted fixture is a ball dropped on a floor because the frame it lands on can be computed:
 * 0.15 m of fall from rest is 0.1749 s, which is frame 87 at a 2 ms step. A difference that fires
 * before that frame is not contact stiffness, and this file would catch it.
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import { compareSolvers, type SolverConfig } from '../src/main/sim/cross-sim.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const SCRIPT = path.join(ROOT, 'sim', 'mujoco_worker.py');
const PANDA = path.join(ROOT, '.cache', 'conformance', 'mujoco-menagerie', 'franka_emika_panda', 'scene.xml');
const available = existsSync(PYTHON) && existsSync(PANDA) && spawnSync(PYTHON, ['-c', 'import mujoco'], { timeout: 10_000 }).status === 0;

const DROP = `<mujoco model="drop">
  <option timestep="0.002"/>
  <worldbody>
    <geom name="floor" type="plane" size="1 1 0.1"/>
    <body name="ball" pos="0 0 0.20">
      <freejoint/>
      <geom name="sphere" type="sphere" size="0.05" mass="0.2"/>
    </body>
  </worldbody>
</mujoco>
`;

const directories: string[] = [];

function fixture(xml: string, name: string): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'kepler-cross-sim-'));
  directories.push(directory);
  const file = path.join(directory, `${name}.xml`);
  writeFileSync(file, xml);
  return file;
}

afterAll(() => {
  for (const directory of directories) rmSync(directory, { recursive: true, force: true });
});

const newton: SolverConfig = { name: 'newton-euler', solver: 'newton', integrator: 'euler', iterations: 100, timestep: 0.002 };
const cg: SolverConfig = { name: 'cg-rk4', solver: 'cg', integrator: 'rk4', iterations: 20, timestep: 0.002 };

describe.skipIf(!available)('the cross-simulator replay', () => {
  it('replays one command stream through both configurations, 600 frames each', async () => {
    const model = fixture(DROP, 'drop');
    const report = await compareSolvers({
      python: PYTHON,
      script: SCRIPT,
      modelPath: model,
      left: { ...newton, timestep: 0.01 },
      right: { ...cg, timestep: 0.01 },
      seconds: 6,
      links: ['ball'],
    });
    expect(report.frames).toBe(600);
    expect(report.links).toHaveLength(1);
    expect(report.links[0]?.link).toBe('ball');
    expect(report.kind).toBe('solver-variant');
    expect(report.sentence).toContain('solver variant, not a second engine');
  }, 180_000);

  it('keeps an identical model under 1 mm for two seconds, per link', async () => {
    const report = await compareSolvers({ python: PYTHON, script: SCRIPT, modelPath: PANDA, left: newton, right: newton, seconds: 2 });
    expect(report.maxDivergence).toBe(0);
    expect(report.firstDivergenceT).toBeNull();
    expect(report.leftHash).toBe(report.rightHash);
    expect(report.links.length).toBeGreaterThan(5);
    for (const link of report.links) {
      expect(link.maxPositionError).toBeLessThan(1e-3);
      expect(link.maxAngleError).toBeLessThan(1e-3);
      expect(link.firstDivergenceT).toBeNull();
    }
  }, 180_000);

  it('fires a planted contact-stiffness difference on the frame the ball lands, not before', async () => {
    const model = fixture(DROP, 'drop');
    const report = await compareSolvers({
      python: PYTHON,
      script: SCRIPT,
      modelPath: model,
      left: { ...newton, contactSolref: [0.02, 1] },
      right: { ...newton, contactSolref: [0.004, 1] },
      seconds: 1,
      links: ['ball'],
      tolerance: 1e-3,
    });
    const [ball] = report.links;
    expect(ball).toBeDefined();
    // Free fall is the same arithmetic in both processes, so nothing separates until the ball
    // reaches the floor: 0.15 m from rest takes 0.1749 s, and the samples are 10 ms apart.
    expect(ball?.firstDivergenceT).not.toBeNull();
    const first = ball?.firstDivergenceT as number;
    expect(first).toBeGreaterThan(0.15);
    expect(first).toBeLessThan(0.25);
    expect(ball?.firstDivergenceFrame).toBeGreaterThan(10);
    expect(ball?.contactCountAtFirst ?? 0).toBeGreaterThan(0);
    expect(report.sentence).toContain('contact');
  }, 180_000);

  it('reports the engine-level differences: contacts, iterations and energy drift', async () => {
    const report = await compareSolvers({ python: PYTHON, script: SCRIPT, modelPath: PANDA, left: newton, right: cg, seconds: 2 });
    for (const side of [report.engine.left, report.engine.right]) {
      expect(Number.isFinite(side.contacts)).toBe(true);
      expect(side.iterations).toBeGreaterThan(0);
      expect(Number.isFinite(side.energyDrift)).toBe(true);
      expect(Number.isFinite(side.startEnergy)).toBe(true);
      expect(Number.isFinite(side.endEnergy)).toBe(true);
    }
    expect(report.engine.left.iterations).toBe(100);
    expect(report.engine.right.iterations).toBe(20);
    expect(report.engine.left.name).toBe('newton-euler');
    expect(report.engine.right.name).toBe('cg-rk4');
  }, 180_000);

  it('refuses to align two configurations that step at different rates', async () => {
    await expect(
      compareSolvers({ python: PYTHON, script: SCRIPT, modelPath: PANDA, left: newton, right: { ...cg, timestep: 0.004 }, seconds: 0.2 }),
    ).rejects.toThrow(/one timestep/);
  }, 60_000);
});
