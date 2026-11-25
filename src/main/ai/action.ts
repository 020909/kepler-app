/**
 * One action, from a proposal to a record.
 *
 * The order is the point. The bytes are classified and gated before anything leaves.
 * The result is turned into a row **before** the slot renders it, so a proposal that
 * was not recorded is a proposal that never existed rather than one nobody logged.
 * And a refusal is a row too, with its class and its byte count, because a gate that
 * hides what it refused cannot be audited.
 */
import type { ActionId, AiMode, Proposal, ProposalVerdict, RouteLine } from '../../shared/ai.ts';
import { renderRoute } from '../../shared/ai.ts';
import { hashBytes } from '../hashing/blake3.ts';
import { send, EgressRefusal } from './egress.ts';
import type { Ledger } from './ledger.ts';

export interface ProposeOptions {
  readonly ledger: Ledger;
  readonly action: ActionId;
  readonly provider: string;
  readonly model: string;
  readonly baseUrl: string | null;
  readonly account: string;
  readonly policy: { readonly ceiling: 'numeric' | 'redacted' | 'raw' };
  /** What the action was run over, by id and count: never file contents. */
  readonly selection: string;
  /** The prompt body. It is classified like everything else that leaves. */
  readonly body: string;
  /** Deterministic checks over the output, run after it arrives. */
  readonly validators?: (output: string) => readonly ProposalVerdict[];
  readonly ai?: AiMode;
  readonly proposalId?: string;
  readonly readSecret?: (account: string) => Promise<string>;
}

export interface ProposeAnswer {
  readonly proposal: Proposal;
  readonly route: RouteLine;
  readonly line: string;
}

export class ActionRefusal extends Error {
  readonly code: 'ai-off' | 'above-ceiling' | 'budget' | 'no-key' | 'provider-failed';
  constructor(code: ActionRefusal['code'], message: string) {
    super(message);
    this.code = code;
    this.name = 'ActionRefusal';
  }
}

export async function propose(options: ProposeOptions): Promise<ProposeAnswer> {
  if ((options.ai ?? 'on') === 'off') {
    throw new ActionRefusal(
      'ai-off',
      'KEPLER_AI=off means this build makes no model call, so there is no proposal to record and nothing to mark',
    );
  }

  const month = new Date().toISOString().slice(0, 7);

  const answer = await send(
    {
      provider: options.provider,
      model: options.model,
      baseUrl: options.baseUrl,
      account: options.account,
      body: options.body,
      policy: {
        ceiling: options.policy.ceiling,
        providers: [options.provider],
        model: options.model,
        baseUrl: options.baseUrl,
        dailyTokens: 0,
      },
      proposalId: options.proposalId ?? null,
      ...(options.readSecret ? { readSecret: options.readSecret } : {}),
    },
    options.ledger,
  ).catch((error: unknown) => {
    if (error instanceof EgressRefusal) throw new ActionRefusal(error.code, error.message);
    throw error;
  });

  const output = answer.text ?? '';
  const verdicts = options.validators ? options.validators(output) : [];
  const proposal = options.ledger.recordProposal({
    action: options.action,
    provider: options.provider,
    model: options.model,
    selection: options.selection,
    inputHash: `blake3-${await hashBytes(new TextEncoder().encode(options.body))}`,
    output,
    verdicts,
    payloadClass: answer.classification,
    ...(options.proposalId ? { id: options.proposalId } : {}),
  });

  const route: RouteLine = {
    provider: options.provider,
    model: options.model,
    payloadClass: answer.classification,
    bytes: answer.bytes,
  };
  options.ledger.recordSpend(month, Math.ceil(options.body.length / 4) + Math.ceil(output.length / 4));
  return { proposal, route, line: renderRoute(route) };
}
