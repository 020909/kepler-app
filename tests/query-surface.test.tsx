import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DiscriminateBuilder } from '../src/renderer/src/stations/episode/DiscriminateBuilder.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { DatasetIndex } from '../src/shared/lerobot.ts';
import type { QueryScore } from '../src/main/query/index.ts';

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
    { index: 1, length: 240, tasks: ['stack the blocks'], datasetFrom: 100, datasetTo: 339, dataChunk: 0, dataFile: 0, videos: {} as never },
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

const EVALUATION = {
  id: 1,
  attemptId: 1,
  file: 'outputs/eval/2026-11-25/00-00-00_job/eval_info.json',
  rollouts: 4,
  successes: 1,
  rate: 25,
  seedMin: 1,
  seedMax: 4,
  seedsContiguous: true,
  checkpointId: null,
  evalSeconds: 12,
  statedRate: null,
};

const ANSWER: QueryScore = {
  rows: [
    { episode: 0, matched: false, failed: false },
    { episode: 1, matched: true, failed: true },
  ],
  episodes: 2,
  measured: 2,
  unmeasured: 0,
  outcomes: { rollouts: [], failed: new Map(), refusal: null },
};

function ready(): void {
  useKeplerStore.setState({
    dataset: { status: 'ready', index: INDEX, revision: 'v3.0', episodes: ROWS, rows: ROWS },
  });
  useKeplerStore.setState({
    fossils: {
      status: 'ready',
      root: ROOT,
      index: {
        root: ROOT,
        attempts: [],
        evaluations: [EVALUATION],
        files: [],
        notes: [],
        totals: { attempts: 0, evaluations: 1, rollouts: 4 },
        indexFile: '',
        ms: 1,
      },
    },
  });
}

describe('the discriminating query a person states', () => {
  let container: HTMLDivElement;
  let root: Root;

  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  const field = (name: string): HTMLInputElement | HTMLSelectElement =>
    container.querySelector(`[data-query-field="${name}"]`) as HTMLInputElement | HTMLSelectElement;

  const write = async (name: string, value: string): Promise<void> => {
    const element = field(name);
    await act(async () => {
      const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useKeplerStore.setState({ dataset: { status: 'idle' }, fossils: { status: 'idle' } });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as unknown as { kepler?: unknown }).kepler;
    useKeplerStore.setState({ dataset: { status: 'idle' }, fossils: { status: 'idle' } });
  });

  it('is what the station shows with no dataset and no fixture, and it measures nothing', async () => {
    act(() => root.render(<DiscriminateBuilder />));
    await settle();
    expect(container.querySelector('[data-query-builder]')?.getAttribute('data-query-builder')).toBe('draft');
    expect(container.querySelector('[data-query-line]')?.textContent).toBe('episode_length > ?');
    // No bar at all until something is scored: an empty corpus would answer "0 of 0 separated".
    expect(container.querySelector('[data-corpus-bar], .discriminate-bar')).toBeNull();
  });

  it('refuses in words when there is no number to compare', async () => {
    ready();
    act(() => root.render(<DiscriminateBuilder />));
    await settle();
    await act(async () => {
      (container.querySelector('[data-query-ask]') as HTMLButtonElement).click();
      await Promise.resolve();
    });
    await settle();
    expect(container.querySelector('[data-query-refusal]')?.textContent).toContain('there is nothing to compare');
  });

  it('refuses when there is no dataset open, naming what is missing', async () => {
    useKeplerStore.setState({ dataset: { status: 'idle' } });
    useKeplerStore.setState({
      fossils: {
        status: 'ready',
        root: ROOT,
        index: {
          root: ROOT,
          attempts: [],
          evaluations: [EVALUATION],
          files: [],
          notes: [],
          totals: { attempts: 0, evaluations: 1, rollouts: 4 },
          indexFile: '',
          ms: 1,
        },
      },
    });
    const scoreQuery = vi.fn(async () => ANSWER);
    (window as unknown as { kepler: unknown }).kepler = { scoreQuery };
    act(() => root.render(<DiscriminateBuilder />));
    await settle();
    await write('value', '200');
    await act(async () => {
      (container.querySelector('[data-query-ask]') as HTMLButtonElement).click();
      await Promise.resolve();
    });
    await settle();
    expect(scoreQuery).not.toHaveBeenCalled();
    expect(container.querySelector('[data-query-refusal]')?.textContent).toContain('no dataset is open');
  });

  it('asks the channel for the score a person stated and prints the rows it answered', async () => {
    ready();
    const scoreQuery = vi.fn(async () => ANSWER);
    (window as unknown as { kepler: unknown }).kepler = { scoreQuery };
    act(() => root.render(<DiscriminateBuilder />));
    await settle();
    await write('value', '200');
    await act(async () => {
      (container.querySelector('[data-query-ask]') as HTMLButtonElement).click();
      await Promise.resolve();
      await Promise.resolve();
    });
    await settle();

    expect(scoreQuery).toHaveBeenCalledTimes(1);
    expect(scoreQuery).toHaveBeenCalledWith({ root: ROOT, evaluation: EVALUATION.file, draft: { column: 'episode_length', comparator: '>', value: '200' } });
    expect(container.querySelector('[data-query-line]')?.textContent).toContain('episode_length > 200');
    expect(container.querySelector('[data-query-line]')?.textContent).toContain('2 of 2 episodes measured');
    expect(container.querySelector('[data-query-builder]')?.getAttribute('data-query-builder')).toBe('ready');
    expect(container.querySelector('[data-query-refusal]')).toBeNull();
  });

  it('prints the channel\u2019s refusal when the evaluation names no outcome', async () => {
    ready();
    (window as unknown as { kepler: unknown }).kepler = {
      scoreQuery: vi.fn(async () => {
        throw new Error('holds no per_episode list, so no episode in it has an outcome this build can read');
      }),
    };
    act(() => root.render(<DiscriminateBuilder />));
    await settle();
    await write('value', '200');
    await act(async () => {
      (container.querySelector('[data-query-ask]') as HTMLButtonElement).click();
      await Promise.resolve();
      await Promise.resolve();
    });
    await settle();
    expect(container.querySelector('[data-query-refusal]')?.textContent).toContain('holds no per_episode list');
  });
});
