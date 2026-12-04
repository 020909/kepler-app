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
  | 'task-mismatch'
  /** K31: Kepler's data-quality check flagged it (idle, frozen joint, jerky, shaky, clipped). */
  | 'low-quality';

export const VERDICT_REASONS: readonly VerdictReason[] = [
  'grasp-slipped',
  'camera-stall',
  'joint-lag',
  'state-duplicated',
  'cut-short',
  'task-mismatch',
  'low-quality',
];

export function isVerdictValue(value: unknown): value is VerdictValue {
  return typeof value === 'string' && (VERDICT_VALUES as readonly string[]).includes(value);
}

/** Either closed list, which is what a stored row may carry: the kind of target decides which. */
export type AnyVerdictReason = VerdictReason | ClaimVerdictReason;

export function isVerdictReason(value: unknown): value is VerdictReason {
  return typeof value === 'string' && (VERDICT_REASONS as readonly string[]).includes(value);
}

/**
 * The reasons a claim can be judged by, which are not the reasons a recording is judged by.
 *
 * A recording is wrong in ways a person can see in frames: a grasp slipped, a camera stalled. A
 * claim is wrong in ways only the record can show: the number disagrees with its own evidence, the
 * pins are incomplete, the reference set moved after the number was written. One closed list for
 * both would make every code mean two things, and a code that means two things cannot be counted.
 */
export type ClaimVerdictReason =
  | 'claim-holds'
  | 'number-disagrees'
  | 'evidence-missing'
  | 'pins-incomplete'
  | 'reference-set-moved';

export const CLAIM_VERDICT_REASONS: readonly ClaimVerdictReason[] = [
  'claim-holds',
  'number-disagrees',
  'evidence-missing',
  'pins-incomplete',
  'reference-set-moved',
];

/** What each claim reason means, in the words a row shows rather than the code it stores. */
export const CLAIM_REASON_SENTENCES: Readonly<Record<ClaimVerdictReason, string>> = {
  'claim-holds': 'the claim and its evidence agree',
  'number-disagrees': 'the number and its own evidence disagree',
  'evidence-missing': 'the claim names no evidence to stand on',
  'pins-incomplete': 'the claim is missing pins it needs',
  'reference-set-moved': 'the reference set moved after the number was written',
};

export function isClaimVerdictReason(value: unknown): value is ClaimVerdictReason {
  return typeof value === 'string' && (CLAIM_VERDICT_REASONS as readonly string[]).includes(value);
}

/** An episode of a recording. */
export interface EpisodeTarget {
  readonly kind: 'episode';
  readonly id: number;
}

/**
 * A claim, judged as the document it was when a person read it.
 *
 * `evidence` is the claim's own evidence pin — the hash of what the number rests on — recorded into
 * the row rather than looked up later, because a claim re-pinned tomorrow is a different thing to
 * have judged and the verdict must not silently follow it.
 */
export interface ClaimTarget {
  readonly kind: 'claim';
  /** The claim's identity: the hash of its own content, so it never points at two documents. */
  readonly id: string;
  readonly evidence: string | null;
}

export type VerdictTarget = EpisodeTarget | ClaimTarget;

/** Whether two targets are the same thing, by kind and identity. */
export function sameTarget(left: VerdictTarget, right: VerdictTarget): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === 'episode') return right.kind === 'episode' && left.id === right.id;
  return right.kind === 'claim' && left.id === right.id;
}

export interface Verdict {
  readonly id: string;
  readonly target: VerdictTarget;
  readonly value: VerdictValue;
  /** From the closed list that belongs to the target's kind. */
  readonly reason: AnyVerdictReason;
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
  /** One of the episode reasons or one of the claim reasons; the channel refuses a mismatch. */
  readonly reason: AnyVerdictReason;
  readonly actor: string;
  /** The row being replaced. A superseding row is a second row, never an edit. */
  readonly supersedes?: string | null;
}
