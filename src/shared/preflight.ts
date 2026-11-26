/**
 * Preflight: the forty seconds before a queue commits two days to a run (spec 2.8).
 *
 * The rehearsal answers seven rows and no verdict word, because the rows are the answer: the
 * dataset resolves, the config composes, the checkpoint is on disk and resumable, the interpreter
 * answers, torch is there, the policy's shape matches the observation space, and the target is a
 * kernel slug this build can push to. Each row carries the number it came from, so a reader can
 * check the rehearsal rather than trust it.
 *
 * A row that cannot be answered is `unknown` and says what stopped it — never `pass`, which would
 * turn "I did not look" into "I looked and it was fine". A row whose subject was not named at all
 * is `absent`, which is a different fact from a failure: a run with no checkpoint to load has not
 * failed a check, it has nothing to check.
 *
 * The budget is forty seconds across every row, because preflight happens before the process
 * exists and a rehearsal that waits on a dead interpreter forever is not a rehearsal.
 */

export const PREFLIGHT_BUDGET_MS = 40_000;

/** What each row is about, in the order a person reads them. */
export const PREFLIGHT_ROWS = [
  'dataset',
  'config',
  'checkpoint',
  'interpreter',
  'framework',
  'shape',
  'target',
] as const;

export type PreflightRowId = (typeof PREFLIGHT_ROWS)[number];

export const PREFLIGHT_LABELS: Readonly<Record<PreflightRowId, string>> = {
  dataset: 'dataset',
  config: 'launcher config',
  checkpoint: 'checkpoint',
  interpreter: 'interpreter',
  framework: 'torch',
  shape: 'policy shape',
  target: 'target',
};

/**
 * `pass` means the thing was found and is what it claims. `fail` means it was found and is not.
 * `unknown` means the check could not run; `absent` means there was nothing to check.
 */
export type PreflightState = 'pass' | 'fail' | 'unknown' | 'absent';

export interface PreflightRow {
  readonly id: PreflightRowId;
  readonly state: PreflightState;
  /** One sentence: what was found, or what stopped it, naming the field that failed. */
  readonly sentence: string;
  /** The numbers behind the sentence, so the row can be argued with. */
  readonly evidence?: Readonly<Record<string, string | number | null>>;
}

export interface PreflightReport {
  readonly root: string;
  readonly rows: readonly PreflightRow[];
  readonly elapsedMs: number;
  readonly budgetMs: number;
  /** True when every row was answered inside the budget. False means at least one was cut off. */
  readonly complete: boolean;
}

/** What a rehearsal is asked to rehearse. */
export interface PreflightRequest {
  /** The folder a fit would read its takes from. */
  readonly root: string;
  /** The launcher's own config, when the draft names one. */
  readonly configFile?: string;
  /** The checkpoint a resume would start from, when one is named. */
  readonly checkpoint?: string;
  /** The interpreter that would run it, when the environment knows one. */
  readonly python?: string;
  /** The kernel slug a fit would push to. */
  readonly slug?: string;
}

/** The rows that failed, in order. Empty when nothing failed. */
export function preflightFailures(report: PreflightReport): readonly PreflightRow[] {
  return report.rows.filter((row) => row.state === 'fail');
}

/**
 * The sentence that stops a submit, or null when nothing stops it.
 *
 * It names the field and the row's own words, because "preflight failed" is a sentence that
 * sends a person to read a log instead of to fix a path.
 */
export function preflightRefusal(report: PreflightReport): string | null {
  const failed = preflightFailures(report);
  if (failed.length === 0) return null;
  const first = failed[0]!;
  const label = PREFLIGHT_LABELS[first.id];
  const rest = failed.length === 1 ? '' : ` \u00b7 and ${failed.length - 1} more row${failed.length === 2 ? '' : 's'} below`;
  return `preflight: ${label}: ${first.sentence}${rest}`;
}

/** `7 rows \u00b7 5 pass \u00b7 1 fails \u00b7 1 needs a look \u00b7 rehearsed in 3.2 s of 40 s`. */
export function preflightLine(report: PreflightReport): string {
  const count = (state: PreflightState): number => report.rows.filter((row) => row.state === state).length;
  const parts = [`${report.rows.length} rows`, `${count('pass')} pass`];
  const failed = count('fail');
  if (failed > 0) parts.push(`${failed} ${failed === 1 ? 'fails' : 'fail'}`);
  const unknown = count('unknown');
  if (unknown > 0) parts.push(`${unknown} needs a look`);
  const absent = count('absent');
  if (absent > 0) parts.push(`${absent} not named`);
  parts.push(`rehearsed in ${(report.elapsedMs / 1000).toFixed(1)} s of ${(report.budgetMs / 1000).toFixed(0)} s`);
  if (!report.complete) parts.push('and the budget cut it short');
  return parts.join(' \u00b7 ');
}

/** One row, as a line: `checkpoint \u00b7 pass \u00b7 84 MB, optimizer state present`. */
export function preflightRowLine(row: PreflightRow): string {
  return `${PREFLIGHT_LABELS[row.id]} \u00b7 ${row.state} \u00b7 ${row.sentence}`;
}
