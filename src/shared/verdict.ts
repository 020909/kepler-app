/**
 * A person's judgement, which is the object the record is worthless without.
 *
 * Everything else in Kepler is computed: an interval, a flag, a hash. A verdict is the one
 * thing a machine cannot supply, so it is small, closed and append only. There is no free
 * text — a reason code from a fixed list and a value from four — because a judgement that
 * can say anything cannot be counted, and the ring on the row is the only mark in the
 * product that means "a person decided".
 */

export type VerdictValue = 'pass' | 'fail' | 'warn' | 'unknown';

export const VERDICT_VALUES: readonly VerdictValue[] = ['pass', 'fail', 'warn', 'unknown'];

/**
 * The closed list. A code is added here when the product learns a new way for a recording
 * to be wrong, and never at the moment somebody wants to write a sentence.
 */
export type VerdictReason =
  | 'grasp-slipped'
  | 'camera-stall'
  | 'joint-lag'
  | 'state-duplicated'
  | 'cut-short'
  | 'task-mismatch';

export const VERDICT_REASONS: readonly VerdictReason[] = [
  'grasp-slipped',
  'camera-stall',
  'joint-lag',
  'state-duplicated',
  'cut-short',
  'task-mismatch',
];

export function isVerdictValue(value: unknown): value is VerdictValue {
  return typeof value === 'string' && (VERDICT_VALUES as readonly string[]).includes(value);
}

export function isVerdictReason(value: unknown): value is VerdictReason {
  return typeof value === 'string' && (VERDICT_REASONS as readonly string[]).includes(value);
}

/** What a verdict is about. Episodes today; the kind is here so a second target is additive. */
export interface VerdictTarget {
  readonly kind: 'episode';
  readonly id: number;
}

export interface Verdict {
  readonly id: string;
  readonly target: VerdictTarget;
  readonly value: VerdictValue;
  readonly reason: VerdictReason;
  /** Who recorded it. Never inferred from a session. */
  readonly actor: string;
  readonly at: string;
  /** The row this one supersedes, when a person changed their mind. Null otherwise. */
  readonly supersedes: string | null;
}

/** One episode's judgement as it stands: the row in force, and how it got there. */
export interface VerdictState {
  readonly target: VerdictTarget;
  /** The judgement in force — the newest row that nothing supersedes. Null only if the history is empty. */
  readonly current: Verdict | null;
  /** Every row for this episode, oldest first, so a supersession reads as one. */
  readonly history: readonly Verdict[];
}

export interface VerdictReadRequest {
  /** The folder whose verdicts are being read. A folder nobody judged returns nothing. */
  readonly root: string;
}

export interface VerdictRequest {
  /** The folder the target lives in and the folder the row belongs to: refused if it is not there. */
  readonly root: string;
  readonly target: VerdictTarget;
  readonly value: VerdictValue;
  readonly reason: VerdictReason;
  readonly actor: string;
  /** The row being replaced. A superseding row is a second row, never an edit. */
  readonly supersedes?: string | null;
}
