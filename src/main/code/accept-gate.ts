/**
 * The accept gate: what has to be true before a person may accept, and what happens after they do.
 *
 * Two phases, in this order and no other. Before an accept the proposal is parsed, validated against
 * its kind and smoke-tested; the accept is disabled until the smoke test passes, so a patch that does
 * not run cannot be accepted by a person in a hurry. After an accept — and only then — the sealed A/B
 * runs and its pair is recorded on the proposal, because a comparison run before the change landed
 * would be measuring a tree the person had not agreed to.
 *
 * The run is bounded: ten proposals, five minutes of wall clock, and a cancellation that stops both.
 * A model that can propose forever is a model that can spend a person's afternoon.
 */
import { validateKind, type KindInput, type KindVerdict, type ProposalKind } from './proposal-kind.ts';
import type { SmokeOutcome } from '../attribution/smoke.ts';
import type { SealedAnswer } from '../attribution/chain.ts';

/** How many proposals one run may make before the gate refuses, and how long it may take. */
export const MAX_PROPOSALS = 10;
export const MAX_RUN_MS = 300_000;

/** The five rows a transcript carries for one agent edit. */
export type GateRowKind = 'validate' | 'smoke' | 'sealed' | 'accept' | 'undo';

export interface GateRow {
  readonly kind: GateRowKind;
  readonly ok: boolean;
  readonly sentence: string;
}

export interface ReviewInput {
  readonly proposalId: string;
  readonly kind: ProposalKind;
  /**
   * Every file the proposal touches. One proposal may change three files and is still one review and
   * one accept: a person judging an agent's fix judges the fix, not three unrelated patches.
   */
  readonly documents: readonly KindInput[];
  readonly smoke: (signal: AbortSignal) => Promise<SmokeOutcome>;
}

export interface ReviewResult {
  readonly rows: readonly GateRow[];
  readonly validations: readonly KindVerdict[];
  readonly smoke: SmokeOutcome | null;
  /** True only when validation and the smoke test both passed. */
  readonly canAccept: boolean;
  readonly sentence: string;
}

/** What the run remembers about a proposal after a person accepted it. */
export interface AcceptRecord {
  readonly proposalId: string;
  readonly pairId: string | null;
  readonly sealed: SealedAnswer | null;
  readonly acceptedAt: string;
  readonly sentence: string;
}

export interface GateOptions {
  readonly now?: () => Date;
  readonly maxProposals?: number;
  readonly maxMs?: number;
  /** Aborts every smoke run and refuses further proposals. */
  readonly signal?: AbortSignal;
}

export class AcceptGate {
  readonly #now: () => Date;
  readonly #maxProposals: number;
  readonly #maxMs: number;
  readonly #signal: AbortSignal | undefined;
  readonly #startedAt: Date;
  #proposals = 0;
  #accepted = 0;
  #cancelled = false;
  readonly #records = new Map<string, AcceptRecord>();

  constructor(options: GateOptions = {}) {
    this.#now = options.now ?? (() => new Date());
    this.#maxProposals = options.maxProposals ?? MAX_PROPOSALS;
    this.#maxMs = options.maxMs ?? MAX_RUN_MS;
    this.#signal = options.signal;
    this.#startedAt = this.#now();
  }

  /** Why the gate will take no further proposal, or null while it will. */
  refusal(): string | null {
    if (this.#signal?.aborted === true || this.#cancelled) return 'this run was cancelled, so it takes no further proposals';
    if (this.#proposals >= this.#maxProposals) return `this run has made ${this.#proposals} proposals, which is its limit: one run may propose ${this.#maxProposals} times`;
    if (this.#now().getTime() - this.#startedAt.getTime() > this.#maxMs) {
      return `this run has been open for more than ${Math.round(this.#maxMs / 1000)} s, which is its wall-clock limit`;
    }
    return null;
  }

  /** Stop the run: every later proposal is refused with the cancellation sentence. */
  cancel(): void {
    this.#cancelled = true;
  }

  /** Phase one: everything that decides whether a person *may* accept. */
  async review(input: ReviewInput): Promise<ReviewResult> {
    const refusal = this.refusal();
    if (refusal !== null) {
      return {
        rows: [{ kind: 'validate', ok: false, sentence: refusal }],
        validations: [{ kind: input.kind, ok: false, sentence: refusal }],
        smoke: null,
        canAccept: false,
        sentence: refusal,
      };
    }
    this.#proposals += 1;

    const validations = input.documents.map((document) => validateKind(input.kind, document));
    const rows: GateRow[] = validations.map((validation) => ({ kind: 'validate', ok: validation.ok, sentence: validation.sentence }));
    const failed = validations.find((validation) => !validation.ok);
    if (failed !== undefined) {
      return { rows, validations, smoke: null, canAccept: false, sentence: `${failed.sentence}, so nothing was smoke tested` };
    }

    const smoke = await input.smoke(this.#signal ?? new AbortController().signal);
    rows.push({ kind: 'smoke', ok: smoke.ok, sentence: smoke.sentence });
    const files = validations.length === 1 ? 'one file' : `${validations.length} files`;
    return {
      rows,
      validations,
      smoke,
      canAccept: smoke.ok,
      sentence: smoke.ok ? `${files} validated; ${smoke.sentence}, so this proposal may be accepted` : `${smoke.sentence}, so the accept is disabled`,
    };
  }

  /**
   * Phase two: the person accepted, so the sealed comparison runs and its pair is recorded.
   *
   * A review that did not pass is refused here as well as in the surface, because the surface is a
   * button and this is the rule: a pair recorded against a proposal nobody smoked is a number with no
   * guard in front of it.
   */
  async accept(input: {
    readonly proposalId: string;
    readonly review: ReviewResult;
    readonly sealed: () => Promise<SealedAnswer & { readonly pairId: string }>;
  }): Promise<AcceptRecord> {
    if (!input.review.canAccept) {
      const record: AcceptRecord = {
        proposalId: input.proposalId,
        pairId: null,
        sealed: null,
        acceptedAt: this.#now().toISOString(),
        sentence: `no accept: ${input.review.sentence}`,
      };
      this.#records.set(input.proposalId, record);
      return record;
    }
    const answer = await input.sealed();
    this.#accepted += 1;
    const record: AcceptRecord = {
      proposalId: input.proposalId,
      pairId: answer.pairId,
      sealed: answer,
      acceptedAt: this.#now().toISOString(),
      sentence: `accepted with pair ${answer.pairId}: ${answer.sentence}`,
    };
    this.#records.set(input.proposalId, record);
    return record;
  }

  /** The row an undo writes: the bytes it restored, or the sentence saying why it restored none. */
  undoRow(ok: boolean, sentence: string): GateRow {
    return { kind: 'undo', ok, sentence };
  }

  record(proposalId: string): AcceptRecord | null {
    return this.#records.get(proposalId) ?? null;
  }

  get acceptedCount(): number {
    return this.#accepted;
  }

  get proposalCount(): number {
    return this.#proposals;
  }
}
