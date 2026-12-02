/**
 * The layout: four presets over the same views, their sizes and their tab order, per project.
 *
 * A preset is a rearrangement, never a navigation. The object a person is looking at lives in
 * `focus` and every preset carries it through unchanged — a layout that also changed what you were
 * looking at would be a mode, and the whole point of one selection carried everywhere is that
 * rearranging the window is free.
 *
 * Everything here is a pure function over a plain object and a `Storage`, so the rules can be
 * tested without a browser and the component only has to decide when to call them.
 */
import type { StationId } from './shell.ts';

export type PresetId = 'code' | 'inspect' | 'design' | 'experiments';

export const PRESET_IDS: readonly PresetId[] = ['code', 'inspect', 'design', 'experiments'];

export const PRESET_LABELS: Readonly<Record<PresetId, string>> = {
  code: 'Code',
  inspect: 'Inspect',
  design: 'Design',
  experiments: 'Experiments',
};

/** The shared views a preset arranges. A view is not a station: the same view appears in several. */
export type ViewId = 'navigator' | 'main' | 'inspector' | 'agent' | 'timeline' | 'verdicts';

export interface ViewPlace {
  /** Which column of the canvas the view sits in, left to right. */
  readonly column: number;
  /** Its share of that column, as a flex weight. */
  readonly weight: number;
}

export interface LayoutState {
  readonly preset: PresetId;
  readonly views: Readonly<Record<ViewId, ViewPlace>>;
  /** The right dock's tab order. The first tab is the one that opens. */
  readonly tabs: readonly string[];
  /** The object the window is looking at. No preset changes this. */
  readonly focus: string | null;
  /** The station the canvas is showing, so a preset can be restored with the window. */
  readonly station: StationId;
  /** The inspector column's width in pixels, inside a range a person can drag. */
  readonly inspectorWidth: number;
}

/**
 * A view a preset does not place is hidden, at zero weight, rather than left where it happened to
 * be. Two presets that differed only in which of them spread the *same* views across the same
 * columns would be two names for one arrangement, which is how a preset menu stops meaning anything.
 */
const HIDDEN_VIEWS: Readonly<Record<ViewId, ViewPlace>> = {
  navigator: { column: 0, weight: 0 },
  main: { column: 0, weight: 0 },
  inspector: { column: 1, weight: 0 },
  agent: { column: 1, weight: 0 },
  timeline: { column: 0, weight: 0 },
  verdicts: { column: 1, weight: 0 },
};

/** The views the default arrangement shows, at the weights the canvas gives them. */
const BASE_VIEWS: Readonly<Record<ViewId, ViewPlace>> = {
  ...HIDDEN_VIEWS,
  navigator: { column: 0, weight: 1 },
  main: { column: 0, weight: 3 },
  inspector: { column: 1, weight: 2 },
};

/** What each preset does, as a set of view places rather than a sentence about them. */
export const PRESETS: Readonly<Record<PresetId, { readonly views: Partial<Record<ViewId, ViewPlace>>; readonly tabs: readonly string[]; readonly station: StationId }>> = {
  // Code: the file tree beside the editor, with the inspector reading the selection.
  code: {
    views: { navigator: { column: 0, weight: 1 }, main: { column: 0, weight: 3 }, inspector: { column: 1, weight: 2 } },
    tabs: ['Inspector', 'Agent'],
    station: 'code',
  },
  // Inspect: the viewport and the timeline share the canvas; the inspector has the detail.
  inspect: {
    views: { main: { column: 0, weight: 3 }, timeline: { column: 0, weight: 1 }, inspector: { column: 1, weight: 2 } },
    tabs: ['Inspector', 'Agent'],
    station: 'visualise',
  },
  // Design: the editor and the proposed diff side by side, with the agent's reasoning beside them.
  design: {
    views: { navigator: { column: 0, weight: 1 }, main: { column: 0, weight: 3 }, agent: { column: 1, weight: 2 } },
    tabs: ['Agent', 'Inspector'],
    station: 'code',
  },
  // Experiments: the runs list beside the paired result, and the dock's jobs under both.
  experiments: {
    views: { navigator: { column: 0, weight: 1 }, verdicts: { column: 1, weight: 2 }, inspector: { column: 1, weight: 2 }, timeline: { column: 0, weight: 1 } },
    tabs: ['Inspector', 'Agent'],
    station: 'evaluate',
  },
};

