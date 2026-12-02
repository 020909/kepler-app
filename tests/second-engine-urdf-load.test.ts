// @vitest-environment node
/**
 * The worker loads a URDF through the same importer it uses for an MJCF, and says which it read.
 *
 * The Panda is the case that matters: the published URDF is a description of the same robot the
 * Menagerie MJCF describes, so the joint count is the check that the importer saw the whole tree and
 * not a truncated one. Names differ between the two files (`panda_joint1` against `joint1`), and the
 * test asserts that difference rather than papering over it — it is the reason the cross-sim report
 * matches links by name explicitly.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MujocoError, MujocoWorker } from '../src/main/sim/mujoco.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const URDF = path.join(ROOT, '.cache', 'conformance', 'urdf', 'panda', 'model.urdf');
const MJCF = path.join(ROOT, '.cache', 'conformance', 'mujoco-menagerie', 'franka_emika_panda', 'panda.xml');
const available = existsSync(PYTHON) && existsSync(URDF) && existsSync(MJCF) && spawnSync(PYTHON, ['-c', 'import mujoco'], { timeout: 10_000 }).status === 0;

describe.skipIf(!available)('loading a URDF beside its MJCF twin', () => {
  let live: MujocoWorker | null = null;

  afterEach(async () => {
    await live?.close();
    live = null;
  });

  it('loads the published Panda URDF with the same joint count as the MJCF', async () => {
    live = new MujocoWorker({ python: PYTHON, script: path.join(ROOT, 'sim', 'mujoco_worker.py'), cwd: ROOT });
    const urdf = await live.load(URDF, 60_000);
    expect(urdf.format).toBe('urdf');
    expect(urdf.njnt ?? urdf.joints.length).toBe(9);
    expect(urdf.nq).toBe(9);
    expect(urdf.nv).toBe(9);
    expect(urdf.joints).toContain('panda_joint7');
    expect(urdf.bodies).toContain('panda_link7');
    await live.close();

    live = new MujocoWorker({ python: PYTHON, script: path.join(ROOT, 'sim', 'mujoco_worker.py'), cwd: ROOT });
    const mjcf = await live.load(MJCF, 60_000);
    expect(mjcf.format).toBe('mjcf');
    expect(mjcf.joints.length).toBe(urdf.joints.length);
    expect(mjcf.nq).toBe(urdf.nq);
    expect(mjcf.bodies.length).toBeGreaterThan(urdf.bodies.length);
    expect(mjcf.joints).not.toContain('panda_joint1');
  }, 120_000);

  it('samples a named body by the name its own file uses, and reports energy', async () => {
    live = new MujocoWorker({ python: PYTHON, script: path.join(ROOT, 'sim', 'mujoco_worker.py'), cwd: ROOT });
    await live.load(URDF, 60_000);
    const run = await live.run(5, 5, { sampleBodies: ['panda_link7'], timeoutMs: 30_000 });
    const [frame] = run.frames;
    expect(frame?.bodies?.panda_link7?.xpos.length).toBe(3);
    expect(frame?.bodies?.panda_link7?.xquat.length).toBe(4);
    expect(Number.isFinite(frame?.energy ?? Number.NaN)).toBe(true);
    expect(frame?.contact_count).toBeGreaterThanOrEqual(0);
  }, 120_000);

  it('refuses an unknown body name instead of silently sampling nothing', async () => {
    live = new MujocoWorker({ python: PYTHON, script: path.join(ROOT, 'sim', 'mujoco_worker.py'), cwd: ROOT });
    await live.load(URDF, 60_000);
    const refusal = live.run(1, 1, { sampleBodies: ['link7'], timeoutMs: 30_000 });
    await expect(refusal).rejects.toBeInstanceOf(MujocoError);
    await expect(live.run(1, 1, { sampleBodies: ['link7'], timeoutMs: 30_000 })).rejects.toThrow(/no body named link7/);
  }, 120_000);
});
