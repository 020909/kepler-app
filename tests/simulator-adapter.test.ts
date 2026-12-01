// @vitest-environment node
/**
 * The four models through the simulator adapter, on the real interpreter.
 *
 * Health loads the model, `loadModel` returns a session, and one step writes a finite state with a
 * tool point. The test skips when the `.venv` or the conformance cache is absent, the same way the
 * other real-worker tests do.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { listSimulators, simulatorFor } from '../src/main/sim/registry.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const MODELS = path.join(ROOT, '.cache', 'conformance', 'mujoco-menagerie');
const available = existsSync(PYTHON) && existsSync(MODELS) && spawnSync(PYTHON, ['-c', 'import mujoco'], { timeout: 10_000 }).status === 0;
const environment = { python: PYTHON, script: path.join(ROOT, 'sim', 'mujoco_worker.py'), modelsRoot: MODELS };

describe.skipIf(!available)('the simulator adapters', () => {
  it('resolves all four by id and refuses an unknown one', () => {
    expect(listSimulators(environment).map((adapter) => adapter.id)).toEqual(['panda', 'g1', 'stretch', 'crazyflie']);
    expect(simulatorFor('nope', environment)).toBeNull();
  });

  it('probes, reports capability and is healthy for each model', async () => {
    for (const id of ['panda', 'g1', 'stretch', 'crazyflie']) {
      const adapter = simulatorFor(id, environment);
      expect(adapter, id).not.toBeNull();
      if (adapter === null) continue;
      const probe = await adapter.probe(MODELS);
      expect(probe.ok && probe.value.found, `${id} probe`).toBe(true);
      const manifest = adapter.capabilities();
      expect(manifest.operations.find((entry) => entry.operation === 'simulate')?.capability.state, `${id} simulate`).toBe('supported');
      const health = await adapter.health();
      expect(health.ok && health.value.state, `${id} health`).toBe('ok');
    }
  }, 60_000);

  it('loads a model, resets it and steps one control frame', async () => {
    const adapter = simulatorFor('crazyflie', environment);
    expect(adapter).not.toBeNull();
    if (adapter === null) return;
    const loaded = await adapter.loadModel();
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    const session = loaded.value;
    try {
      const reset = await session.reset({ joints: [], object: [0, 0, 0] });
      expect(reset.ok, reset.ok ? '' : reset.error.message).toBe(true);
      const stepped = await session.step([0.5, 0, 0, 0], 5);
      expect(stepped.ok, stepped.ok ? '' : stepped.error.message).toBe(true);
      if (stepped.ok) {
        expect(stepped.value.qpos.every(Number.isFinite)).toBe(true);
        expect(stepped.value.tool).toHaveLength(3);
      }
    } finally {
      await session.close();
    }
  }, 30_000);
});
