/**
 * The adoption scan: what Kepler found on this machine before it asked anything.
 *
 * On a first launch the product reads what the engineer already has — the shell history,
 * the model cache, the `outputs/` folders, the repository, the keybindings — and builds
 * the ledger from it. That is their work on their disk, so the rule is the one thing the
 * whole surface is built around: **everything inferred is visible and deletable, and
 * deleting a row deletes the inference with it.** Nothing is used until it has been shown.
 *
 * Two other rules are in the shape of the report rather than in its prose. A read that has
 * to stop says what it skipped, so a huge folder produces coverage rather than silence. And
 * a scan that finds nothing says so and offers the picker, because an empty reconstruction
 * looks exactly like a project with no history, and those are different facts.
 */

export type AdoptionSourceId =
  | 'repository'
  | 'shell-history'
  | 'model-cache'
  | 'outputs'
  | 'datasets'
  | 'keybindings';

export const ADOPTION_SOURCES: readonly AdoptionSourceId[] = [
  'repository',
  'shell-history',
  'model-cache',
  'outputs',
  'datasets',
  'keybindings',
];

/** What a source is doing, in the words the progress line prints. */
export interface SourceProgress {
  readonly id: AdoptionSourceId;
  /** `reading shell history`, then `4,102 lines`. The surface prints them either side of a dot. */
  readonly label: string;
  readonly detail: string | null;
  readonly state: 'pending' | 'reading' | 'done' | 'skipped';
  /** What this source could not read, when it had to stop. Null when it read everything. */
  readonly skipped: string | null;
}

/** One thing the scan found, and what Kepler would do with it. */
export interface AdoptionRow {
  /** Stable across scans, so a deletion survives the next launch. */
  readonly id: string;
  readonly source: AdoptionSourceId;
  /** `1,204 episodes · 31 flagged` — the finding as a person reads it. */
  readonly label: string;
  /** The path, the invocation, or the file it came from. */
  readonly detail: string;
  /** What the product would use it for, in one sentence. */
  readonly inference: string;
  /**
   * A folder this row can open, when it is one the product can actually read.
   *
   * A row that says "3 datasets in the cache" and cannot take a person to any of them is a tour of
   * features; a row that opens the dataset is the first useful screen. Absent rather than null on
   * the rows that open nothing, because these rows are written by the scan and the absence is the
   * scan's own statement that there is nowhere to go.
   */
  readonly openRoot?: string;
}

export interface AdoptionReport {
  readonly version: 1;
  readonly scannedAt: string;
  readonly rows: readonly AdoptionRow[];
  readonly progress: readonly SourceProgress[];
  /** Everything a bounded read left out, in the sources' own words. */
  readonly skipped: readonly string[];
  /** How much of the shell history was read, which is the number the progress line shows. */
  readonly historyLines: number;
}

export const ADOPTION_VERSION = 1;

/**
 * What the renderer is allowed to say about a scan. The home folder is resolved by the
 * main process, because a path from the window would be a path the window chose.
 */
export interface AdoptionScanRequest {
  /** The repository the shell has open, when it has one. */
  readonly repository?: string | null;
}


/**
 * The rows that survive a person's deletions.
 *
 * A deleted row is a deletion of the inference, not a hidden line: the surface filters the
 * report through this before anything is written to the ledger, so a person who removes
 * `11 attempts reconstructed from outputs/` has removed the eleven attempts.
 */
export function visibleRows(report: AdoptionReport, deleted: readonly string[]): readonly AdoptionRow[] {
  const gone = new Set(deleted);
  return report.rows.filter((row) => !gone.has(row.id));
}

/** `nothing here yet` when a scan found nothing, which is a fact and not an empty state. */
export function foundNothing(report: AdoptionReport, deleted: readonly string[]): boolean {
  return visibleRows(report, deleted).length === 0;
}

/** The line a finished scan prints before it hands over to the brief. */
export function summaryLine(rows: readonly AdoptionRow[]): string {
  if (rows.length === 0) return 'nothing here to adopt: every source came back empty';
  return `${rows.length} ${rows.length === 1 ? 'thing' : 'things'} found, and none of them used yet`;
}

/** Progress, as the 40 pixel line reads it. */
export function progressLine(progress: readonly SourceProgress[]): string {
  const reading = progress.find((entry) => entry.state === 'reading');
  if (reading !== undefined) {
    return reading.detail === null ? reading.label : `${reading.label} \u00b7 ${reading.detail}`;
  }
  const done = progress.filter((entry) => entry.state === 'done' || entry.state === 'skipped').length;
  if (done === progress.length) return 'read everything this machine offers';
  const next = progress.find((entry) => entry.state === 'pending');
  return next === undefined ? 'read everything this machine offers' : `next: ${next.label}`;
}

/** How far along the line, as a fraction, for the bar's own width. */
export function progressShare(progress: readonly SourceProgress[]): number {
  if (progress.length === 0) return 0;
  const settled = progress.filter((entry) => entry.state === 'done' || entry.state === 'skipped').length;
  const mid = progress.some((entry) => entry.state === 'reading') ? 0.5 : 0;
  return Math.min(1, (settled + mid) / progress.length);
}

/** The one sentence that says where this data went, which is nowhere. */
export const STAYS_LOCAL =
  'nothing here leaves this machine: no account, no key, and no network call in any of it';
