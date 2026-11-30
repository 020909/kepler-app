/**
 * The gate, applied to what the agent hands the model.
 *
 * The egress gate in `src/main/ai/egress.ts` decides what may leave the machine; it classifies the
 * whole outbound body at the socket. An agent observes the machine and then feeds what it observed
 * back into the next request, which is a second way for bytes to leave — so each observation is
 * classified here, against the same ceiling and with the same classifier, before the model is shown
 * it.
 *
 * What happens on a refusal is the part that makes this a gate rather than a filter: the model is
 * not shown a redacted version and not shown nothing. It is told, in a sentence, that a read it
 * asked for is above the ceiling and what to ask for instead. Silence would teach it to ask again;
 * a trim would hide from a person that their data was rewritten.
 */
import type { PayloadClass, ProjectPolicy } from '../../shared/ai.ts';
import type { GateLine } from '../../shared/operation.ts';
import { allowed, classifyPayload } from '../ai/classify.ts';

export interface GateDecision {
  readonly line: GateLine;
  /** The sentence the model is given instead of the observation, and null when it was allowed. */
  readonly sentence: string | null;
}

/** The class an observation falls in, and whether this project permits it. */
export function gateObservation(text: string, policy: ProjectPolicy): GateDecision {
  const classified = classifyPayload(text);
  const permitted = allowed(classified.classification, policy.ceiling);
  const line: GateLine = {
    classification: classified.classification,
    ceiling: policy.ceiling,
    allowed: permitted,
    bytes: Buffer.byteLength(text, 'utf8'),
  };
  if (permitted) return { line, sentence: null };
  const found = classified.found.length === 0 ? '' : ` (it carries ${classified.found.join(', ')})`;
  return {
    line,
    sentence:
      `this answer is ${classified.classification}${found} and this project permits ${policy.ceiling}, ` +
      'so the model was not shown it. Ask for the counts or the field names rather than the text',
  };
}

/** The same judgement over a whole request body, which is what leaves for the provider. */
export function gateOutbound(body: string, policy: ProjectPolicy): GateDecision {
  const classified = classifyPayload(body);
  const permitted = allowed(classified.classification, policy.ceiling);
  const line: GateLine = {
    classification: classified.classification,
    ceiling: policy.ceiling,
    allowed: permitted,
    bytes: Buffer.byteLength(body, 'utf8'),
  };
  return {
    line,
    sentence: permitted
      ? null
      : `this request is ${classified.classification} and this project permits ${policy.ceiling}, so it was not sent`,
  };
}

/** The policy a run uses when the profile holds none: the product's own default ceiling. */
export function defaultPolicy(): ProjectPolicy {
  return { ceiling: 'numeric', providers: [], model: '', baseUrl: null, dailyTokens: 0 };
}

/** Kept beside the gate so a caller can name the ordered classes without importing the types. */
export const CEILINGS: readonly PayloadClass[] = ['numeric', 'redacted', 'raw'];
