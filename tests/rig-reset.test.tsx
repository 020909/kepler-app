import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RigBoard } from '../src/renderer/src/stations/record/RigPanel.tsx';
import { rigCells } from '../src/renderer/src/stations/record/rig-cells.ts';
import { collectRig } from '../src/main/rig/index.ts';
import { emptyDevice, type RigRecord } from '../src/shared/rig.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).REACT_ACT_ENVIRONMENT = true;

async function record(): Promise<RigRecord> {
  return collectRig({ attemptId: null, python: null, device: emptyDevice(), kind: 'simulated', now: new Date('2026-11-26T00:00:00.000Z') });
}

describe('the reset cell', () => {
  it('says the arm is home when nothing is moving', async () => {
    const cells = rigCells({ record: await record(), previous: null, storageFreeGb: 40, now: '2026-11-26T00:00:00.000Z', reset: null });
    const cell = cells.find((entry) => entry.key === 'reset');
    expect(cell?.state).toBe('pass');
    expect(cell?.reading).toContain('before the first take');
  });

  it('reports the percentage while the arm is returning rather than a word that hides a hang', async () => {
    const cells = rigCells({
      record: await record(),
      previous: null,
      storageFreeGb: 40,
      now: '2026-11-26T00:00:00.000Z',
      reset: { progress: 0.4, stage: 'returning', steps: 8 },
    });
    const cell = cells.find((entry) => entry.key === 'reset');
    expect(cell?.state).toBe('wait');
    expect(cell?.reading).toBe("returning to the take's first pose: 40% after 8 steps");
  });

  it('names a reset that has stopped moving as stuck rather than slow', async () => {
    const cells = rigCells({
      record: await record(),
      previous: null,
      storageFreeGb: 40,
      now: '2026-11-26T00:00:00.000Z',
      reset: { progress: 0, stage: 'returning', steps: 21 },
    });
    const cell = cells.find((entry) => entry.key === 'reset');
    expect(cell?.fix).toContain('stuck rather than slow');
  });
});

describe('the key that resets', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  const stateAt = (progress: number) => ({
    ok: true as const,
    value: {
      at: 0,
      joints: [0, 0],
      gripper: null,
      episode: 1,
      frame: null,
      framesProduced: 0,
      framesDropped: 0,
      periods: [],
      coverage: 0,
      succeeded: false,
      reset: progress >= 1 ? null : { progress, stage: 'returning', steps: Math.round(progress * 20) },
    },
  });

  it('reaches the rig once per press and stops when the rig reports it home', async () => {
    const reset = vi.fn().mockResolvedValue({
      ok: true,
      value: { episode: 1, pose: [0, 0], approachSteps: 0, gripperOpen: null, progress: 0, stage: 'returning', done: false },
    });
    const state = vi
      .fn()
      .mockResolvedValueOnce(stateAt(0.5))
      .mockResolvedValueOnce(stateAt(0.8))
      .mockResolvedValue(stateAt(1));
    (window as unknown as { kepler: unknown }).kepler = { rigReset: reset, rigState: state };

    await act(async () => {
      root.render(<RigBoard />);
    });

    /**
     * Waited for, not slept through: the press starts an async chain of polls, and a fixed sleep is a
     * bet on how busy the machine is rather than a check on what happened. Every wait below is a
     * condition with a bound, so a slow laptop makes the test slower instead of making it fail.
     */
    const until = async (condition: () => boolean, tries = 400) => {
      for (let attempt = 0; attempt < tries; attempt += 1) {
        if (condition()) return true;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      return false;
    };

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }));
      await until(() => reset.mock.calls.length > 0);
    });

    expect(reset).toHaveBeenCalledTimes(1);
    await act(async () => {
      await until(() => container.querySelector('[data-rig-reset]')?.getAttribute('data-rig-reset') === 'resting');
    });
    expect(state.mock.calls.length).toBeGreaterThan(1);
    expect(container.querySelector('[data-rig-reset]')?.getAttribute('data-rig-reset')).toBe('resting');
  });

  it('ignores the key while a person is typing into a field', async () => {
    const reset = vi.fn();
    (window as unknown as { kepler: unknown }).kepler = { rigReset: reset, rigState: vi.fn() };
    await act(async () => {
      root.render(<RigBoard />);
    });
    const field = document.createElement('input');
    document.body.append(field);
    await act(async () => {
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(reset).not.toHaveBeenCalled();
    field.remove();
  });

  it('registers one keydown listener across several renders, so a second press sees the first', async () => {
    const added = vi.spyOn(window, 'addEventListener');
    (window as unknown as { kepler: unknown }).kepler = { rigReset: vi.fn().mockResolvedValue({ ok: false, refusal: 'no' }), rigState: vi.fn() };
    await act(async () => {
      root.render(<RigBoard />);
    });
    await act(async () => {
      root.render(<RigBoard />);
    });
    await act(async () => {
      root.render(<RigBoard />);
    });
    const keydowns = added.mock.calls.filter(([name]) => name === 'keydown');
    expect(keydowns).toHaveLength(1);
    added.mockRestore();
  });
});
