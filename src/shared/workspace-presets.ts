/**
 * Workspace presets: the pages, pinned numbers and appearance one kind of work wants.
 *
 * A preset is data, not a mode. Nothing here reads a file or a window; applying one is the renderer
 * writing four values into the same stores a person changes by hand, so leaving a preset is leaving
 * a few settings rather than escaping a separate product. The version is on the state because a
 * preset saved by a newer build must be refused rather than half-read: an unknown station would
 * otherwise become a page that does not exist.
 *
 * The station ids are repeated here rather than imported from the renderer's shell: this module is
 * shared with the main process and must not depend on a React tree. `tests/workspace-presets.test.ts`
 * holds the list against `STATION_IDS`, so the repetition cannot drift silently.
 */

export const WORKSPACE_STATIONS = [
  'project',
  'code',
  'record',
  'train',
  'data',
  'visualise',
  'replay',
  'evaluate',
  'loop',
] as const;

export type WorkspaceStation = (typeof WORKSPACE_STATIONS)[number];

/** The numbers a workspace may pin above its pages. A preset cannot pin one the product does not measure. */
export const WORKSPACE_KPIS = ['episodes', 'success-rate', 'loss', 'audit-flags', 'gpu-minutes', 'latency'] as const;

export type WorkspaceKpi = (typeof WORKSPACE_KPIS)[number];

export type WorkspaceDensity = 'comfortable' | 'compact';
export type WorkspaceAccent = 'neutral' | 'blue' | 'green' | 'amber';

export type WorkspacePresetId = 'data-lab' | 'eval-studio' | 'training-cockpit' | 'minimal-focus';

export interface WorkspacePreset {
  readonly id: WorkspacePresetId;
  readonly title: string;
  /** The pages the rail puts first, in the order the work moves through them. */
  readonly stations: readonly WorkspaceStation[];
  /** The numbers kept in view; empty is a workspace that deliberately pins none. */
  readonly kpis: readonly WorkspaceKpi[];
  readonly density: WorkspaceDensity;
  readonly accent: WorkspaceAccent;
  /** One sentence a person reads before choosing it. */
  readonly sentence: string;
}

export const WORKSPACE_PRESETS: readonly WorkspacePreset[] = [
  {
    id: 'data-lab',
    title: 'Data Lab',
    stations: ['data', 'visualise', 'replay'],
    kpis: ['episodes', 'audit-flags', 'latency'],
    density: 'comfortable',
    accent: 'neutral',
    sentence: 'Read a corpus, find the episodes that disagree, and open the flagged frame.',
  },
  {
    id: 'eval-studio',
    title: 'Eval Studio',
    stations: ['evaluate', 'replay', 'train'],
    kpis: ['success-rate', 'loss', 'latency'],
    density: 'compact',
    accent: 'blue',
    sentence: 'Score a policy on held-out scenes, compare it with a baseline, and keep the interval in view.',
  },
  {
    id: 'training-cockpit',
    title: 'Training Cockpit',
    stations: ['train', 'evaluate', 'data'],
    kpis: ['loss', 'gpu-minutes', 'success-rate'],
    density: 'comfortable',
    accent: 'amber',
    sentence: 'Watch a fit spend its budget, then test the checkpoint on the scenes it never saw.',
  },
  {
    id: 'minimal-focus',
    title: 'Minimal Focus',
    stations: ['loop'],
    kpis: [],
    density: 'compact',
    accent: 'neutral',
    sentence: 'One composer, no pinned numbers, and the fastest row height the window offers.',
  },
];

/** The preset with this id, or null. Accepts an untrusted string because persisted state is untrusted. */
export function presetById(id: string): WorkspacePreset | null {
  return WORKSPACE_PRESETS.find((preset) => preset.id === id) ?? null;
}

/** The persisted state a preset becomes. Version 1 is the only shape this build writes. */
export interface WorkspacePresetState {
  readonly version: 1;
  readonly presetId: WorkspacePresetId;
  readonly stations: readonly WorkspaceStation[];
  readonly kpis: readonly WorkspaceKpi[];
  readonly density: WorkspaceDensity;
  readonly accent: WorkspaceAccent;
}

/**
 * The state a preset asks for, pure and total.
 *
 * The `state` argument is the state being replaced; it is accepted so a caller cannot apply a preset
 * without naming what it replaces, and so a later version can migrate rather than guess. Today the
 * only thing carried across is the version, which must be 1.
 */
export function applyPreset(state: WorkspacePresetState | null, preset: WorkspacePreset): WorkspacePresetState {
  return {
    version: state?.version ?? 1,
    presetId: preset.id,
    stations: [...preset.stations],
    kpis: [...preset.kpis],
    density: preset.density,
    accent: preset.accent,
  };
}

export type WorkspacePresetValidation =
  | { readonly ok: true; readonly state: WorkspacePresetState }
  | { readonly ok: false; readonly refusal: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function uniqueOf<T extends string>(value: unknown, allowed: readonly T[]): readonly T[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const seen = new Set<T>();
  for (const entry of value) {
    if (typeof entry !== 'string' || !(allowed as readonly string[]).includes(entry) || seen.has(entry as T)) return null;
    seen.add(entry as T);
  }
  return [...seen];
}

/**
 * Read persisted preset state, refusing anything this build cannot apply.
 *
 * A version from a newer build, an unknown station, a duplicate page, a density that is not one of
 * the two the stylesheet emits, an accent outside the four packs: each is named, and the caller keeps
 * its previous workspace rather than painting half of a preset it does not understand.
 */
export function validateWorkspacePresetState(value: unknown): WorkspacePresetValidation {
  if (!isRecord(value)) return { ok: false, refusal: 'the saved workspace is not an object' };
  if (value['version'] !== 1) {
    return { ok: false, refusal: `the saved workspace has version ${String(value['version'])}, and this build reads version 1` };
  }
  const presetId = value['presetId'];
  if (typeof presetId !== 'string' || presetById(presetId) === null) {
    return { ok: false, refusal: `the saved workspace names no preset this build has (\`${String(presetId)}\`)` };
  }
  const stations = uniqueOf(value['stations'], WORKSPACE_STATIONS);
  if (stations === null) {
    return { ok: false, refusal: 'the saved workspace names no pages, or a page this build does not have, or the same page twice' };
  }
  const rawKpis = value['kpis'] ?? [];
  if (!Array.isArray(rawKpis)) return { ok: false, refusal: 'the saved workspace pins something that is not a list of numbers' };
  const kpis = rawKpis.length === 0 ? [] : uniqueOf(rawKpis, WORKSPACE_KPIS);
  if (kpis === null) {
    return { ok: false, refusal: 'the saved workspace pins a number this build does not measure, or pins one twice' };
  }
  if (value['density'] !== 'comfortable' && value['density'] !== 'compact') {
    return { ok: false, refusal: `the saved workspace has no density this build paints (\`${String(value['density'])}\`)` };
  }
  if (!['neutral', 'blue', 'green', 'amber'].includes(String(value['accent']))) {
    return { ok: false, refusal: `the saved workspace has no accent pack this build paints (\`${String(value['accent'])}\`)` };
  }
  return {
    ok: true,
    state: {
      version: 1,
      presetId: presetId as WorkspacePresetId,
      stations,
      kpis: kpis ?? [],
      density: value['density'],
      accent: value['accent'] as WorkspaceAccent,
    },
  };
}
