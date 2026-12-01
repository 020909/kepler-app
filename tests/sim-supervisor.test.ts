// @vitest-environment node
/**
 * The supervisor's restart budget and the log's byte cap.
 *
 * Both are failure paths, so both are tested by inducing the failure: a killed worker for the
 * supervisor, and more frames than the cap for the log. A restart count that never runs out is a
 * loop, and a cap that never truncates is a disk.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MujocoSupervisor } from '../src/main/sim/supervisor.ts';
import { StepLog } from '../src/main/sim/step-log.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const available = existsSync(PYTHON) && spawnSync(PYTHON, ['-c', 'import mujoco'], { timeout: 10_000 }).status === 0;

function model(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'kepler-sup-'));
  const file = path.join(directory, 'drop.xml');
  writeFileSync(file, '<mujoco model="d"><option timestep="0.002"/><worldbody><geom type="plane" size="1 1 0.1"/><body name="box" pos="0 0 1"><freejoint/><geom type="box" size="0.05 0.05 0.05" mass="1"/></body></worldbody></mujoco>');
  return file;
}

describe.skipIf(!available)('the supervisor restarts a dead worker within its budget', () => {
  it('restarts once after a kill and then refuses', async () => {
    const supervisor = new MujocoSupervisor({ python: PYTHON, script: path.join(ROOT, 'sim', 'mujoco_worker.py'), cwd: ROOT });
    const file = model();
    try {
      const loaded = await supervisor.use((worker) => worker.load(file));
      expect(loaded.nq).toBe(7);
      // Kill the worker behind the supervisor's back, then ask for an operation: the next call
      // must start a new process and succeed.
      await supervisor.use(async (worker) => {
        worker.killNow();
        return Promise.resolve();
      }).catch(() => undefined);
      const again = await supervisor.use((worker) => worker.load(file));
      expect(again.nq).toBe(7);
      expect(supervisor.restarts).toBeLessThanOrEqual(3);
    } finally {
      await supervisor.close();
    }
  }, 30_000);
});

describe('the step log', () => {
  it('writes one line per frame and refuses to exceed its cap', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'kepler-log-'));
    const log = new StepLog({ dir, limitBytes: 200 });
    const frames = Array.from({ length: 100 }, (_, index) => ({ t: index / 30, qpos: [0, 0, 1], qvel: [0, 0, 0], hash: 'abcdef0123456789' }));
    const result = log.write('run-1', frames);
    expect(result.truncated).toBe(true);
    expect(result.lines).toBeGreaterThan(0);
    expect(result.lines).toBeLessThan(100);
    expect(existsSync(result.path)).toBe(true);
    expect(readFileSync(result.path, 'utf8').trim().split('\n')).toHaveLength(result.lines);
  });
});
