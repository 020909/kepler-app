/**
 * The three panel channels, shared so the bridge, the main-process handlers and the panels that call
 * them cannot disagree about a name or a shape.
 *
 * Each of these three had a module that computes what a person reads and no channel to ask it
 * through. The types here are the asking; the answers are the modules' own types, so a panel draws
 * exactly what `attributionPanel`, `physicalDiff` and `compareSolvers` decided and composes nothing.
 */
import type { AttributionPanel } from '../main/attribution/panel.ts';
import type { CrossSimReport } from './simulator-cross-sim.ts';

export const PANELS_ATTRIBUTION = 'kepler:panels:attribution';
export const PANELS_PHYSICAL = 'kepler:panels:physical';
export const PANELS_CROSS_SIM = 'kepler:panels:cross-sim';

/** What the attribution panel is asked about: two step logs, and the ablations when a run ranked any. */
export interface AttributionRequest {
  /** The folder the paths are relative to, when the window has one open. */
  readonly root?: string | null;
  /** The failed run's step log, relative to `root` or absolute. */
  readonly failed?: string | null;
  /** The passing baseline's step log. */
  readonly baseline?: string | null;
  /** A JSON file of ablation rows: `{ "factor": string, "trials": number, "flips": number }`. */
  readonly ablations?: string | null;
}

export type AttributionAnswer =
  | { readonly ok: true; readonly panel: AttributionPanel }
  /** A log that is there and would not read: the reader's own sentence, not an empty panel. */
  | { readonly ok: false; readonly sentence: string };

/** What the physical diff is asked about: one model file, before and after. */
export interface PhysicalRequest {
  readonly root?: string | null;
  /** The name a person recognises the change by; the proposal's own path when there is one. */
  readonly file: string;
  /** The model as it reads now. */
  readonly before: string;
  /** The model as the change would leave it. */
  readonly after: string;
}

export type CrossSimAnswer =
  | { readonly ok: true; readonly report: CrossSimReport }
  | { readonly ok: false; readonly sentence: string };
