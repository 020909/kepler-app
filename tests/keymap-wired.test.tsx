import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STATION_IDS } from '../src/renderer/src/design/shell.ts';
import { useKeymap } from '../src/renderer/src/state/keys.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { FossilIndexView } from '../src/shared/fossil.ts';

/** Two iterations at a minimum: what two presses of comma and period can tell apart. */
function lab(): FossilIndexView {
  const attempt = (id: number, day: number) => ({
    id,
    kind: 'train' as const,
    job: `job-${id}`,
    path: `outputs/train/${id}`,
    stamp: null,
    startedAtMs: Date.UTC(2026, 10, day),
    clockSource: 'file-time' as const,
    order: id,
    config: {
      datasetRepo: 'me/pusht',
      datasetRevision: null,
      policyType: 'act',
      batchSize: null,
      steps: null,
      seed: null,
      resume: null,
      evalFreq: null,
      outputDir: null,
      jobName: null,
    },
    file: `outputs/train/${id}/train_config.json`,
  });
  const evaluation = (id: number, attemptId: number, rollouts: number, successes: number) => ({
    id,
    attemptId,
    file: `outputs/eval/${id}`,
    rollouts,
    successes,
    rate: (successes / rollouts) * 100,
    seedMin: null,
    seedMax: null,
    seedsContiguous: false,
    checkpointId: `digest${attemptId}`,
    evalSeconds: null,
    statedRate: null,
  });
  return {
    root: '/lab',
    indexFile: '/lab/index.json',
    files: [],
    notes: [],
    attempts: [attempt(412, 12), attempt(413, 14)],
    evaluations: [evaluation(1, 412, 40, 27), evaluation(2, 413, 50, 33)],
    totals: { attempts: 2, evaluations: 2, rollouts: 90 },
    ms: 1,
  } as FossilIndexView;
}

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Keyed(): null {
  useKeymap();
  return null;
}

/** A keystroke as the window receives it, with the target the browser would report. */
function press(key: string, options: { meta?: boolean; target?: EventTarget } = {}): void {
  const event = new KeyboardEvent('keydown', {
    key,
    metaKey: options.meta === true,
    bubbles: true,
    cancelable: true,
  });
  act(() => {
    (options.target ?? window).dispatchEvent(event);
  });
}

describe('the keymap, wired into a running shell', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useKeplerStore.setState({ station: 'code' });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(<Keyed />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('moves between stations on the digits', () => {
    press('3', { meta: true });
    expect(useKeplerStore.getState().station).toBe(STATION_IDS[2]);
    press('1', { meta: true });
    expect(useKeplerStore.getState().station).toBe(STATION_IDS[0]);
  });

  it('opens the folder a person chose through both doors', async () => {
    const openDataset = vi.fn(async () => ({ episodes: [] }));
    const fossilIndex = vi.fn(async () => ({ root: '/tmp/lab', evaluations: [], log: [] }));
    const opened = vi.fn(async () => '/tmp/lab');
    (window as unknown as { kepler: unknown }).kepler = { openFolder: opened, openDataset, fossilIndex };

    press('o', { meta: true });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(opened).toHaveBeenCalledTimes(1);
    expect(openDataset).toHaveBeenCalledWith('/tmp/lab');
    expect(fossilIndex).toHaveBeenCalledWith('/tmp/lab');
  });

  it('cancelling the folder dialog leaves what is open alone', async () => {
    const openDataset = vi.fn(async () => ({ episodes: [] }));
    const fossilIndex = vi.fn(async () => ({ root: '/tmp/lab', evaluations: [], log: [] }));
    (window as unknown as { kepler: unknown }).kepler = {
      openFolder: vi.fn(async () => null),
      openDataset,
      fossilIndex,
    };

    press('o', { meta: true });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(openDataset).not.toHaveBeenCalled();
    expect(fossilIndex).not.toHaveBeenCalled();
  });

  it('takes Enter from the brief to the comparison, and P reaches the same station', () => {
    useKeplerStore.setState({ station: 'evaluate' });
    press('Enter');
    expect(useKeplerStore.getState().station).toBe('replay');

    useKeplerStore.setState({ station: 'code' });
    press('p');
    expect(useKeplerStore.getState().station).toBe('replay');
  });

  it('presses A and puts the recorded proposal on screen', async () => {
    press('a');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const { useBeatStore } = await import('../src/renderer/src/state/beats.ts');
    expect(useBeatStore.getState().beat).toBe('code-proposal');
    expect(useKeplerStore.getState().station).toBe('code');
    expect(useKeplerStore.getState().proposal).not.toBeNull();
  });

  it('steps the one selection on comma and period at Fit tempo, one step per press', () => {
    useKeplerStore.setState({
      tempo: 'fit',
      iterationId: null,
      fossils: { status: 'ready', root: '/lab', index: lab() },
    });

    // Nothing is selected but the strip marks the newest row, so the first press writes that
    // choice down; every press after it moves exactly one iteration.
    press('.');
    expect(useKeplerStore.getState().iterationId).toBe('#413');
    press(',');
    expect(useKeplerStore.getState().iterationId).toBe('#412');
    // One press, one step: a second handler on the same key would land two rows away.
    press(',');
    expect(useKeplerStore.getState().iterationId).toBe('#412');
  });

  it('leaves the selection alone at Take tempo, where the same keys move the transport', () => {
    useKeplerStore.setState({
      tempo: 'take',
      iterationId: '#412',
      fossils: { status: 'ready', root: '/lab', index: lab() },
    });
    press('.');
    press('.');
    expect(useKeplerStore.getState().iterationId).toBe('#412');
  });

  it('switches tempo on T, which is how a person reaches the other meaning of the key', () => {
    useKeplerStore.setState({ tempo: 'take' });
    press('t');
    expect(useKeplerStore.getState().tempo).toBe('fit');
    press('T');
    expect(useKeplerStore.getState().tempo).toBe('take');
  });

  it('does not step an iteration out of a field a person is typing into', () => {
    useKeplerStore.setState({
      tempo: 'fit',
      iterationId: '#413',
      fossils: { status: 'ready', root: '/lab', index: lab() },
    });
    const field = document.createElement('textarea');
    document.body.append(field);
    field.focus();
    press(',', { target: field });
    field.remove();
    expect(useKeplerStore.getState().iterationId).toBe('#413');
  });

  it('types into a field instead of firing a command from it', () => {
    const field = document.createElement('textarea');
    document.body.append(field);
    field.focus();
    press('c', { meta: true, target: field });
    field.remove();
    // Nothing was copied and nothing moved: the silent proof is the station.
    expect(useKeplerStore.getState().station).toBe('code');
  });
});
