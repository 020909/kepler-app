// @vitest-environment node
/**
 * The environment a first physics run has to build, and what stops the run waiting for it.
 *
 * A packaged application opened for the first time has no environment with a simulator in it, so a
 * physics run begins by building one: a virtual environment and a `pip install` over whatever link
 * the machine has. Nothing in this build controls how long that takes, and nothing bounded it, so a
 * run sat on the step before it for twelve minutes with no line on screen. It is not a hang — it is
 * an install — and the two are told apart by saying what is happening and by stopping.
 */
import os from 'node:os';
import path from 'node:path';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BASE_CANDIDATES, ENVIRONMENT_TIMEOUT_MS, findBase, resolvePhysicsInterpreter, type CommandRunner } from '../src/main/env/index.ts';
import { rowsOf } from '../src/renderer/src/stations/loop/loop.ts';
import type { ExperimentStep } from '../src/shared/experiment.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(os.tmpdir(), 'kepler-budget-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

/** Answers the questions asked before a build and never answers the one asked during it. */
const installHangs = (): CommandRunner => async (_command, args, onLine) => {
  if (args[0] === '-c' && args.join(' ').includes('sys.version_info')) {
    onLine('3.13 0');
    return;
  }
  if (args[0] === '-m' && args[1] === 'venv') {
    const staging = args[2] ?? '';
    await mkdir(path.join(staging, 'bin'), { recursive: true });
    await writeFile(path.join(staging, 'bin', 'python'), '', 'utf8');
    return;
  }
  if (args[1] === 'pip') await new Promise(() => undefined);
};

describe('the environment a first physics run has to build', () => {
  it('is bounded, and its refusal names what it was still installing', async () => {
    const base = await findBase(BASE_CANDIDATES);
    if (base === null) return;
    const started = Date.now();
    await expect(
      resolvePhysicsInterpreter({ profile: path.join(workspace, 'profile'), configured: null, root: ROOT, run: installHangs(), timeoutMs: 2_000 }),
    ).rejects.toThrow(/did not finish in 2 s: it was still at "installing .*mujoco==3\.4\.0/);
    expect(Date.now() - started).toBeLessThan(20_000);
  }, 30_000);

  it('publishes a ceiling a caller can borrow and a caller can lower', () => {
    expect(ENVIRONMENT_TIMEOUT_MS).toBeGreaterThanOrEqual(60_000);
  });
});

describe('a step that reports itself', () => {
  const row = (step: ExperimentStep['step'], status: ExperimentStep['status'], sentence: string): ExperimentStep => ({
    step,
    status,
    sentence,
    ms: 1_200,
    data: {},
  });

  it('is the step in flight, and the steps after it are waiting rather than running', () => {
    const view = rowsOf({
      steps: [row('parse', 'ran', 'read'), row('reach', 'ran', 'possible'), row('demonstrate', 'working', 'building the simulator environment · installing mujoco==3.4.0')],
      running: true,
    });
    expect(view.find((one) => one.step === 'demonstrate')?.state).toBe('working');
    expect(view.find((one) => one.step === 'demonstrate')?.sentence).toContain('installing mujoco');
    expect(view.filter((one) => one.state === 'running')).toHaveLength(0);
    expect(view.find((one) => one.step === 'train')?.state).toBe('waiting');
  });

  it('is replaced by the step it became, and the surface shows one row for it', () => {
    const view = rowsOf({
      steps: [row('parse', 'ran', 'read'), row('demonstrate', 'ran', 'wall clock 104 s · 200 demonstrations before evaluation, 200 after it')],
      running: true,
    });
    expect(view.find((one) => one.step === 'demonstrate')?.state).toBe('ran');
    expect(view.find((one) => one.step === 'demonstrate')?.sentence).toContain('200 demonstrations');
  });
});

describe('a backend that stops answering', () => {
  it('is refused by name rather than waited on forever', async () => {
    const { PhysicsSession } = await import('../src/main/generate/physics.ts');
    const root = path.join(workspace, 'sim-root');
    await mkdir(path.join(root, 'sim'), { recursive: true });
    // `sh` reads each line and answers nothing, which is exactly the state a wedged simulation
    // leaves the run in: the pipe is open, the write succeeded, and nothing comes back.
    await writeFile(path.join(root, 'sim', 'physics.py'), '#!/bin/sh\nwhile read line; do :; done\n', 'utf8');
    const session = new PhysicsSession({ python: '/bin/sh', simRoot: root, timeoutMs: 2_000 });
    try {
      await expect(session.probe()).rejects.toThrow(/did not answer probe in 2 s, so the run stopped waiting for it/);
    } finally {
      await session.close().catch(() => undefined);
    }
  }, 20_000);

  it('publishes the ceiling it uses when a caller names none', async () => {
    const { PHYSICS_REQUEST_TIMEOUT_MS } = await import('../src/main/generate/physics.ts');
    expect(PHYSICS_REQUEST_TIMEOUT_MS).toBeGreaterThan(0);
    expect(PHYSICS_REQUEST_TIMEOUT_MS).toBeLessThanOrEqual(ENVIRONMENT_TIMEOUT_MS);
  });
});
