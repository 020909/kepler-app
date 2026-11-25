/**
 * The egress gate. The only module in Kepler that opens a socket for inference.
 *
 * Every outbound payload is classified, compared against the project's ceiling, and
 * either refused or sent. A refusal is recorded as an attempt with its class and its
 * byte count, so a rejected payload is still visible in the receipt: a gate that hides
 * its refusals cannot be audited, and a silent downgrade is a payload the engineer
 * thinks they sent.
 *
 * `tests/ai-sockets.test.ts` fails the build if any other file in the product opens
 * a socket, which is what makes this sentence mean something.
 */
import type { EgressRow, PayloadClass, ProjectPolicy } from '../../shared/ai.ts';
import { readKey } from './keychain.ts';
import { classifyPayload, allowed } from './classify.ts';
import type { Ledger } from './ledger.ts';

export interface EgressRequest {
  readonly provider: string;
  readonly model: string;
  readonly baseUrl: string | null;
  readonly account: string;
  /** The whole outbound body, already serialised. It is what gets classified. */
  readonly body: string;
  readonly policy: ProjectPolicy;
  readonly proposalId?: string | null;
  /**
   * Where the secret comes from. The default is the OS keychain, and it is injected
   * only so a test can prove the key never reaches an artefact on a machine that has
   * no keychain, which is every CI runner we have.
   */
  readonly readSecret?: (account: string) => Promise<string>;
}

export interface EgressAnswer {
  readonly sent: boolean;
  readonly classification: PayloadClass;
  readonly bytes: number;
  readonly row: EgressRow;
  readonly text: string | null;
  readonly refusal: string | null;
}

export class EgressRefusal extends Error {
  readonly code: 'above-ceiling' | 'no-key' | 'provider-failed';
  readonly row: EgressRow | null;
  constructor(code: EgressRefusal['code'], message: string, row: EgressRow | null = null) {
    super(message);
    this.code = code;
    this.row = row;
    this.name = 'EgressRefusal';
  }
}

function destinationOf(baseUrl: string | null, provider: string): string {
  const candidate = baseUrl ?? `https://api.${provider}.com`;
  try {
    return new URL(candidate).host;
  } catch {
    return candidate;
  }
}

/** Extracts the assistant text from an OpenAI-compatible answer, and never the raw body. */
export function assistantText(payload: unknown): string {
  const choices = (payload as { choices?: { message?: { content?: unknown } }[] })?.choices;
  const content = choices?.[0]?.message?.content;
  return typeof content === 'string' ? content : '';
}

export async function send(request: EgressRequest, ledger: Ledger): Promise<EgressAnswer> {
  const classification = classifyPayload(request.body);
  const bytes = Buffer.byteLength(request.body, 'utf8');
  const destination = destinationOf(request.baseUrl, request.provider);

  if (!allowed(classification.classification, request.policy.ceiling)) {
    const row = ledger.recordEgress({
      proposalId: request.proposalId ?? null,
      provider: request.provider,
      model: request.model,
      destination,
      classification: classification.classification,
      bytes,
      sent: false,
      refused: 'above-ceiling',
    });
    throw new EgressRefusal(
      'above-ceiling',
      `this payload is ${classification.classification} and this project permits ${request.policy.ceiling}, so it was refused rather than downgraded`,
      row,
    );
  }

  const url = `${(request.baseUrl ?? `https://api.${request.provider}.com`).replace(/\/$/, '')}/v1/chat/completions`;
  let key: string;
  try {
    key = await (request.readSecret ?? readKey)(request.account);
  } catch (error) {
    const row = ledger.recordEgress({
      proposalId: request.proposalId ?? null,
      provider: request.provider,
      model: request.model,
      destination,
      classification: classification.classification,
      bytes,
      sent: false,
      refused: 'no-key',
    });
    throw new EgressRefusal('no-key', (error as Error).message, row);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: request.body,
    });
  } catch (error) {
    const row = ledger.recordEgress({
      proposalId: request.proposalId ?? null,
      provider: request.provider,
      model: request.model,
      destination,
      classification: classification.classification,
      bytes,
      sent: true,
      refused: null,
    });
    throw new EgressRefusal('provider-failed', `the provider did not answer: ${(error as Error).message}`, row);
  }

  const row = ledger.recordEgress({
    proposalId: request.proposalId ?? null,
    provider: request.provider,
    model: request.model,
    destination,
    classification: classification.classification,
    bytes,
    sent: true,
    refused: null,
  });
  if (!response.ok) {
    throw new EgressRefusal('provider-failed', `the provider answered ${response.status}`, row);
  }
  const payload = (await response.json()) as unknown;
  return {
    sent: true,
    classification: classification.classification,
    bytes,
    row,
    text: assistantText(payload),
    refusal: null,
  };
}
