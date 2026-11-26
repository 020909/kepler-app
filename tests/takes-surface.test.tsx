import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CorpusDrawer } from '../src/renderer/src/components/CorpusDrawer.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { TakeChip, TakeTable } from '../src/shared/takes.ts';
import { defaultTakeQuery } from '../src/shared/takes.ts';
import type { DatasetIndex } from '../src/shared/lerobot.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = '/Users/alymaknojiya/.capy/work/kepler-datasets/libero';

const INDEX: DatasetIndex = {
  root: ROOT,
  info: {
    codebaseVersion: 'v3.0',
    robotType: 'panda',
    totalEpisodes: 3,
    totalFrames: 180,
    totalTasks: 2,
    chunksSize: 1000,
    fps: 10,
    dataPath: 'data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet',
    videoPath: null,
    splits: {},
    features: {},
    videoKeys: [],
  },
  episodes: [],
  tasks: [],
  dataFiles: [],
  episodeFiles: [],
};

const TABLE: TakeTable = {
  root: ROOT,
  rows: [
    { take_id: 4, task: 'stack the blocks', frames: 60, seconds: 6, stalled: true, max_joint_margin: 1.2, verdict: 'pass', worst_frame: 20 },
    { take_id: 7, task: 'fold the cloth', frames: 60, seconds: 6, stalled: false, max_joint_margin: 0.8, verdict: 'none', worst_frame: null },
    { take_id: 11, task: 'stack the blocks', frames: 90, seconds: 9, stalled: true, max_joint_margin: 1.9, verdict: 'none', worst_frame: 12 },
  ],
  read: 3,
  total: 3,
  complete: true,
  frames: 210,
  elapsedMs: 41,
  absence: null,
  keptRate: null,
};

const CHIP: TakeChip = {
  id: 'chip-01-stalled-gripper',
  name: 'stalled gripper',
  query: {
    ...defaultTakeQuery(),
    where: [{ column: 'stalled', op: '=', value: 'true' }],
  },
  savedAt: '2026-11-26T04:00:00.000Z',
};

function bridgeFor(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    corpus: vi.fn(async () => []),
    takesTable: vi.fn(async () => TABLE),
    takeChips: vi.fn(async (): Promise<readonly TakeChip[]> => [CHIP]),
    saveTakeChip: vi.fn(async (request: { name: string; query: TakeChip['query'] }) => ({
      id: 'chip-02',
      name: request.name,
      query: request.query,
      savedAt: '2026-11-26T05:00:00.000Z',
    })),
    removeTakeChip: vi.fn(async () => []),
    ...overrides,
  };
}

