/**
 * The AI floor: what a proposal is, what a disposition is, and what leaves the machine.
 *
 * The threat this file is shaped against is not a model that is wrong. A wrong
 * proposal costs a keystroke. The threat is a model that is trusted, and it has three
 * shapes: a proposal that renders without a record, an attribution that can be turned
 * off, and a payload that leaves a lab without anybody knowing.
 */

/**
 * What a payload contains, from least to most revealing. A policy names the ceiling.
 *
 * `secret` is not one more rung a person can consent their way past: it is a credential or a private
 * key found in the bytes, and **nothing grants it**. A consent that covers prose is not a consent that
 * covers a key, which is why the class sits above `raw` rather than beside it — the ladder is what
 * makes that sentence true in code and not only in a document.
 */
export type PayloadClass = 'numeric' | 'redacted' | 'raw' | 'secret';

export const CLASS_ORDER: readonly PayloadClass[] = ['numeric', 'redacted', 'raw', 'secret'];

/** The classes a person may grant. There is deliberately no way to name `secret` in a grant. */
export const GRANTABLE_CLASSES: readonly PayloadClass[] = ['numeric', 'redacted', 'raw'];

export type ActionId =
  | 'config-repair'
  | 'predicate-draft'
  | 'divergence-summary'
  | 'cluster-label'
  | 'claim-note';

export const ACTION_LABELS: Record<ActionId, string> = {
  'config-repair': 'Repair a config',
  'predicate-draft': 'Draft a predicate',
  'divergence-summary': 'Summarise a divergence',
  'cluster-label': 'Label a cluster',
  'claim-note': 'Draft a claim note',
};

/**
 * `off` is the build flag and it is not a setting: with it, no model call, no
 * proposal and no mark, because there is nothing to mark.
 */
export type AiMode = 'off' | 'on';

export interface Proposal {
  readonly id: string;
  readonly action: ActionId;
  readonly provider: string;
  readonly model: string;
  /** The selection the action was run over: ids and counts, never file contents. */
  readonly selection: string;
  readonly inputHash: string;
  /** The model's output, verbatim, as it arrived. */
  readonly output: string;
  /** Deterministic validator results, in the order they ran. */
  readonly verdicts: readonly ProposalVerdict[];
  readonly createdAt: string;
  readonly payloadClass: PayloadClass;
}

export interface ProposalVerdict {
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

/**
 * A proposal that was never shown is not the same thing as one a person rejected, and
 * the ledger has to be able to tell them apart: the first measures the interface, the
 * second measures the proposal.
 */
/**
 * What became of a proposal. `accepted` is a person keeping it; `closed` is that acceptance
 * making the failing validator pass, which is a separate fact and a separate disposition.
 */
export type DispositionKind = 'accepted' | 'rejected' | 'not-shown' | 'closed';

export interface Disposition {
  readonly proposalId: string;
  readonly kind: DispositionKind;
  readonly actor: string | null;
  readonly at: string;
  /** Why it was rejected, in the acting person's words, when they gave one. */
  readonly reason: string | null;
}

export interface EgressRow {
  readonly id: number;
  readonly proposalId: string | null;
  readonly provider: string;
  readonly model: string;
  /** The host the bytes went to. A refusal still records where they were going. */
  readonly destination: string;
  readonly classification: PayloadClass;
  readonly bytes: number;
  /** True when the bytes left; false when the gate refused them. */
  readonly sent: boolean;
  /** The refusal code when they did not leave, and null when they did. */
  readonly refused: string | null;
  readonly at: string;
}

export interface ProjectPolicy {
  /**
   * The highest class this project permits. The default is numeric. A payload that
   * classifies above it is refused rather than downgraded, because a silent downgrade
   * is a payload the engineer thinks they sent.
   */
  readonly ceiling: PayloadClass;
  readonly providers: readonly string[];
  readonly model: string;
  readonly baseUrl: string | null;
  /** Tokens this project may spend in a day. Zero means the layer is not available. */
  readonly dailyTokens: number;
}

export interface Receipt {
  readonly month: string;
  readonly bytesOut: number;
  readonly calls: number;
  readonly refusals: number;
  readonly hosts: readonly string[];
}

/** The line a station shows after an action, naming the route it took. */
export interface RouteLine {
  readonly provider: string;
  readonly model: string;
  readonly payloadClass: PayloadClass;
  readonly bytes: number;
}

export function renderRoute(route: RouteLine): string {
  return `${route.provider}/${route.model} · ${route.payloadClass} · ${route.bytes} bytes out`;
}

export function aiMode(env: string | null | undefined): AiMode {
  return (env ?? '').toLowerCase() === 'off' ? 'off' : 'on';
}
