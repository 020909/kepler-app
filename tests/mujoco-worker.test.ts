// @vitest-environment node
/**
 * The MuJoCo session against the real worker.
 *
 * The interpreter is the repository's `.venv`, whose mujoco is the 3.4.0 pin the environment
 * declares; a machine without that environment skips rather than pretending, and `pnpm conformance`
 * is not a substitute for this test because it does not step a model. The fixture is a free-falling
 * box, so every number has an analytic counterpart.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MujocoError, MujocoWorker } from '../src/main/sim/mujoco.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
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

function model(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'kepler-mujoco-'));
  const file = path.join(directory, 'drop.xml');
  writeFileSync(file, MJCF);
  return file;
}

/** Whether a process is still there, asked of the machine rather than of the object that spawned it. */
function alive(pid: number): boolean {
  return spawnSync('ps', ['-o', 'pid=', '-p', String(pid)]).stdout.toString().trim() !== '';
}

function worker(): MujocoWorker {
  return new MujocoWorker({ python: PYTHON, script: path.join(ROOT, 'sim', 'mujoco_worker.py'), cwd: ROOT });
}

describe.skipIf(!available)('the MuJoCo session', () => {
  let live: MujocoWorker | null = null;

  afterEach(async () => {
    await live?.close();
    live = null;
  });

  it('loads, resets and runs a falling box with finite frames', async () => {
    live = worker();
    const file = model();
    const loaded = await live.load(file);
    expect([loaded.nq, loaded.nv, loaded.nu, loaded.nbody]).toEqual([7, 6, 0, 2]);
    const run = await live.run(100, 10);
    expect(run.frames).toHaveLength(10);
    expect(run.frames.at(-1)?.qpos.slice(0, 3).every(Number.isFinite)).toBe(true);
    expect(run.frames.at(-1)?.qpos[2]).toBeLessThan(1);
    expect(run.nan).toBe(false);
    rmSync(path.dirname(file), { recursive: true, force: true });
  });

  it('is deterministic across resets and across processes', async () => {
    live = worker();
    const file = model();
    await live.load(file);
    const first = await live.run(200, 200);
    await live.reset();
    const second = await live.run(200, 200);
    expect(second.hash).toBe(first.hash);
    const other = worker();
    try {
      await other.load(file);
      expect((await other.run(200, 200)).hash).toBe(first.hash);
    } finally {
      await other.close();
    }
  });

  it('restores a snapshot to exactly the state it was taken from', async () => {
    live = worker();
    const file = model();
    await live.load(file);
    await live.run(20);
    const snapshot = await live.snapshot();
    const continued = await live.run(20);
    await live.run(40);
    await live.restore(snapshot);
    const replayed = await live.run(20);
    expect(replayed.hash).toBe(continued.hash);
  });

  it('reports a contact once the box lands, with both body names', async () => {
    live = worker();
    const file = model();
    await live.load(file);
    await live.run(500, 0);
    const contacts = await live.contacts();
    expect(contacts.length).toBeGreaterThan(0);
    expect([contacts[0]?.bodyA, contacts[0]?.bodyB].sort()).toEqual(['box', 'world']);
    expect(contacts[0]?.depth).toBeLessThan(0.001);
    expect(contacts[0]?.force).toHaveLength(6);
  });



  it('steps five thousand times under the 1.5 GB worker bound', async () => {
    live = worker();
    const file = model();
    await live.load(file);
    await live.run(5000, 500);
    const pid = live.pid;
    expect(pid).not.toBeNull();
    const rssKb = Number(spawnSync('ps', ['-o', 'rss=', '-p', String(pid)]).stdout.toString().trim());
    expect(rssKb).toBeGreaterThan(0);
    expect(rssKb).toBeLessThan(1_500_000);
  }, 30_000);

  it('renders a 64x48 PNG with the right signature and dimensions', async () => {
    live = worker();
    const file = model();
    await live.load(file);
    const image = await live.render(64, 48);
    const png = Buffer.from(image.png, 'base64');
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(png.readUInt32BE(16)).toBe(64);
    expect(png.readUInt32BE(20)).toBe(48);
    expect(Buffer.from(image.rgb, 'base64')).toHaveLength(64 * 48 * 3);
  });

  it('refuses a model that does not load, by code', async () => {
    live = worker();
    await expect(live.load('/no/such/model.xml')).rejects.toMatchObject({ code: 'MODEL_INVALID' });
  });

  it('kills a run that outlives its timeout instead of hanging', async () => {
    live = worker();
    const file = model();
    await live.load(file);
    const killed = live.pid;
    expect(killed).not.toBeNull();
    await expect(live.run(200_000, 0, { timeoutMs: 1 })).rejects.toBeInstanceOf(MujocoError);
    // A kill is a signal, not a synchronous exit. Under a loaded suite it lands after the rejection
    // has already reached the caller, and a call made in between is answered by the worker that was
    // supposed to be gone — which read as "the next call failed to fail" and made this file depend on
    // how busy the machine was. Wait for the process to be gone, then read what its replacement says.
    const gone = Date.now() + 10_000;
    while (Date.now() < gone && alive(killed as number)) await new Promise((resolve) => setTimeout(resolve, 50));
    expect(alive(killed as number)).toBe(false);
    const failure = await live.run(1).catch((error: { code?: string }) => error);
    // The replacement is spawned on the next call and has no model loaded.
    expect(['WORKER_CRASHED', 'BAD_REQUEST']).toContain(failure.code);
  }, 30_000);
});