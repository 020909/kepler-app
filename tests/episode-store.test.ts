import { beforeEach, describe, expect, it } from 'vitest';
import {
  createEpisodeSlice,
  rowsOf,
  selectedRow,
  indexOf,
  type EpisodeSelection,
  type EpisodeSlice,
} from '../src/renderer/src/state/episodes.ts';
import { liberoIndex, LIBERO_REVISION } from '../src/renderer/src/stations/episode/fixtures/libero.ts';

/**
 * The slice on its own, with no shell around it: the selection object is the
 * thing every station reads, so it is tested where it lives.
 */
function makeStore(): {
  state: () => EpisodeSlice;
  beginLoad: (label: string) => void;
  progressLoad: (read: number, total: number | null) => void;
  load: (index: ReturnType<typeof liberoIndex>, revision?: string | null) => void;
  fail: (reason: string) => void;
  close: () => void;
  setOrder: (order: 'index' | 'length') => void;
  select: (position: number) => void;
  step: (delta: number) => void;
  clear: () => void;
} {
  let state = createEpisodeSlice(
    (partial) => {
      state = {
        ...state,
        ...(typeof partial === 'function' ? partial(state) : partial),
      };
    },
    () => state,
  );
  return {
    state: () => state,
    beginLoad: (label) => state.beginLoad(label),
    progressLoad: (read, total) => state.progressLoad(read, total),
    load: (index, revision) => state.loadDataset(index, revision),
    fail: (reason) => state.failDataset(reason),
    close: () => state.closeDataset(),
    setOrder: (order) => state.setOrder(order),
    select: (position) => state.select(position),
    step: (delta) => state.step(delta),
    clear: () => state.clearSelection(),
  };
}

const source = liberoIndex();
let store: ReturnType<typeof makeStore>;

beforeEach(() => {
  store = makeStore();
});

describe('what the table starts as', () => {
  it('holds no dataset, no order but index, and no selection', () => {
    expect(store.state().dataset).toEqual({ status: 'idle' });
    expect(store.state().order).toBe('index');
    expect(store.state().selection).toBeNull();
    expect(rowsOf(store.state().dataset)).toHaveLength(0);
    expect(indexOf(store.state().dataset)).toBeNull();
    expect(selectedRow(store.state().dataset, null)).toBeNull();
  });
});

describe('reading a dataset', () => {
  it('lands 1,693 rows and selects the first one, because there is no evidence yet to select another', () => {
    store.load(source, LIBERO_REVISION);
    const state = store.state();
    expect(state.dataset.status).toBe('ready');
    expect(rowsOf(state.dataset)).toHaveLength(1693);
    expect(state.selection).toEqual({ kind: 'episode', episodeIndex: 0, position: 0 });
    expect(indexOf(state.dataset)?.info.totalFrames).toBe(273465);
    expect(state.dataset.status === 'ready' ? state.dataset.revision : null).toBe(LIBERO_REVISION);
  });

  it('names what it is reading while it reads, and counts what it has read', () => {
    store.beginLoad('HuggingFaceVLA/libero');
    expect(store.state().dataset).toEqual({
      status: 'loading',
      label: 'HuggingFaceVLA/libero',
      read: 0,
      total: null,
    });
    store.progressLoad(400, 1693);
    expect(store.state().dataset).toEqual({
      status: 'loading',
      label: 'HuggingFaceVLA/libero',
      read: 400,
      total: 1693,
    });
  });

  it('keeps the source name on a failure and drops any selection', () => {
    store.beginLoad('~/outputs/train/act');
    store.fail('meta/info.json is missing');
    expect(store.state().dataset).toEqual({
      status: 'error',
      label: '~/outputs/train/act',
      reason: 'meta/info.json is missing',
    });
    expect(store.state().selection).toBeNull();
  });

  it('ignores progress that arrives after a failure rather than resurrecting a loading state', () => {
    store.beginLoad('x');
    store.fail('unreadable');
    store.progressLoad(10, 20);
    expect(store.state().dataset.status).toBe('error');
  });

  it('goes back to nothing when the dataset is closed', () => {
    store.load(source);
    store.close();
    expect(store.state().dataset).toEqual({ status: 'idle' });
    expect(store.state().selection).toBeNull();
  });
});

describe('the selection object', () => {
  it('moves with J and K, one position at a time', () => {
    store.load(source);
    store.step(1);
    expect(store.state().selection?.position).toBe(1);
    store.step(1);
    store.step(-1);
    expect(store.state().selection).toEqual({ kind: 'episode', episodeIndex: 1, position: 1 });
  });

  it('stops at the last row rather than wrapping to the first', () => {
    store.load(source);
    store.select(1692);
    store.step(1);
    expect(store.state().selection?.position).toBe(1692);
    store.select(0);
    store.step(-1);
    expect(store.state().selection?.position).toBe(0);
  });

  it('is the same object the inspector reads, joined back to the row', () => {
    store.load(source);
    store.select(41);
    const row = selectedRow(store.state().dataset, store.state().selection);
    expect(row?.index).toBe(41);
    expect(row?.length).toBe(store.state().dataset.status === 'ready' ? store.state().dataset.rows[41]?.length : -1);
  });

  it('survives a change of order by position, not by identity', () => {
    store.load(source);
    store.select(0);
    const before = store.state().selection as EpisodeSelection;
    store.setOrder('length');
    const after = store.state().selection;
    expect(after?.episodeIndex).toBe(before.episodeIndex);
    expect(after?.position).not.toBe(before.position);
    const rows = rowsOf(store.state().dataset);
    expect(rows[after?.position ?? -1]?.index).toBe(before.episodeIndex);
  });

  it('steps in the order on screen, which is not the dataset order once sorted by length', () => {
    store.load(source);
    store.setOrder('length');
    store.select(0);
    const longest = store.state().selection;
    store.step(1);
    const second = store.state().selection;
    expect(longest?.episodeIndex).not.toBe(0);
    expect(second?.episodeIndex).not.toBe(1);
    const rows = rowsOf(store.state().dataset);
    expect(rows[0]?.length).toBe(505);
    expect((rows[0]?.length ?? 0) >= (rows[1]?.length ?? 0)).toBe(true);
  });

  it('clears without forgetting the dataset', () => {
    store.load(source);
    store.clear();
    expect(store.state().selection).toBeNull();
    expect(rowsOf(store.state().dataset)).toHaveLength(1693);
  });

  it('selects the first row on the next keypress when nothing is selected', () => {
    store.load(source);
    store.clear();
    store.step(1);
    expect(store.state().selection?.position).toBe(0);
  });

  it('refuses a position that is not in the list', () => {
    store.load(source);
    store.select(99999);
    expect(store.state().selection).toBeNull();
  });
});
