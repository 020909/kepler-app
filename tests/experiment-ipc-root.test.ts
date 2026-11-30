// @vitest-environment node
/**
 * The runner is found where the bundle keeps it, not where the process was started.
 *
 * A packaged Kepler opens from Finder, so its working directory is `/` or whatever folder the
 * `.app` was dragged from, and `sim/physics.py` is in the bundle's own resources beside `out/`.
 * The cost, the run and the agent's tool all take the root from the caller for exactly that
 * reason: when the cost handler read `process.cwd()` instead, the physics button answered
 * *"cannot start here"* in the shipped dmg while every test in this repository passed — the
 * defect was only visible by launching the package.
 *
 * This asserts the seam rather than the physics: `measureMode` is replaced, so the test says
 * which root the handler handed it and nothing about MuJoCo.
 */
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/main/experiment/mode.ts', () => ({
  measureMode: vi.fn(async (options: { readonly mode: string; readonly simRoot: string; readonly episodes?: number }) => ({
    mode: options.mode,
    expectedMs: 1,
    perEpisodeMs: 1,
    basis: `measured from ${options.simRoot}`,
    refusal: null,
  })),
}));

import { EXPERIMENT_COST, registerExperimentIpc } from '../src/main/ipc/experiment.ts';

const SENTENCE = 'make the SO-101 pick up the red cup and put it in the drawer';

describe('the experiment channels take their runner root from the caller', () => {
  it('asks the cost of a mode using the root it was given, never the working directory', async () => {
    const handlers = new Map<string, (event: unknown, request: unknown) => unknown>();
    const ipcMain = {
      handle: (channel: string, handler: (event: unknown, request: unknown) => unknown) => {
        handlers.set(channel, handler);
      },
    } as unknown as Parameters<typeof registerExperimentIpc>[0];

    /** A root that cannot be the working directory, so an answer naming it cannot be luck. */
    const bundleRoot = path.join(path.sep, 'Applications', 'Kepler.app', 'Contents', 'Resources', 'app');
    registerExperimentIpc(ipcMain, path.join(path.sep, 'tmp', 'a-profile'), bundleRoot);

    const cost = handlers.get(EXPERIMENT_COST);
    expect(cost).toBeTypeOf('function');
    const answer = (await cost?.(null, { mode: 'kinematic', sentence: SENTENCE })) as { basis: string };

    expect(answer.basis).toBe(`measured from ${bundleRoot}`);
    expect(answer.basis).not.toContain(process.cwd());
  });
});
