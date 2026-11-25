/**
 * The proposal slot's vocabulary, with no DOM in it.
 *
 * A proposed change is data with a proof obligation attached, and every string
 * here is produced by code rather than composed at the call site, because the
 * demo's acceptance rows point at the exact wording. Three of them exist so the
 * surface cannot invent an excuse: a refusal is a sentence the rule wrote, a
 * value nobody checked says so on the card and stays on screen, and a model's
 * name never travels without whether it counted as a judgement.
 */

export type PayloadClass = 'numeric' | 'redacted' | 'raw';

export type RefusalClass =
  | 'no-anchorable-value'
  | 'ambiguous-anchor'
  | 'no-validator'
  | 'illegal-key'
  | 'unparseable-proposal';

export interface RepairChange {
  readonly key: string;
  /** Null means the key was absent, which renders as `unset` rather than empty. */
  readonly from: string | null;
  readonly to: string;
}

export interface RepairVerdict {
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface RepairRoute {
  readonly provider: string;
  readonly model: string;
  readonly payloadClass: PayloadClass;
  readonly bytes: number;
}

export interface RepairOutcome {
  /** False means no card exists at all, which is the product working. */
  readonly renders: boolean;
  readonly changes: readonly RepairChange[];
  readonly verdicts: readonly RepairVerdict[];
  /** Did the change make the failing check pass again. */
  readonly closes: boolean;
  readonly refusal: string | null;
  readonly refusalClass: RefusalClass | null;
}

export type Disposition = 'accepted' | 'rejected' | 'not-shown';

export type SlotState =
  | 'proposal'
  | 'value-not-verified'
  | 'accepted'
  | 'refused-by-rule'
  | 're-targeted';

/** `training.device: unset → cuda` */
export function changeLine(change: RepairChange): string {
  return `${change.key}: ${change.from === null ? 'unset' : change.from} \u2192 ${change.to}`;
}

/** `local/qwen2.5-coder:1.5b \u00b7 numeric \u00b7 31 bytes out` */
export function provenanceLine(route: RepairRoute): string {
  return `${route.provider}/${route.model} \u00b7 ${route.payloadClass} \u00b7 ${route.bytes} bytes out`;
}

/**
 * The key a refusal names, when it names one.
 *
 * The suggestion is data, not prose: the rule writes `... it reads training.device`
 * at the end of the sentence, so the surface can offer one keystroke that re-runs
 * the action anchored on that key instead of showing the reader the answer and
 * making them retype it.
 */
export function suggestedKey(refusal: string | null): string | null {
  if (refusal === null) return null;
  const match = /it reads ([A-Za-z0-9_.]+)/.exec(refusal);
  return match?.[1] ?? null;
}

/** What the slot is showing, from the action's outcome and what a person did. */
export function stateOf(outcome: RepairOutcome, disposition: Disposition | null): SlotState {
  if (!outcome.renders) {
    return 'refused-by-rule';
  }
  if (suggestedKey(outcome.refusal) !== null) {
    return 're-targeted';
  }
  if (disposition === 'accepted') {
    return outcome.verdicts.some((verdict) => !verdict.passed) ? 'value-not-verified' : 'accepted';
  }
  if (outcome.verdicts.some((verdict) => !verdict.passed)) {
    return 'value-not-verified';
  }
  return 'proposal';
}

/** The mark beside a verdict, and never a tick for something nobody checked. */
export function verdictMark(verdict: RepairVerdict): string {
  return verdict.passed ? 'passed' : 'not verified';
}

/** `1 config change proposed by a model, accepted by you 16:41` */
export function attributionLine(changes: number, at: Date): string {
  const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const noun = changes === 1 ? 'change' : 'changes';
  return `${changes} config ${noun} proposed by a model, accepted by you ${time}`;
}

/** Who closed the diagnostic, said as the different event it is. */
export function outcomeLine(outcome: RepairOutcome): string {
  return outcome.closes ? 'closed the diagnostic' : 'the diagnostic is still failing';
}

export const VALUE_UNCHECKED = 'the value was not checked against the code';

export const AI_OFF =
  'KEPLER_AI=off means this build makes no model call, so there is no proposal to record and nothing to mark.';

export const OVER_CEILING =
  'this payload is raw and this project permits numeric, so it was refused rather than downgraded.';

export const REFUSALS: Readonly<Record<RefusalClass, string>> = {
  'no-anchorable-value':
    'no proposal was made: this diagnostic names no key, so there is nothing to anchor a change to',
  'ambiguous-anchor':
    'no proposal was made: this diagnostic names more than one candidate key, so there is nothing unambiguous to anchor a change to',
  'illegal-key':
    'the proposed change was refused before the card rendered: nothing in the target reads the key it named',
  'no-validator':
    'the proposed change was refused before the card rendered: no validator knows how to check this key',
  'unparseable-proposal':
    'the proposed change was refused before the card rendered: the answer is not JSON, so there is no change to check',
};