export const DEFAULT_LAYOUT: LayoutState = {
  preset: 'code',
  views: BASE_VIEWS,
  tabs: ['Inspector', 'Agent'],
  focus: null,
  station: 'code',
  inspectorWidth: 320,
};

/** The width a person may drag the inspector to. Below it a value truncates; above it the editor does. */
export const INSPECTOR_RANGE = { min: 260, max: 520 } as const;

export function clampInspectorWidth(width: number): number {
  return Math.min(INSPECTOR_RANGE.max, Math.max(INSPECTOR_RANGE.min, Math.round(width)));
}

/** The state a preset produces, with the object in view carried through untouched. */
export function applyPreset(current: LayoutState, preset: PresetId): LayoutState {
  const definition = PRESETS[preset];
  return {
    preset,
    views: { ...HIDDEN_VIEWS, ...definition.views },
    tabs: [...definition.tabs],
    focus: current.focus,
    station: definition.station,
    inspectorWidth: current.inspectorWidth,
  };
}

/** Reset returns the default arrangement and still does not change what a person is looking at. */
export function resetLayout(current: LayoutState): LayoutState {
  return { ...DEFAULT_LAYOUT, focus: current.focus };
}

/** The stored layout's key, per project: two folders have two arrangements. */
export function layoutKey(project: string): string {
  return `kepler:layout:${project}`;
}

/** A stored layout, if one is there and still parseable. A corrupt entry is not a crash. */
export function loadLayout(storage: Pick<Storage, 'getItem'>, project: string): LayoutState | null {
  let raw: string | null;
  try {
    raw = storage.getItem(layoutKey(project));
  } catch {
    return null;
  }
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<LayoutState>;
    if (parsed === null || typeof parsed !== 'object') return null;
    if (parsed.preset !== undefined && !PRESET_IDS.includes(parsed.preset)) return null;
    const preset = parsed.preset ?? DEFAULT_LAYOUT.preset;
    const base = applyPreset({ ...DEFAULT_LAYOUT, focus: parsed.focus ?? null }, preset);
    return {
      preset,
      views: { ...base.views, ...(typeof parsed.views === 'object' && parsed.views !== null ? parsed.views : {}) },
      tabs: Array.isArray(parsed.tabs) && parsed.tabs.every((tab) => typeof tab === 'string') ? parsed.tabs : base.tabs,
      focus: typeof parsed.focus === 'string' ? parsed.focus : null,
      station: parsed.station ?? base.station,
      inspectorWidth: typeof parsed.inspectorWidth === 'number' ? clampInspectorWidth(parsed.inspectorWidth) : base.inspectorWidth,
    };
  } catch {
    return null;
  }
}

/** Writes the layout back. A storage that refuses is not an error a person needs to see. */
export function saveLayout(storage: Pick<Storage, 'setItem'>, project: string, state: LayoutState): void {
  try {
    storage.setItem(layoutKey(project), JSON.stringify(state));
  } catch {
    // A full or disabled store means the layout does not survive the window. That is a smaller
    // failure than a dialog, and the surface keeps working with what it has.
  }
}

/** A view's width share, for a caller laying the canvas out without a stylesheet. */
export function viewWidth(layout: LayoutState, view: ViewId, total: number): number {
  const place = layout.views[view];
  const columnTotal = Object.values(layout.views).filter((candidate) => candidate.column === place.column).reduce((sum, candidate) => sum + candidate.weight, 0);
  return columnTotal === 0 ? 0 : Math.round((total * place.weight) / columnTotal);
}
