import type { DatasetIndex } from '../../../shared/lerobot';
import type { OutcomesRead } from '../../../main/fossil/outcomes';
import {
  orderEpisodes,
  positionOf,
  rowsFrom,
  type EpisodeOrder,
  type EpisodeRow,
} from '@renderer/stations/episode/source';
import { stepped } from '@renderer/stations/episode/virtual';
import { refusalSentence } from '../../../shared/refusal';

/**
 * What the episode table reads, and what every other surface reads about it.
 *
 * One selection object, held here and nowhere else. The table moves it with `J`
 * and `K`, the inspector answers about it, and a station that opens an episode
 * later reads the same object rather than keeping a second copy of "the current
 * episode" (spec 6.1, on Figma's canvas owning the selection).
 */

export type DatasetState =
  | { readonly status: 'idle' }
  | {
      readonly status: 'loading';
      /** What is being read, named the way the engineer names it. */
      readonly label: string;
      /** Rows read so far, and the total when the reader knows it up front. */
      readonly read: number;
      readonly total: number | null;
    }
  | {
      readonly status: 'ready';
      /** The reader's index, untouched. */
      readonly index: DatasetIndex;
      /** The revision the index was read from, when the reader can name one. */
      readonly revision: string | null;
      /** The episodes projected into columns, in the dataset's own order. */
      readonly episodes: readonly EpisodeRow[];
      /** The same rows in the order on screen. */
      readonly rows: readonly EpisodeRow[];
    }
  | { readonly status: 'error'; readonly label: string; readonly reason: string };

/**
 * An episode selection is an identity and a place in the current order. The
 * identity survives a re sort; the position is what `J` and `K` move.
 */
export interface EpisodeSelection {
  readonly kind: 'episode';
  readonly episodeIndex: number;
  readonly position: number;
}

/**
 * What the evaluations in the open folder said about each episode, or why nothing said anything.
 *
 * Held beside the dataset rather than inside it, because it belongs to the folder the record was
 * read from and outlives a dataset being reopened from the same place.
 */
export type OutcomesState =
  | { readonly status: 'idle' }
  | { readonly status: 'ready'; readonly root: string; readonly read: OutcomesRead }
  | { readonly status: 'error'; readonly root: string; readonly reason: string };

export interface EpisodeSlice {
  readonly dataset: DatasetState;
  readonly order: EpisodeOrder;
  readonly outcomes: OutcomesState;
  readonly selection: EpisodeSelection | null;
  beginLoad(label: string): void;
  progressLoad(read: number, total: number | null): void;
  loadDataset(index: DatasetIndex, revision?: string | null): void;
  openDataset(root: string): Promise<void>;
  failDataset(reason: string): void;
  closeDataset(): void;
  setOrder(order: EpisodeOrder, failed?: ReadonlySet<number>): void;
  /** Reads every evaluation's per-episode outcome for the folder, which is what evidence ordering is. */
  loadOutcomes(root: string): Promise<void>;
  select(position: number): void;
  step(delta: number): void;
  clearSelection(): void;
}

/** The rows on screen, or an empty list before there is a dataset. */
export function rowsOf(dataset: DatasetState): readonly EpisodeRow[] {
  return dataset.status === 'ready' ? dataset.rows : [];
}

export function indexOf(dataset: DatasetState): DatasetIndex | null {
  return dataset.status === 'ready' ? dataset.index : null;
}

/** The selected row, joined back to the data rather than copied into the selection. */
export function selectedRow(
  dataset: DatasetState,
  selection: EpisodeSelection | null,
): EpisodeRow | null {
  if (selection === null) {
    return null;
  }
  return rowsOf(dataset).find((row) => row.index === selection.episodeIndex) ?? null;
}

function selectionAt(rows: readonly EpisodeRow[], position: number): EpisodeSelection | null {
  const row = rows[position];
  return row ? { kind: 'episode', episodeIndex: row.index, position } : null;
}

