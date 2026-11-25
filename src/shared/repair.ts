/**
 * The one action: a config repair, from a diagnostic to a disposition.
 *
 * The rule that shapes this file is that the model proposes and the validator decides.
 * A change naming a key the code does not read is refused **before the card renders**,
 * so a person never sees a plausible wrong answer and has to be the one to catch it.
 */

export type DiagnosticKind = 'extra-key' | 'missing-key' | 'device-mismatch';

export interface Diagnostic {
  /** The raw text the run produced, verbatim. */
  readonly text: string;
  readonly kind: DiagnosticKind;
  /** The key the diagnostic is about: the typo, the absent setting, the wrong device. */
  readonly key: string | null;
  /** The value the code expected, when the diagnostic says. */
  readonly expected: string | null;
}

export interface ConfigChange {
  /** Dotted path in the config. */
  readonly key: string;
  readonly from: string | null;
  readonly to: string;
}

export interface RepairVerdict {
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

/** The anchor rule, applied before any model call: is there anything to anchor to? */
export interface Anchor {
  readonly anchorable: boolean;
  /** The value the change would be anchored to, when there is one. */
  readonly value: string | null;
  /** Why there is no anchor, using the same classes the accounting uses. */
  readonly reason: RefusalClass | null;
}

export interface RepairOutcome {
  /** False when a verdict failed: the card is never produced and the reason is this. */
  readonly renders: boolean;
  readonly changes: readonly ConfigChange[];
  readonly verdicts: readonly RepairVerdict[];
  /** True when applying the change makes the diagnostic's own check pass again. */
  readonly closes: boolean;
  readonly refusal: string | null;
  /** Set when a rule refused the case, so the accounting never blames the engineer. */
  readonly refusalClass: RefusalClass | null;
}

/**
 * Why an action produced no card. A rule refusing a diagnostic with nothing to anchor
 * to is the rule working, and it must never be counted against the engineer.
 */
export type RefusalClass =
  | 'no-anchorable-value'
  | 'ambiguous-anchor'
  | 'no-validator'
  | 'illegal-key'
  | 'unparseable-proposal';

export const REFUSAL_CLASSES: readonly RefusalClass[] = [
  'no-anchorable-value',
  'ambiguous-anchor',
  'no-validator',
  'illegal-key',
  'unparseable-proposal',
];

export interface RepairCounts {
  readonly cases: number;
  readonly refusedByRule: Readonly<Partial<Record<RefusalClass, number>>>;
  /** Cases where a card actually rendered. This is the only fair denominator. */
  readonly offered: number;
  /** Of the offered, how many the engineer kept. */
  readonly accepted: number;
  /** Of the accepted, how many made the failing validator pass. */
  readonly closed: number;
}

export interface Acceptance {
  readonly action: string;
  readonly counts: RepairCounts;
  readonly refused: number;
  /** accepted / offered, and null when too few were offered to judge. */
  readonly acceptRate: number | null;
  /** closed / accepted, and null when nothing was accepted. */
  readonly closureRate: number | null;
  readonly judged: boolean;
  /** The line the chrome prints about the action overall. */
  readonly line: string;
  /** The second line, about whether the accepted proposals actually fixed anything. */
  readonly closureLine: string;
}

/** An offer rate under fifteen percent of twenty offered is not an action. */
export const ACCEPT_FLOOR = 0.15;
export const ACCEPT_MINIMUM_OFFERED = 20;

/** Whether the action is offering, or whether the floor turned it off. */
export type ActionState = 'on' | 'demoted';

function underFloor(judged: boolean, acceptRate: number | null): boolean {
  return judged && acceptRate !== null && acceptRate < ACCEPT_FLOOR;
}

/**
 * What the sentence promises, as a thing the code does.
 *
 * The line says an action "demotes itself" under the floor. For a while nothing acted on
 * that: the slot kept offering and the chrome claimed a demotion that never happened, which
 * is the defect this product exists to catch. This is the state the sentence is allowed to
 * describe, and `repairAcceptance` and the proposal path both read it rather than each
 * deciding for themselves.
 */
export function actionState(acceptance: Acceptance): ActionState {
  return underFloor(acceptance.judged, acceptance.acceptRate) ? 'demoted' : 'on';
}

export function repairAcceptance(action: string, counts: RepairCounts): Acceptance {
  const refused = Object.values(counts.refusedByRule).reduce((sum, value) => sum + (value ?? 0), 0);
  const judged = counts.offered >= ACCEPT_MINIMUM_OFFERED;
  const acceptRate = counts.offered === 0 ? null : counts.accepted / counts.offered;
  const closureRate = counts.accepted === 0 ? null : counts.closed / counts.accepted;

  const line = !judged
    ? `${action}: offered ${counts.offered} of ${counts.cases}, too few to judge`
    : underFloor(judged, acceptRate)
      ? `${action}: ${counts.accepted} of ${counts.offered} offered accepted (${Math.round(
          (acceptRate ?? 0) * 100,
        )}%), under the ${Math.round(ACCEPT_FLOOR * 100)}% floor, so it demotes itself`
      : `${action}: ${counts.accepted} of ${counts.offered} offered accepted (${Math.round(
          (acceptRate ?? 0) * 100,
        )}%), above the floor`;

  const closureLine =
    closureRate === null
      ? `${action}: nothing accepted yet, so nothing to close`
      : `${action}: ${counts.closed} of ${counts.accepted} accepted proposals closed the diagnostic (${Math.round(
          closureRate * 100,
        )}%)`;

  return { action, counts, refused, acceptRate, closureRate, judged, line, closureLine };
}
