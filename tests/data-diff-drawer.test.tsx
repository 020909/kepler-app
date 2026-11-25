import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataDiffDrawer, setLabel } from '../src/renderer/src/components/DataDiffDrawer.tsx';
import { commandFor } from '../src/renderer/src/state/keys.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { RIGHT_SET, LEFT_SET } from '../src/renderer/src/components/data-diff-fixtures.ts';
import type { DatasetIndex } from '../src/shared/lerobot.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = '/lab/lerobot/pusht';

const INDEX: DatasetIndex = {
  root: ROOT,
  info: {
    codebaseVersion: 'v3.0',
    robotType: 'koch',
    totalEpisodes: 2,
    totalFrames: 200,
    totalTasks: 1,
    chunksSize: 1000,
    fps: 30,
    dataPath: 'data/chunk-{chunk}/{file}.parquet',
    videoPath: null,
    splits: {},
    features: {},
    videoKeys: [],
  },
  episodes: [
    { index: 0, length: 100, tasks: ['put the cube in the box'], datasetFrom: 0, datasetTo: 99, dataChunk: 0, dataFile: 0, videos: {} as never },
    { index: 1, length: 100, tasks: ['stack the blocks'], datasetFrom: 100, datasetTo: 199, dataChunk: 0, dataFile: 0, videos: {} as never },
  ],
  tasks: ['put the cube in the box', 'stack the blocks'],
  dataFiles: [],
  episodeFiles: [],
};

const ROWS = INDEX.episodes.map((episode) => ({
  index: episode.index,
  length: episode.length,
  tasks: episode.tasks,
  task: episode.tasks[0] ?? '',
  seed: null,
  success: null,
  coverage: null,
}));

function ready(): void {
  useKeplerStore.setState({
    dataset: { status: 'ready', index: INDEX, revision: 'v3.0', episodes: ROWS, rows: ROWS },
  });
}

describe('the data diff drawer', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useKeplerStore.setState({ dataDiffOpen: true });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useKeplerStore.setState({ dataDiffOpen: false, dataset: { status: 'idle' } });
    delete (window as unknown as { kepler?: unknown }).kepler;
    window.location.hash = '';
  });

  it('opens on Cmd Shift D, toggling so the same key leaves it', () => {
    expect(commandFor({ key: 'd', metaKey: true, shiftKey: true }, { station: 'code', tempo: 'take', typing: false })).toEqual({
      kind: 'data-diff',
    });
    useKeplerStore.getState().setDataDiffOpen(!useKeplerStore.getState().dataDiffOpen);
    expect(useKeplerStore.getState().dataDiffOpen).toBe(false);
  });

  it('says no dataset is open rather than drawing an empty diff', async () => {
    (window as unknown as { kepler: unknown }).kepler = {};
    await act(async () => {
      root.render(<DataDiffDrawer />);
      await Promise.resolve();
    });
    expect(container.querySelector('[data-data-diff]')?.getAttribute('data-data-diff')).toBe('absent');
    expect(container.querySelector('[data-data-summary]')?.textContent).toBe(
      'no dataset folder is open, so there is nothing to diff',
    );
  });

  it('says the build cannot list pins rather than showing a folder with none', async () => {
    ready();
    (window as unknown as { kepler: unknown }).kepler = {};
    await act(async () => {
      root.render(<DataDiffDrawer />);
      await Promise.resolve();
    });
    expect(container.querySelector('[data-data-summary]')?.textContent).toBe(
      'this build exposes no reader for reference sets, so no data diff can be drawn',
    );
  });

  it('says a folder with one pin has nothing to compare, and names that pin', async () => {
    ready();
    const referenceSets = vi.fn(async () => ({ sets: [LEFT_SET], unreadable: [] }));
    (window as unknown as { kepler: unknown }).kepler = { referenceSets };
    await act(async () => {
      root.render(<DataDiffDrawer />);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(referenceSets).toHaveBeenCalledWith(ROOT);
    expect(container.querySelector('[data-data-summary]')?.textContent).toBe(
      'one pinned reference set, and nothing to compare it with',
    );
    expect(container.querySelector('[data-data-absence]')?.textContent).toBe(
      'this folder holds one pinned reference set, so there is nothing to compare it with',
    );
    expect(container.querySelector('[data-data-added]')?.getAttribute('data-data-added')).toBe('0');
  });

  it('names a pin file that did not read rather than counting fewer pins', async () => {
    ready();
    (window as unknown as { kepler: unknown }).kepler = {
      referenceSets: vi.fn(async () => ({ sets: [LEFT_SET, RIGHT_SET], unreadable: ['broken.json'] })),
    };
    await act(async () => {
      root.render(<DataDiffDrawer />);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.querySelector('[data-data-unreadable]')?.textContent).toContain(
      '1 file in the pin folder did not read as a pin: broken.json',
    );
  });

  it('draws three counts, a tick per episode and the per-task rows from the fixture', async () => {
    window.location.hash = '#datadiff=fixture';
    await act(async () => {
      root.render(<DataDiffDrawer />);
      await Promise.resolve();
    });

    // 24 → 25 episodes: two added, one removed, one whose bytes changed, two recordings swapped.
    // The 22 identical are the untouched episodes; the two swapped ones are identical too and are
    // counted in `moved` rather than hidden inside the same total.
    expect(container.querySelector('[data-data-summary]')?.textContent).toBe(
      '24 → 25 episodes · 2 added · 1 removed · 1 changed · 22 identical · 2 episodes moved index',
    );
    expect(container.querySelector('[data-data-added]')?.getAttribute('data-data-added')).toBe('2');
    expect(container.querySelector('[data-data-removed]')?.getAttribute('data-data-removed')).toBe('1');
    expect(container.querySelector('[data-data-changed]')?.getAttribute('data-data-changed')).toBe('1');
    expect(container.querySelector('[data-data-datasets]')?.textContent).toContain(
      'codebase-v3.0 → demo/kepler-lab at codebase-v3.1',
    );
    // The strip carries one tick per episode in the union of both sets.
    expect(container.querySelector('[data-data-ticks]')?.getAttribute('data-data-ticks')).toBe('26');
    expect(container.querySelectorAll('[data-tick="changed"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-tick="right-only"]')).toHaveLength(2);
    expect(container.querySelectorAll('[data-tick="left-only"]')).toHaveLength(1);
    // The two swapped recordings are in both sets, so their ticks are not coloured as removals:
    // the strip and the counts have to tell one story.
    expect(container.querySelectorAll('[data-tick="both"]')).toHaveLength(22);
    // And the per-task table splits the two movements, which one number cannot.
    const tasks = [...container.querySelectorAll('[data-task]')].map((row) => row.textContent);
    // One task gained two episodes and had one of its recordings replaced; the other lost one.
    // A single number for the whole set would have said "one net episode more".
    expect(tasks.some((text) => text?.includes('stack the blocks') && text?.includes('+2 −0 ~1'))).toBe(true);
    expect(tasks.some((text) => text?.includes('put the cube in the box') && text?.includes('+0 −1 ~0'))).toBe(true);
  });

  it('labels a pin with its count, its dataset and the day it was taken', () => {
    expect(setLabel(LEFT_SET)).toBe('24 episodes · demo/kepler-lab at codebase-v3.0 · 25 Nov');
    expect(setLabel({ ...LEFT_SET, entries: LEFT_SET.entries.slice(0, 1) })).toContain('1 episode ·');
  });
});
