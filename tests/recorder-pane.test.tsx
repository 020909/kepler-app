/**
 * The recorder's pane: the numbers a person at an arm reads between takes, and the three gestures it
 * hands to the Record layer.
 *
 * The keys are the Record station's, not the pane's. That station already holds one keydown listener
 * for the whole layer — installed once, reading its handlers from refs, which is a rule this build
 * learned four times on four surfaces — so the pane exposes `start`, `keep` and `discard` through a
 * ref and the layer dispatches them. The count is asserted from the layer's side, in the test that
 * mounts the board, and this file asserts that the pane adds no listener of its own: a second owner
 * of the keyboard on one screen is how two keys land in the wrong render.
 */
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecorderPane, type RecorderApi } from '../src/renderer/src/stations/record/RecorderPane.tsx';
import { RigBoard } from '../src/renderer/src/stations/record/RigPanel.tsx';
import type { RecorderView } from '../src/shared/recorder.ts';
import type { RecorderAnswer } from '../src/main/recorder/session.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const RECORDING: RecorderView = {
  phase: 'recording',
  session: '/tmp/session/dataset',
  task: 'push the T block to the target',
  take: { index: 3, frames: 47, seconds: 1.57, success: true, dropped: 0 },
  takes: [],
  line: 'take 3 \u00b7 47 frames \u00b7 1.57 s \u00b7 success fired',
  totals: 'no take recorded yet',
  refusal: null,
};

const IDLE: RecorderView = {
  ...RECORDING,
  phase: 'idle',
  take: null,
  line: 'no take is being recorded',
  takes: [
    {
      index: 0,
      status: 'kept',
      reason: null,
      cutShort: null,
      task: RECORDING.task,
      frames: 40,
      seconds: 2,
      firstStamp: 0,
      lastStamp: 2,
      startedAt: '2026-11-30T09:00:00.000Z',
      endedAt: '2026-11-30T09:00:02.000Z',
      successFired: true,
      successReported: true,
      dropped: 0,
    },
    {
      index: 1,
      status: 'discarded',
      reason: 'grasp-slipped',
      cutShort: null,
      task: RECORDING.task,
      frames: 18,
      seconds: 0.9,
      firstStamp: 0,
      lastStamp: 0.9,
      startedAt: '2026-11-30T09:00:03.000Z',
      endedAt: '2026-11-30T09:00:04.000Z',
      successFired: false,
      successReported: true,
      dropped: 0,
    },
  ],
  totals: '2 takes \u00b7 1 kept \u00b7 1 discarded',
};

let container: HTMLDivElement;
let root: Root;
let calls: string[];
let answer: RecorderAnswer;
let listeners: number;

function bridgeLike(): void {
  (window as unknown as { kepler: unknown }).kepler = {
    recorderView: async (): Promise<RecorderAnswer> => answer,
    recorderOpen: async (): Promise<RecorderAnswer> => {
      calls.push('open');
      return answer;
    },
    recorderStart: async (): Promise<RecorderAnswer> => {
      calls.push('start');
      return answer;
    },
    recorderKeep: async (): Promise<RecorderAnswer> => {
      calls.push('keep');
      return answer;
    },
    recorderDiscard: async (reason: string): Promise<RecorderAnswer> => {
      calls.push(`discard:${reason}`);
      return answer;
    },
    recorderSessions: async () => [],
  };
}

beforeEach(() => {
  calls = [];
  answer = { ok: true, view: IDLE };
  bridgeLike();
  listeners = 0;
  const real = window.addEventListener.bind(window);
  vi.spyOn(window, 'addEventListener').mockImplementation((type: string, listener: never, options?: never) => {
    if (type === 'keydown') listeners += 1;
    return real(type, listener, options);
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (window as unknown as { kepler?: unknown }).kepler;
  vi.restoreAllMocks();
});

async function render(element: ReactElement): Promise<void> {
  await act(async () => {
    root.render(element);
  });
}

function press(key: string): void {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
}

describe('the pane', () => {
  it('shows the frame count, the duration and whether the predicate fired', async () => {
    answer = { ok: true, view: RECORDING };
    await render(<RecorderPane />);
    const line = container.querySelector('[data-recorder-line]');
    expect(line?.textContent).toBe('take 3 \u00b7 47 frames \u00b7 1.57 s \u00b7 success fired');
    expect(container.querySelector('[data-recorder]')?.getAttribute('data-recorder')).toBe('recording');
  });

  it('names what was discarded instead of counting only what was kept', async () => {
    await render(<RecorderPane />);
    expect(container.querySelector('[data-recorder-totals]')?.textContent).toBe('2 takes \u00b7 1 kept \u00b7 1 discarded');
    expect(container.querySelector('[data-recorder-discards]')?.textContent).toBe('1 grasp-slipped');
  });

  it('hands its three gestures to the layer rather than installing a listener of its own', async () => {
    const api: { current: RecorderApi | null } = { current: null };
    await render(<RecorderPane api={api} />);
    await render(<RecorderPane api={api} />);
    expect(listeners).toBe(0);
    expect(api.current).not.toBeNull();
    await act(async () => {
      api.current?.start();
    });
    await act(async () => {
      api.current?.keep();
    });
    await act(async () => {
      api.current?.discard();
    });
    expect(calls).toEqual(['start', 'keep', 'discard:operator-discarded']);
  });

  it('is driven by the Record layer’s one listener, and leaves a picker alone', async () => {
    await render(<RigBoard />);
    expect(listeners).toBe(1);
    press('s');
    await act(async () => undefined);
    press('k');
    await act(async () => undefined);
    press('d');
    await act(async () => undefined);
    expect(calls).toEqual(['start', 'keep', 'discard:operator-discarded']);
    const select = container.querySelector('select');
    expect(select).not.toBeNull();
    calls = [];
    act(() => {
      select!.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
    });
    await act(async () => undefined);
    expect(calls).toEqual([]);
  });

  it('prints the refusal instead of looking idle when a gesture does not land', async () => {
    answer = { ok: false, refusal: 'no driver is connected, so there is nothing to record: connect the rig first' };
    const api: { current: RecorderApi | null } = { current: null };
    await render(<RecorderPane api={api} />);
    await act(async () => {
      api.current?.start();
    });
    expect(container.querySelector('[data-recorder-refusal]')?.textContent ?? '').toContain('no driver is connected');
  });
});
