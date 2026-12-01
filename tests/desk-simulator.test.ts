// @vitest-environment node
/**
 * The SO-101 desk simulator, on the real worker.
 *
 * This is the piece that used to answer `SIM_BINARY_MISSING`: a plan is compiled by the existing
 * scene compiler, loaded into MuJoCo from a temp file, stepped and then closed with the file removed.
 * The assertions are the contract's own: a session, a finite state and a capability that says
 * simulation is supported rather than needed.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DESK_V1 } from '../src/shared/embodiment/desk-v1.ts';
import { planFromSentence } from '../src/shared/scene.ts';
import { simulatorFor } from '../src/main/sim/registry.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const MODELS = path.join(ROOT, '.cache', 'conformance', 'mujoco-menagerie');
const available = existsSync(PYTHON) && existsSync(MODELS) && spawnSync(PYTHON, ['-c', 'import mujoco'], { timeout: 10_000 }).status === 0;
const environment = { python: PYTHON, script: path.join(ROOT, 'sim', 'mujoco_worker.py'), modelsRoot: MODELS };

describe.skipIf(!available)('the SO-101 desk simulator', () => {
  it('compiles a plan, steps ten frames and closes with the temp file removed', async () => {
    const plan = planFromSentence('a table and a red cup', DESK_V1).plan;
    expect(plan).not.toBeNull();
    if (plan === null) return;
    const adapter = simulatorFor('so101', environment);
    expect(adapter).not.toBeNull();
    if (adapter === null) return;
    expect(adapter.capabilities().operations.find((entry) => entry.operation === 'simulate')?.capability.state).toBe('supported');
    const health = await adapter.health();
    expect(health.ok && health.value.state).toBe('ok');
    const loaded = await adapter.load(plan);
    expect(loaded.ok, loaded.ok ? '' : loaded.error.message).toBe(true);
    if (!loaded.ok) return;
    const session = loaded.value;
    const reset = await session.reset({ joints: [], object: [0, 0, 0] });
    expect(reset.ok, reset.ok ? '' : reset.error.message).toBe(true);
    const stepped = await session.step([], 10);
    expect(stepped.ok, stepped.ok ? '' : stepped.error.message).toBe(true);
    if (stepped.ok) expect(stepped.value.qpos.every(Number.isFinite)).toBe(true);
    await session.close();
  }, 60_000);

  it('removes its temp scene when the session closes', async () => {
    const count = (): number => readdirSync(tmpdir()).filter((name) => name.startsWith('kepler-desk-')).length;
    const before = count();
    const plan = planFromSentence('a table and a red cup', DESK_V1).plan;
    if (plan === null) throw new Error('the fixture sentence did not resolve');
    const adapter = simulatorFor('so101', environment);
    if (adapter === null) throw new Error('no SO-101 adapter');
    const loaded = await adapter.load(plan);
    expect(loaded.ok, loaded.ok ? '' : loaded.error.message).toBe(true);
    if (loaded.ok) await loaded.value.close();
    expect(count()).toBe(before);
  }, 30_000);
});