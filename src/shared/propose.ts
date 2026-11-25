/**
 * The layer's only verb: propose.
 *
 * Spec Part 10. A model does not edit, decide, record or delete. It proposes, and proposing is
 * the only thing it may do — everything else is a proposal waiting on a keystroke. The three
 * refusals below are therefore grammar rather than filters, because a list invites arguments
 * about items and a grammar does not:
 *
 * 1. **A proposal may not supply a number that lands in a claim.** A rate, an interval, a
 *    count of successes: those are computed from files and from arithmetic nobody can ask a
 *    model for. A model may say which key it means.
 * 2. **A proposal may not decide a verdict.** Pass, fail, warn, unknown belong to a person,
 *    and that is the one thing in the product a machine cannot supply.
 * 3. **A proposal may not perform a verb recorded as a fact about the world.** No delete, no
 *    keep, no sign, no merge, no accept, no close, no pin.
 *
 * The operational codes sit beside them and are the ones the repair action already produces:
 * a diagnostic with nothing to anchor to, a key the code never reads, an action that retired
 * itself under the acceptance floor, and no model configured at all.
 */

/**
 * The verb's kinds are the layer's action ids and nothing else: a proposal belongs to an
 * action the product already prices and counts, so a new kind arrives with an acceptance
 * rate rather than as a place to hide one.
 */
import type { ActionId } from './ai.ts';

export type ProposeKind = ActionId;

/** Closed on purpose. A code is added when the product learns a new refusal, never ad hoc. */
export type RefusalCode =
  /** Grammar: the request carries a number that would land in a claim. */
  | 'supplies-number'
  /** Grammar: the request carries a verdict. */
  | 'decides-verdict'
  /** Grammar: the request asks for a verb that is recorded as fact. */
  | 'performs-fact-verb'
  /** Operational: the diagnostic names no key, so there is nothing to anchor a change to. */
  | 'no-anchorable-value'
  /** Operational: the diagnostic names more than one candidate key. */
  | 'ambiguous-anchor'
  /** Operational: the answer names a key the code does not read. */
  | 'illegal-key'
  /** Operational: the action was retired by the acceptance floor. */
  | 'demoted'
  /** Operational: no model is configured, so there is nothing to ask. */
  | 'no-model'
  /** Operational: the answer did not parse as the shape the action needs. */
  | 'unparseable-proposal'
  /** Operational: the action has no validator, so its answer could not be checked. */
  | 'no-validator';

export const REFUSAL_CODES: readonly RefusalCode[] = [
  'supplies-number',
  'decides-verdict',
  'performs-fact-verb',
  'no-anchorable-value',
  'ambiguous-anchor',
  'illegal-key',
  'demoted',
  'no-model',
  'unparseable-proposal',
  'no-validator',
];

export function isRefusalCode(value: unknown): value is RefusalCode {
  return typeof value === 'string' && (REFUSAL_CODES as readonly string[]).includes(value);
}

/** The verbs a model may never perform, as they appear in a request. */
export type FactVerb =
  | 'delete'
  | 'keep'
  | 'discard'
  | 'pin'
  | 'unpin'
  | 'admit'
  | 'sign'
  | 'merge'
  | 'rename'
  | 'overwrite'
  | 'reorder'
  | 'accept'
  | 'close';

export const FACT_VERBS: readonly FactVerb[] = [
  'delete',
  'keep',
  'discard',
  'pin',
  'unpin',
  'admit',
  'sign',
  'merge',
  'rename',
  'overwrite',
  'reorder',
  'accept',
  'close',
];

export interface ProposeRequest {
  readonly kind: ProposeKind;
  /** What the proposal is about: a config path, a diagnostic id, a dataset id. */
  readonly target: string;
  /** Everything the action needs, and nothing that decides something a person owns. */
  readonly context: ProposeContext;
}

export interface ProposeContext {
  /** Keys the code actually reads, when the action has them. */
  readonly anchorKeys?: readonly string[];
  /** The diagnostic text or the question. */
  readonly input?: string;
  /** Fields a request may not carry. Presence is the refusal. */
  readonly claims?: unknown;
  readonly verdict?: unknown;
  readonly verb?: string;
}

export interface Proposal {
  readonly kind: ProposeKind;
  readonly target: string;
  /** What the model said, verbatim. Nothing here is a number that lands in a claim. */
  readonly output: string;
  /** The key the answer anchors to, when the action anchors. */
  readonly anchor: string | null;
}

export type ProposeOutcome =
  | { readonly ok: true; readonly proposal: Proposal }
  | { readonly ok: false; readonly code: RefusalCode; readonly sentence: string };

/** The sentence a person reads for each code. One place, so two surfaces cannot disagree. */
export const REFUSAL_SENTENCES: Record<RefusalCode, string> = {
  'supplies-number':
    'a proposal cannot supply a number that goes into a claim: the number has to come out of the files and the arithmetic',
  'decides-verdict':
    'a proposal cannot decide a verdict: pass, fail, warn and unknown belong to a person',
  'performs-fact-verb':
    'a proposal cannot perform a verb that is recorded as a fact about the world; it can only propose',
  'no-anchorable-value':
    'this diagnostic names no key, so there is nothing to anchor a change to',
  'ambiguous-anchor':
    'this diagnostic names more than one candidate key, so there is nothing unambiguous to anchor a change to',
  'illegal-key': 'the answer names a key the code does not read',
  demoted: 'this action was retired by its own acceptance rate, so it no longer offers',
  'no-model': 'no model is configured, so there is nothing to ask',
  'unparseable-proposal': 'the answer did not parse as the shape this action needs',
  'no-validator': 'this action has no validator, so its answer could not be checked before it was offered',
};