describe('the take query surface', () => {
  let container: HTMLDivElement;
  let root: Root;

  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  const openTakes = async (): Promise<void> => {
    await act(async () => {
      root.render(<CorpusDrawer />);
    });
    await settle();
    const tab = container.querySelector('[data-corpus-tab="takes"]');
    expect(tab).not.toBeNull();
    await act(async () => {
      (tab as HTMLButtonElement).click();
    });
    await settle();
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    /** The dataset a person opened: the table is a table of this folder, not of a hash. */
    useKeplerStore.setState({
      corpusOpen: true,
      fossils: { status: 'idle' } as never,
      dataset: { status: 'ready', index: INDEX, revision: null, episodes: [], rows: [] } as never,
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useKeplerStore.setState({ corpusOpen: false, dataset: { status: 'idle' } as never });
    delete (window as unknown as { kepler?: unknown }).kepler;
    window.location.hash = '';
  });

  it('reads the open dataset through the bridge when a person opens the takes tab', async () => {
    const bridge = bridgeFor();
    (window as unknown as { kepler?: unknown }).kepler = bridge;
    await openTakes();
    expect(bridge['takesTable']).toHaveBeenCalledWith({ root: ROOT });
    expect(container.querySelectorAll('[data-take-row]').length).toBe(3);
    expect(container.querySelector('[data-takes-summary]')?.textContent).toContain('3 of 3 takes match');
    expect(container.querySelector('[data-takes-summary]')?.textContent).toContain('3 of 3 read');
  });

  it('opens a take at the frame the table measured as its worst, not at frame zero', async () => {
    useKeplerStore.setState({
      dataset: {
        status: 'ready',
        index: INDEX,
        revision: null,
        episodes: [],
        rows: [
          { index: 4, task: 'stack the blocks', length: 60, success: null, cameras: 0, initialDigest: null },
          { index: 7, task: 'fold the cloth', length: 60, success: null, cameras: 0, initialDigest: null },
        ],
      } as never,
      station: 'visualise',
      arrival: null,
    });
    (window as unknown as { kepler?: unknown }).kepler = bridgeFor();
    await openTakes();

    const first = container.querySelector('[data-take-row="4"] .takes-open');
    expect(first).not.toBeNull();
    await act(async () => {
      (first as HTMLButtonElement).click();
    });
    await settle();
    const state = useKeplerStore.getState();
    expect(state.station).toBe('visualise');
    expect(state.arrival).toEqual({ episode: 4, frame: 20 });
    expect(container.querySelector('[data-takes-note]')?.textContent ?? container.textContent).toContain('frame 20');

    const second = container.querySelector('[data-take-row="7"] .takes-open');
    await act(async () => {
      (second as HTMLButtonElement).click();
    });
    await settle();
    expect(useKeplerStore.getState().arrival).toBeNull();
  });

  it('says there is no table when no dataset is open, rather than showing an empty one', async () => {
    useKeplerStore.setState({ dataset: { status: 'idle' } as never });
    const bridge = bridgeFor();
    (window as unknown as { kepler?: unknown }).kepler = bridge;
    await openTakes();
    expect(container.querySelector('[data-takes-summary]')?.textContent).toBe(
      'no dataset is open, so there is no take table to query',
    );
    expect(bridge['takesTable']).not.toHaveBeenCalled();
  });

  it('answers the question "every take where the gripper stalled and the task was stack the blocks"', async () => {
    (window as unknown as { kepler?: unknown }).kepler = bridgeFor();
    await openTakes();

    const stalled = container.querySelector('[data-take-column="stalled"]');
    expect(stalled).not.toBeNull();
    await act(async () => {
      (stalled as HTMLButtonElement).click();
    });
    await settle();
    expect([...container.querySelectorAll('[data-take-row]')].map((row) => row.getAttribute('data-take-row'))).toEqual([
      '4',
      '7',
      '11',
    ]);

    const add = container.querySelector('select[name="take-add-column"]') as HTMLSelectElement;
    await act(async () => {
      add.value = 'stalled';
      add.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
    const addButton = [...container.querySelectorAll('button')].find((button) => button.textContent === 'add filter');
    await act(async () => {
      (addButton as HTMLButtonElement).click();
    });
    await settle();

    const value = container.querySelector('input[name="take-value-0"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(value, 'true');
      value.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle();
    expect([...container.querySelectorAll('[data-take-row]')].map((row) => row.getAttribute('data-take-row'))).toEqual([
      '4',
      '11',
    ]);

    const addTask = container.querySelector('select[name="take-add-column"]') as HTMLSelectElement;
    await act(async () => {
      addTask.value = 'task';
      addTask.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
    const addSecond = [...container.querySelectorAll('button')].find((button) => button.textContent === 'add filter');
    await act(async () => {
      (addSecond as HTMLButtonElement).click();
    });
    await settle();
    /** A task is matched by substring, which is what the operator list offers for text. */
    const taskOp = container.querySelector('select[name="take-op-1"]') as HTMLSelectElement;
    await act(async () => {
      taskOp.value = 'contains';
      taskOp.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
    const taskValue = container.querySelector('input[name="take-value-1"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(taskValue, 'stack');
      taskValue.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle();
    expect([...container.querySelectorAll('[data-take-row]')].map((row) => row.getAttribute('data-take-row'))).toEqual([
      '4',
      '11',
    ]);
  });

  it('runs a saved chip from its own stored query', async () => {
    (window as unknown as { kepler?: unknown }).kepler = bridgeFor();
    await openTakes();
    const chip = container.querySelector('[data-take-chip="chip-01-stalled-gripper"] button');
    await act(async () => {
      (chip as HTMLButtonElement).click();
    });
    await settle();
    expect([...container.querySelectorAll('[data-take-row]')].map((row) => row.getAttribute('data-take-row'))).toEqual([
      '4',
      '11',
    ]);
  });

  it('saves the question a person built, through the bridge, and offers it as a chip', async () => {
    const bridge = bridgeFor();
    (window as unknown as { kepler?: unknown }).kepler = bridge;
    await openTakes();

    const name = container.querySelector('input[name="take-chip-name"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(name, 'my question');
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle();
    const save = container.querySelector('[data-takes-save]');
    await act(async () => {
      (save as HTMLButtonElement).click();
    });
    await settle();

    expect(bridge['saveTakeChip']).toHaveBeenCalledTimes(1);
    const saved = (bridge['saveTakeChip'] as unknown as { mock: { calls: [{ name: string; query: unknown }][] } }).mock
      .calls[0]![0];
    expect(saved.name).toBe('my question');
    expect(saved.query).toEqual(defaultTakeQuery());
    expect(container.querySelector('[data-take-chip="chip-02"]')).not.toBeNull();
    expect(container.querySelector('[data-takes-note]')?.textContent).toBe('saved "my question"');
  });

  it('refuses a filter whose value is not of its column\'s kind, in the panel', async () => {
    (window as unknown as { kepler?: unknown }).kepler = bridgeFor();
    await openTakes();
    const add = container.querySelector('select[name="take-add-column"]') as HTMLSelectElement;
    await act(async () => {
      add.value = 'frames';
      add.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
    const addButton = [...container.querySelectorAll('button')].find((button) => button.textContent === 'add filter');
    await act(async () => {
      (addButton as HTMLButtonElement).click();
    });
    await settle();
    const value = container.querySelector('input[name="take-value-0"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(value, 'many');
      value.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle();
    expect(container.querySelector('[data-takes-refusal]')?.textContent).toContain('frames is a number');
    expect(container.querySelectorAll('[data-take-row]').length).toBe(0);
  });

  it('opens the take a person clicks, on the episode table the build already has', async () => {
    (window as unknown as { kepler?: unknown }).kepler = bridgeFor();
    useKeplerStore.setState({
      dataset: {
        status: 'ready',
        index: INDEX,
        revision: null,
        episodes: [],
        rows: [
          { index: 4, length: 60, tasks: ['stack the blocks'] },
          { index: 7, length: 60, tasks: ['fold the cloth'] },
          { index: 11, length: 90, tasks: ['stack the blocks'] },
        ],
      } as never,
    });
    await openTakes();
    const first = container.querySelector('[data-take-row="4"] button') as HTMLButtonElement;
    await act(async () => {
      first.click();
    });
    await settle();
    expect(useKeplerStore.getState().station).toBe('visualise');
    expect(useKeplerStore.getState().selection?.episodeIndex).toBe(4);
    expect(container.querySelector('[data-takes-note]')?.textContent).toBe(
      'episode 4 at frame 20, the frame the take table measured as its worst',
    );
  });

  it('does not reach for the bridge when the tab was never opened', async () => {
    const bridge = bridgeFor();
    (window as unknown as { kepler?: unknown }).kepler = bridge;
    await act(async () => {
      root.render(<CorpusDrawer />);
    });
    await settle();
    expect(bridge['takesTable']).not.toHaveBeenCalled();
    expect(container.querySelector('[data-takes]')).toBeNull();
  });
});
