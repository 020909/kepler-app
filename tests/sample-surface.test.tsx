import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CompareStation } from '../src/renderer/src/stations/compare/CompareStation.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { DatasetIndex } from '../src/shared/lerobot.ts';
import type { SampleRead } from '../src/main/sample/index.ts';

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
  ],
  tasks: ['put the cube in the box'],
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

const READ: SampleRead = {
  root: ROOT,
  evaluation: null,
  refusal: null,
  sample: {
    id: 'koch-episodes',
    version: 'v3.0',
    recordedAt: "from the dataset's own index",
    rig: 'koch',
    instructions: 'put the cube in the box',
    candidateRevision: 'the open dataset',
    validity: { count: 2, heldOut: null, fromCandidateRevision: null },
    states: [
      { id: 'blake3-aa', index: 0, failures: 1, trials: 1, thumbnail: null, frame: null },
      { id: 'blake3-bb', index: 1, failures: 0, trials: 1, thumbnail: null, frame: null },
    ],
    excluded: [],
  },
};

describe('the sample the comparison shows', () => {
  let container: HTMLDivElement;
  let root: Root;

  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    window.location.hash = '';
    useKeplerStore.setState({ dataset: { status: 'ready', index: INDEX, revision: 'v3.0', episodes: ROWS, rows: ROWS } });
    useKeplerStore.setState({ fossils: { status: 'idle' } });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as unknown as { kepler?: unknown }).kepler;
    useKeplerStore.setState({ dataset: { status: 'idle' }, fossils: { status: 'idle' } });
  });

  it('reads the sample from the corpus and says where it came from', async () => {
    const sample = vi.fn(async () => READ);
    (window as unknown as { kepler: unknown }).kepler = { sample };
    act(() => root.render(<CompareStation />));
    await settle();

    expect(sample).toHaveBeenCalledWith({ root: ROOT, evaluation: null });
    expect(container.querySelector('[data-sample-source]')?.getAttribute('data-sample-source')).toBe('unordered');
    expect(container.querySelector('.sample-line')?.textContent).toContain('2 states');
    // The two facts a dataset cannot know are printed as unknown, never as a comfortable default.
    expect(container.textContent).toContain('held out: unknown');
  });

  it('says which fact is missing instead of falling back to a fixture', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      sample: vi.fn(async () => ({
        root: ROOT,
        evaluation: null,
        sample: null,
        refusal: 'no episode in this dataset yielded an initial state, so there is no sample to read',
      })),
    };
    act(() => root.render(<CompareStation />));
    await settle();
    expect(container.querySelector('[data-sample-refusal]')?.textContent).toContain('no episode in this dataset');
    // Nothing from a fixture: the panel is absent, so a picture cannot pass for the corpus.
    expect(container.querySelector('.sample-line')).toBeNull();
  });
});
