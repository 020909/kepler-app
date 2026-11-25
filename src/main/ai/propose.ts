/**
 * The propose verb, and the order it runs in.
 *
 * **The anchor rule is asked before the model and never after.** That is the layer's actual
 * design and it is easy to invert by accident: a model asked about a diagnostic with nothing to
 * anchor to will invent a key, and the invented key looks exactly like a real one. So the
 * product decides what can be asked first, and the model only ever sees a question that already
 * has an answer's shape. Seventeen of twenty diagnostics are refused here, before any model
 * exists in the loop.
 *
 * Every refusal writes a ledger row with its code. The counts the model pass reports come from
 * that table, so a refusal that nobody counted is a refusal that did not happen.
 */
import type { Ledger } from './ledger.ts';
import type { ProposeOutcome, ProposeRequest, Proposal, RefusalCode } from '../../shared/propose.ts';
import { FACT_VERBS, REFUSAL_SENTENCES } from '../../shared/propose.ts';
import { actionState, repairAcceptance } from '../../shared/repair.ts';

/** What the verb needs from the world, injected so a test can hold the order still. */
export interface ProposeDeps {
  readonly ledger: Ledger;
  /** Whether a model is configured at all. Checked last, after everything the product knows. */
  readonly model: { readonly name: string } | null;
  /** Ask the model. Never called when a refusal above has already decided the outcome. */
  readonly ask: (question: string) => Promise<string>;
  /** The anchor rule: which key the answer would be about, or why there is none. */
  readonly anchor: (target: string, input: string) => { readonly key: string | null; readonly reason: RefusalCode | null };
  /** The action's validator: a key the code reads, or a reason it is not one. */
  readonly validate?: (answer: string, context: ProposeRequest['context']) => RefusalCode | null;
}

function refuse(deps: ProposeDeps, request: ProposeRequest, code: RefusalCode, sentence?: string): ProposeOutcome {
  const text = sentence ?? REFUSAL_SENTENCES[code];
  deps.ledger.recordRefusal({ action: request.kind, code, target: request.target, sentence: text });
  return { ok: false, code, sentence: text };
}

export async function proposeVerb(request: ProposeRequest, deps: ProposeDeps): Promise<ProposeOutcome> {
  /** Grammar first: these are true whatever the model would say, so nothing is consulted. */
  if (request.context.claims !== undefined) {
    return refuse(deps, request, 'supplies-number');
  }
  if (request.context.verdict !== undefined) {
    return refuse(deps, request, 'decides-verdict');
  }
  if (request.context.verb !== undefined) {
    const verb = String(request.context.verb).toLowerCase();
    if ((FACT_VERBS as readonly string[]).includes(verb)) {
      return refuse(deps, request, 'performs-fact-verb', `a proposal cannot ${verb}: that verb is recorded as a fact about the world, and a model may only propose`);
    }
  }
  /** The acceptance floor, read from the ledger: an action that retired does not get asked. */
  const acceptance = repairAcceptance(request.kind, deps.ledger.repairCounts(request.kind));
  if (actionState(acceptance) === 'demoted') {
    return refuse(deps, request, 'demoted', acceptance.line);
  }

  /**
   * The anchor rule, before the model. Everything below this line is a question the product has
   * already decided is answerable.
   */
  const anchored = deps.anchor(request.target, request.context.input ?? '');
  if (anchored.reason !== null) {
    return refuse(deps, request, anchored.reason);
  }

  if (deps.model === null) {
    return refuse(deps, request, 'no-model');
  }

  let output: string;
  try {
    output = await deps.ask(request.context.input ?? '');
  } catch (error) {
    return refuse(deps, request, 'no-model', `the model could not be reached: ${error instanceof Error ? error.message : String(error)}`);
  }

  const illegal = deps.validate === undefined ? null : deps.validate(output, request.context);
  if (illegal !== null) {
    return refuse(deps, request, illegal);
  }

  const proposal: Proposal = {
    kind: request.kind,
    target: request.target,
    output,
    anchor: anchored.key,
  };
  return { ok: true, proposal };
}
