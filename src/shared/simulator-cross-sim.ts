/**
 * The vocabulary of the cross-simulator comparison, shared so the report, the panel and the tests
 * cannot disagree about what a divergence is.
 *
 * The comparison K8 ships is a **solver-variant** one: one MuJoCo model under two physics
 * configurations. It is not two engines, and nothing in this module, the report or the panel is
 * allowed to say it is. `kind` is the literal `solver-variant` so a screen that forgets the caveat
 * still prints it.
 */

/** One physics configuration of one model: the two sides of the comparison. */
export interface SolverConfig {
  readonly name: string;
  readonly solver: 'newton' | 'cg';
  readonly integrator: 'euler' | 'rk4';
  readonly iterations: number;
  readonly timestep: number;
  /** (timeconst, dampratio) applied to every geom: a stiffer or softer contact, not a model edit. */
  readonly contactSolref?: readonly [number, number];
}

/** One point of one link's separation, at the time the worker reported it. */
export interface DivergenceSample {
  readonly t: number;
  readonly position: number;
  readonly angle: number;
  readonly leftContacts: number;
  readonly rightContacts: number;
}

/** Where one link's two trajectories part company, if they do. */
export interface LinkDivergence {
  readonly link: string;
  /** Largest separation between the two runs, in metres. */
  readonly maxPositionError: number;
  /** Largest rotation between the two runs, in radians. */
  readonly maxAngleError: number;
  /** The first sample past either tolerance, or null when the link never crosses one. */
  readonly firstDivergenceT: number | null;
  readonly firstDivergenceFrame: number | null;
  /** Contacts in each run at the frame the link first diverged. */
  readonly contactCountAtFirst: number | null;
  readonly contactCountAtFirstRight: number | null;
  /** The full separation series, subsampled to at most 600 points; the plot reads this. */
  readonly series: readonly DivergenceSample[];
  /** How many samples were dropped between two entries of `series`; 1 means none were. */
  readonly seriesStride: number;
}

/** One engine-level difference: what the two configurations did to the whole model. */
export interface EngineSide {
  readonly name: string;
  readonly contacts: number;
  readonly iterations: number;
  readonly timestep: number;
  readonly startEnergy: number;
  readonly endEnergy: number;
  /** End minus start, in joules: how much the integrator added or removed over the run. */
  readonly energyDrift: number;
}

export interface CrossSimEngineReport {
  readonly left: EngineSide;
  readonly right: EngineSide;
}

/** The parent of each link, so a heatmap can walk from the root to the selected link. */
export interface LinkParent {
  readonly link: string;
  readonly parent: string;
}

export interface CrossSimBudget {
  readonly perEngineMs: number;
  readonly totalMs: number;
  readonly elapsedMs: number;
}

export interface CrossSimReport {
  /** Never anything but `solver-variant`: this report is not a second engine. */
  readonly kind: 'solver-variant';
  readonly model: string;
  readonly format: 'mjcf' | 'urdf';
  readonly left: SolverConfig;
  readonly right: SolverConfig;
  readonly seconds: number;
  readonly frames: number;
  readonly tolerance: number;
  readonly angleTolerance: number;
  /** The largest per-link position error of the run, kept for the one-number summary. */
  readonly maxDivergence: number;
  readonly firstDivergenceT: number | null;
  readonly links: readonly LinkDivergence[];
  readonly worst: LinkDivergence | null;
  readonly tree: readonly LinkParent[];
  readonly engine: CrossSimEngineReport;
  readonly budget: CrossSimBudget;
  readonly leftHash: string;
  readonly rightHash: string;
  readonly sentence: string;
}

/** The link that moved furthest, or null when every link stayed inside the envelope. */
export function worstLink(report: CrossSimReport): LinkDivergence | null {
  return report.worst;
}

/**
 * The chain from the root to the selected link, with each link's share of the worst error.
 *
 * This is what the heatmap draws: one node per link on the path, so selecting a different link
 * changes the number of nodes rather than only recolouring the same ones. A link missing from the
 * report contributes no node, which is why the caller reads the length rather than assuming it.
 */
export function heatmapChain(report: CrossSimReport, selected: string | null): readonly { readonly link: string; readonly error: number; readonly share: number }[] {
  if (selected === null) return [];
  const parentOf = new Map(report.tree.map((entry) => [entry.link, entry.parent]));
  const errorOf = new Map(report.links.map((entry) => [entry.link, entry.maxPositionError]));
  const chain: string[] = [];
  let cursor: string | undefined = selected;
  while (cursor !== undefined && chain.length < report.tree.length + 1) {
    if (!errorOf.has(cursor) && !parentOf.has(cursor)) break;
    chain.unshift(cursor);
    if (!parentOf.has(cursor)) break;
    cursor = parentOf.get(cursor);
    if (cursor === 'world') break;
  }
  const ceiling = Math.max(...chain.map((link) => errorOf.get(link) ?? 0), report.tolerance);
  return chain.map((link) => {
    const error = errorOf.get(link) ?? 0;
    return { link, error, share: ceiling === 0 ? 0 : Math.min(1, error / ceiling) };
  });
}

/** Metres as the millimetres a person reads, at the precision the tolerance is stated in. */
export function millimetres(metres: number): string {
  return `${(metres * 1000).toFixed(2)} mm`;
}

/** Radians as degrees, two places, because a millimetre and a degree are different questions. */
export function degrees(radians: number): string {
  return `${((radians * 180) / Math.PI).toFixed(2)}°`;
}

/** The one sentence the panel and the documents are required to keep saying. */
export const SOLVER_VARIANT_LABEL = 'solver variant, not a second engine';
