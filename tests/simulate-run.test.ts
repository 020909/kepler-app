// @vitest-environment node
/**
 * The Simulate operation, on the real worker.
 *
 * This is the gate the plan names: a model steps for ten seconds, writes a bounded step log, and
 * returns a hash with no NaN. The panda is the arm the whole product argues from, so its run is the
 * one that has to be real rather than mocked.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { preflightModel, simulateModel } from '../src/main/sim/run.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const MODELS = path.join(ROOT, '.cache', 'conformance', 'mujoco-menagerie');
const available = existsSync(PYTHON) && existsSync(MODELS) && spawnSync(PYTHON, ['-c', 'import mujoco'], { timeout: 10_000 }).status === 0;

describe('the pre-run gate', () => {

  it('refuses a model with a blocking physical finding before the worker starts', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'kepler-gate-'));
    writeFileSync(path.join(root, 'bad.xml'), '<mujoco model="bad"><worldbody><body name="b"><joint name="j" type="hinge"/><geom type="box" size="0.1 0.1 0.1"/><inertial mass="-1" diaginertia="1 1 1"/></body></worldbody></mujoco>');
    expect(preflightModel(root, 'bad.xml')).toContain('blocking physical finding');
    const good = mkdtempSync(path.join(tmpdir(), 'kepler-gate-'));
    writeFileSync(path.join(good, 'good.xml'), '<mujoco model="good"><worldbody><body name="b"><joint name="j" type="hinge"/><geom type="box" size="0.1 0.1 0.1"/><inertial mass="1" diaginertia="0.1 0.1 0.1"/></body></worldbody></mujoco>');
    expect(preflightModel(good, 'good.xml')).toBeNull();
  });
});

describe.skipIf(!available)('the ten-second diagnostic run', () => {

  it('passes all four published models through the gate', () => {
    for (const [directory, file] of [['franka_emika_panda', 'scene.xml'], ['unitree_g1', 'scene.xml'], ['hello_robot_stretch', 'scene.xml'], ['bitcraze_crazyflie_2', 'scene.xml']] as const) {
      expect(preflightModel(MODELS, `${directory}/${file}`), directory).toBeNull();
    }
  });

  it('steps each of the four models for ten seconds, logs the frames and returns a hash', async () => {
    const logDir = mkdtempSync(path.join(tmpdir(), 'kepler-sim-run-'));
    for (const id of ['panda', 'g1', 'stretch', 'crazyflie']) {
      const result = await simulateModel(id, { python: PYTHON, script: path.join(ROOT, 'sim', 'mujoco_worker.py'), modelsRoot: MODELS, logDir });
      expect(result.ok, result.ok ? '' : `${id}: ${result.sentence}`).toBe(true);
      if (!result.ok) continue;
      expect(result.steps).toBeGreaterThan(1000);
      expect(result.frames).toBeGreaterThan(100);
      expect(result.rate).toBeGreaterThan(0);
      expect(result.finalQpos.every(Number.isFinite), `${id} finite`).toBe(true);
      const lines = readFileSync(result.logPath, 'utf8').trim().split('\n');
      expect(lines, `${id} log lines`).toHaveLength(result.frames);
      expect(JSON.parse(lines[0] ?? '{}')).toHaveProperty('hash');
      console.log(`${id}: ${result.steps} steps, ${result.ms} ms, ${result.rate} steps/s, ${result.frames} frames, ${result.logBytes} bytes`);
    }
  }, 90_000);
});