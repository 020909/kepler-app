// @vitest-environment jsdom
/**
 * The Data station reads the dataset the window has open.
 *
 * The station used to open empty however much was on screen, because nothing wired the reader's
 * index to the station that reads it. What this proves is the join: one dataset loaded into the
 * store reaches the station as its episodes, with the folder's own numbers on the identity line, and
 * a folder that failed to read arrives as the error that names the file rather than as an empty
 * table. The fixture index is written out here rather than generated, so the counts asserted below
 * are the counts in the fixture.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StationSurface } from '../src/renderer/src/components/StationSurface.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { DatasetIndex } from '../src/shared/lerobot.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const INDEX: DatasetIndex = {
  root: '/lab/datasets/so101-pick',
  info: {
    codebaseVersion: 'v3.0',
    robotType: 'so101',
    totalEpisodes: 3,
    totalFrames: 240,
    totalTasks: 1,
    chunksSize: 1000,
    fps: 30,
    dataPath: 'data',
    videoPath: null,
    splits: {},
    features: {},
    videoKeys: [],
    generated: null,
  },
  episodes: [
    { index: 0, length: 80, tasks: ['pick the cube'], datasetFrom: 0, datasetTo: 79, dataChunk: 0, dataFile: 0, videos: {} as never },
    { index: 1, length: 90, tasks: ['pick the cube'], datasetFrom: 80, datasetTo: 169, dataChunk: 0, dataFile: 0, videos: {} as never },
    { index: 2, length: 70, tasks: ['pick the cube'], datasetFrom: 170, datasetTo: 239, dataChunk: 0, dataFile: 0, videos: {} as never },
  ],
  tasks: ['pick the cube'],
  dataFiles: ['data/chunk-000/file-000.parquet'],
  episodeFiles: [],
};

describe('the data station in the rail', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useKeplerStore.setState({ station: 'data', fossils: { status: 'idle' }, selection: null, dataset: { status: 'idle' } } as never);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useKeplerStore.setState({ dataset: { status: 'idle' }, selection: null } as never);
  });

  it('opens one dataset to its episodes', async () => {
    useKeplerStore.getState().loadDataset(INDEX, null);
    await act(async () => root.render(<StationSurface />));

    const surface = container.querySelector('[data-data-state="ready"]');
    expect(surface, 'the station shows the dataset rather than its empty state').not.toBeNull();
    // Every episode the index holds is a row, in the dataset's own order.
    const rows = [...container.querySelectorAll('[data-episode-row]')].map((row) => row.getAttribute('data-episode-row'));
    expect(rows).toEqual(['0', '1', '2']);
    // And the identity line is the folder's own facts, not a plausible default.
    const identity = container.querySelector('[data-dataset-id]');
    expect(identity?.getAttribute('data-dataset-id')).toBe('/lab/datasets/so101-pick');
    expect(identity?.textContent).toContain('3 episodes');
    expect(identity?.textContent).toContain('30 fps');
    expect(identity?.textContent).toContain('so101');
  });

  it('stays empty, with its three ways in, when no dataset is open', async () => {
    await act(async () => root.render(<StationSurface />));
    expect(container.querySelector('[data-data-state="empty"]')).not.toBeNull();
    expect([...container.querySelectorAll('[data-way]')].map((way) => way.getAttribute('data-way'))).toEqual([
      'open-folder',
      'import',
      'generate',
    ]);
  });

  it('names the file when the folder could not be read', async () => {
    useKeplerStore.getState().beginLoad('episodes.jsonl');
    useKeplerStore.getState().failDataset('line 12 is not JSON');
    await act(async () => root.render(<StationSurface />));
    expect(container.querySelector('[data-data-state="error"]')).not.toBeNull();
    expect(container.textContent).toContain('line 12 is not JSON');
    expect(container.querySelector('[data-error-file]')?.getAttribute('data-error-file')).toBe('episodes.jsonl');
  });
});