/**
 * The slice takes its own state rather than the whole store, which is what keeps
 * the store's file from depending on the table's and the other way round.
 */
interface EpisodeSet {
  (partial: Partial<EpisodeSlice>): void;
  (update: (state: EpisodeSlice) => Partial<EpisodeSlice>): void;
}

interface EpisodeGet {
  (): EpisodeSlice;
}

export function createEpisodeSlice(set: EpisodeSet, get: EpisodeGet): EpisodeSlice {
  return {
    dataset: { status: 'idle' },
    order: 'index',
    outcomes: { status: 'idle' },
    selection: null,

    beginLoad: (label) => set({ dataset: { status: 'loading', label, read: 0, total: null } }),

    progressLoad: (read, total) =>
      set((state) =>
        state.dataset.status === 'loading'
          ? { dataset: { status: 'loading', label: state.dataset.label, read, total } }
          : {},
      ),

    loadDataset: (index, revision = null) =>
      set((state) => {
        const episodes = rowsFrom(index, revision);
        const rows = orderEpisodes(episodes, state.order);
        return {
          dataset: { status: 'ready', index, revision, episodes, rows },
          selection: selectionAt(rows, 0),
        };
      }),

    /**
     * The one path into the data layer: a folder over the bridge, an index back.
     * The renderer never opens a file.
     */
    openDataset: async (root) => {
      const label = root;
      set({ dataset: { status: 'loading', label, read: 0, total: null } });
      const bridge = typeof window === 'undefined' ? undefined : window.kepler;
      if (!bridge) {
        get().failDataset('the reader is not attached to this window');
        return;
      }
      try {
        const index = await bridge.openDataset(root);
        get().loadDataset(index);
      } catch (error) {
        get().failDataset(refusalSentence(error));
      }
    },

    failDataset: (reason) =>
      set((state) => ({
        dataset: {
          status: 'error',
          label: state.dataset.status === 'loading' ? state.dataset.label : 'dataset',
          reason,
        },
        selection: null,
      })),

    closeDataset: () => set({ dataset: { status: 'idle' }, selection: null }),

    /**
     * The order changes and the selection does not: it is the same episode in a
     * new place, so its position is recomputed rather than its identity replaced.
     */
    setOrder: (order, failed = new Set<number>()) =>
      set((state) => {
        if (state.dataset.status !== 'ready' || state.order === order) {
          return { order };
        }
        const rows = orderEpisodes(state.dataset.episodes, order, failed);
        const changed = {
          order,
          dataset: {
            status: 'ready' as const,
            index: state.dataset.index,
            revision: state.dataset.revision,
            episodes: state.dataset.episodes,
            rows,
          },
        };
        if (state.selection === null) {
          return changed;
        }
        const position = positionOf(rows, state.selection.episodeIndex);
        return { ...changed, selection: position < 0 ? null : selectionAt(rows, position) };
      }),

    loadOutcomes: async (root) => {
      const bridge = typeof window === 'undefined' ? undefined : window.kepler;
      if (bridge === undefined || typeof bridge.outcomes !== 'function') {
        set({ outcomes: { status: 'error', root, reason: 'this build exposes no channel to read outcomes' } });
        return;
      }
      try {
        const read = await bridge.outcomes(root);
        set({ outcomes: { status: 'ready', root, read } });
      } catch (error) {
        set({ outcomes: { status: 'error', root, reason: refusalSentence(error) } });
      }
    },

    select: (position) => {
      set({ selection: selectionAt(rowsOf(get().dataset), position) });
    },

    step: (delta) => {
      const { dataset, selection } = get();
      const rows = rowsOf(dataset);
      const position = stepped(selection?.position ?? null, delta, rows.length);
      set({ selection: position === null ? null : selectionAt(rows, position) });
    },

    clearSelection: () => set({ selection: null }),
  };
}
