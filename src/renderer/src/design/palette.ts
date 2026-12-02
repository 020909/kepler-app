/**
 * The command palette's index and its search, as data so the six kinds are countable.
 *
 * The palette is not a second navigation: every row it can return is a thing the product already
 * holds — a file in the open folder, a run in the record, a built-in embodiment, a dataset, a
 * timeline signal, an action from the registry — and choosing one is the same move a person would
 * make by hand in a station. That is why the kinds are a closed list with a station behind each:
 * a palette result that does not name where it lands is a search box that answers with words.
 *
 * Ranking is deliberately dull. An exact id wins, a label that starts with the query beats one that
 * contains it, a detail line is the last resort, and ties order by the kind's own order so two
 * searches with the same words never disagree about their first row.
 */
import type { StationId } from './shell.ts';

export type PaletteKind = 'file' | 'run' | 'embodiment' | 'dataset' | 'signal' | 'action';

/** The six kinds, in the order a person is likely to want them. */
export const PALETTE_KINDS: readonly PaletteKind[] = ['file', 'run', 'dataset', 'embodiment', 'signal', 'action'];

export const PALETTE_KIND_LABELS: Readonly<Record<PaletteKind, string>> = {
  file: 'Files',
  run: 'Runs',
  dataset: 'Datasets',
  embodiment: 'Embodiments',
  signal: 'Signals',
  action: 'Actions',
};

/** Where a kind lands when it is chosen: the station that shows it. */
export const PALETTE_KIND_STATIONS: Readonly<Record<PaletteKind, StationId>> = {
  file: 'code',
  run: 'replay',
  dataset: 'visualise',
  embodiment: 'project',
  signal: 'visualise',
  action: 'loop',
};

export interface PaletteItem {
  readonly id: string;
  readonly kind: PaletteKind;
  readonly label: string;
  readonly detail?: string | undefined;
}

/** What a person can search over, as the shell reads it from the store and the folder. */
export interface PaletteSources {
  readonly files: readonly string[];
  readonly runs: readonly { readonly id: string; readonly detail?: string | undefined }[];
  readonly datasets: readonly { readonly id: string; readonly detail?: string | undefined }[];
  readonly embodiments: readonly { readonly id: string; readonly detail?: string | undefined }[];
  readonly signals: readonly { readonly id: string; readonly detail?: string | undefined }[];
  readonly actions: readonly { readonly id: string; readonly label: string; readonly detail?: string | undefined }[];
}

const NOTHING = {
  files: [],
  runs: [],
  datasets: [],
  embodiments: [],
  signals: [],
  actions: [],
} as const satisfies PaletteSources;

/** The index: one flat list, every item knowing its kind, in a stable order. */
export function paletteIndex(sources: PaletteSources = NOTHING): readonly PaletteItem[] {
  const items: PaletteItem[] = [];
  for (const file of sources.files) {
    // The label is what a person reads; the detail keeps the path's tail so two `config.yaml`s in
    // two folders are not the same row.
    const parts = file.split('/');
    items.push({ id: file, kind: 'file', label: parts.at(-1) ?? file, detail: parts.length > 1 ? parts.slice(0, -1).join('/') : undefined });
  }
  for (const run of sources.runs) items.push({ id: run.id, kind: 'run', label: run.id, detail: run.detail });
  for (const dataset of sources.datasets) items.push({ id: dataset.id, kind: 'dataset', label: dataset.id, detail: dataset.detail });
  for (const embodiment of sources.embodiments) items.push({ id: embodiment.id, kind: 'embodiment', label: embodiment.id, detail: embodiment.detail });
  for (const signal of sources.signals) items.push({ id: signal.id, kind: 'signal', label: signal.id, detail: signal.detail });
  for (const action of sources.actions) items.push({ id: action.id, kind: 'action', label: action.label, detail: action.detail });
  return items;
}

function score(item: PaletteItem, needle: string): number {
  const label = item.label.toLowerCase();
  const id = item.id.toLowerCase();
  if (id === needle || label === needle) return 0;
  if (label.startsWith(needle) || id.startsWith(needle)) return 1;
  if (label.includes(needle)) return 2;
  if (id.includes(needle)) return 3;
  if ((item.detail ?? '').toLowerCase().includes(needle)) return 4;
  return -1;
}

/** The rows a query returns, best first, never more than `limit`. */
export function searchPalette(items: readonly PaletteItem[], query: string, limit = 8): readonly PaletteItem[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') {
    // An empty field shows the kinds in order rather than a hundred files: the palette opens as a
    // menu of what the product holds, and starts searching when a person types.
    return [...items]
      .sort((left, right) => PALETTE_KINDS.indexOf(left.kind) - PALETTE_KINDS.indexOf(right.kind) || left.label.localeCompare(right.label))
      .slice(0, limit);
  }
  return items
    .map((item) => ({ item, rank: score(item, needle) }))
    .filter((entry) => entry.rank >= 0)
    .sort(
      (left, right) =>
        left.rank - right.rank ||
        PALETTE_KINDS.indexOf(left.item.kind) - PALETTE_KINDS.indexOf(right.item.kind) ||
        left.item.label.localeCompare(right.item.label),
    )
    .slice(0, limit)
    .map((entry) => entry.item);
}

/** The kinds a set of results actually covers, for the footer that says what was searched. */
export function kindsOf(items: readonly PaletteItem[]): readonly PaletteKind[] {
  return PALETTE_KINDS.filter((kind) => items.some((item) => item.kind === kind));
}
