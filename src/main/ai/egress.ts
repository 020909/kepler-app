/**
 * The egress gate. The only module in Kepler that opens a socket.
 *
 * Every outbound payload is classified, compared against the profile's ceiling, and either refused
 * or sent. A refusal is recorded as an attempt with its class and its byte count, so a rejected
 * payload is still visible in the receipt: a gate that hides its refusals cannot be audited, and a
 * silent downgrade is a payload the engineer thinks they sent.
 *
 * `tests/ai-sockets.test.ts` fails the build if any other file in the product opens a socket, which
 * is what makes this sentence mean something. The agent's three provider shapes all come through
 * here: a provider adapter builds a URL and a body, and this module decides whether it may leave.
 *
 * Four things are structural rather than documented:
 *
 * - **The key is never in a message.** Headers are built by `auth(secret)` and are never included in
 *   a refusal, a ledger row or a returned body; the body is also scrubbed of the secret before it is
 *   handed back, because some providers quote the credential they rejected.
 * - **A hanging provider does not hang the application.** Every request carries a deadline, and a
 *   request that outlives it is a `TransmitFailure` of kind `timeout` rather than a promise that
 *   never settles.
 * - **A refusal above the ceiling happens before the key is read**, so a payload the profile does
 *   not permit cannot even cause a keychain prompt.
 * - **Nothing is retried here.** A retry is a policy decision with a backoff and a count, and it is
 *   the caller's; the gate sends one request and records it.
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
  /** The provider's own status, when it answered with one. Never a header. */
  readonly status?: number;
  constructor(code: EgressRefusal['code'], message: string, row: EgressRow | null = null, status?: number) {
    super(message);
    this.code = code;
    this.row = row;
    if (status !== undefined) this.status = status;
    this.name = 'EgressRefusal';
  }
}

/** A request that never became an answer. Distinguished from a provider's refusal by the caller. */
export class TransmitFailure extends Error {
  readonly code: 'timeout' | 'network';
  readonly timeoutMs: number | null;
  constructor(code: TransmitFailure['code'], message: string, timeoutMs: number | null = null) {
    super(message);
    this.code = code;
    this.timeoutMs = timeoutMs;
    this.name = 'TransmitFailure';
  }
}

export const DEFAULT_TIMEOUT_MS = 60_000;

function destinationOf(baseUrl: string | null, provider: string): string {
  const candidate = baseUrl ?? `https://api.${provider}.com`;
  return hostOf(candidate);
}

/** The host of a URL, or the text itself when it is not one. Never throws on a bad address. */
function hostOf(candidate: string): string {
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

/** Removes every occurrence of the secret from text a caller might render or record. */
export function redactSecret(text: string, secret: string | null | undefined): string {
  if (secret === null || secret === undefined || secret === '') return text;
  return text.split(secret).join('[redacted]');
}

export interface TransmitRequest {
  /** The absolute URL, already built by a provider adapter. */
  readonly url: string;
  readonly body: string;
  /** Headers that carry no secret. A secret never travels in this bag. */
  readonly headers: Record<string, string>;
  /** Builds the header that carries the secret; called only after the gate has passed. */
  readonly auth?: (secret: string) => Record<string, string>;
  readonly secret?: string | null;
  /**
   * Resolves the secret **after** the gate has run, so a payload this profile refuses cannot cause a
   * keychain read — a refusal above the ceiling must not even prompt for the key.
   */
  readonly resolveSecret?: () => Promise<string | null>;
  readonly policy: ProjectPolicy;
  readonly provider: string;
  readonly model: string;
  readonly proposalId?: string | null;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  readonly accept?: string;
}

export interface Transmitted {
  readonly status: number;
  /** The provider's body, with any echo of the secret removed. */
  readonly body: string;
  readonly contentType: string | null;
  readonly ms: number;
  readonly row: EgressRow;
  /** How long the provider asked us to wait, when it said so on a 429. Never a guess. */
  readonly retryAfterMs: number | null;
}

/** `retry-after` in seconds or as an HTTP date, both of which providers actually send. */
export function retryAfterOf(response: Response): number | null {
  const raw = response.headers.get('retry-after');
  if (raw === null) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const when = Date.parse(raw);
  return Number.isFinite(when) ? Math.max(0, when - Date.now()) : null;
}

interface Prepared {
  readonly headers: Record<string, string>;
  readonly row: EgressRow;
  readonly classification: PayloadClass;
  readonly bytes: number;
  readonly secret: string | null;
}

/**
 * The gate itself: classify, compare with the ceiling, record the attempt, and build the headers
 * once it has passed. A refusal above the ceiling throws here, before anything is sent.
 */
async function prepare(request: TransmitRequest, ledger: Ledger): Promise<Prepared> {
  const classification = classifyPayload(request.body);
  const bytes = Buffer.byteLength(request.body, 'utf8');
  const destination = hostOf(request.url);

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
      `this payload is ${classification.classification} and this profile permits ${request.policy.ceiling}, so it was refused rather than downgraded`,
      row,
    );
  }

  const secret = request.resolveSecret === undefined ? (request.secret ?? null) : await request.resolveSecret();
  const authHeaders = secret === null || request.auth === undefined ? {} : request.auth(secret);
  const headers: Record<string, string> = { 'content-type': 'application/json', ...request.headers, ...authHeaders };
  if (request.accept !== undefined) headers['accept'] = request.accept;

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
  return { headers, row, classification: classification.classification, bytes, secret };
}

function contentTypeOf(response: Response): string | null {
  return response.headers.get('content-type');
}

/** The deadline as a rejection, so a caller can tell a hung provider from a slow one. */
function withDeadline<T>(work: (signal: AbortSignal) => Promise<T>, timeoutMs: number, signal?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('deadline')), timeoutMs);
  const combined = signal === undefined ? controller.signal : AbortSignal.any([controller.signal, signal]);
  return work(combined)
    .catch((error: unknown) => {
      if (controller.signal.aborted && !(signal?.aborted ?? false)) {
        throw new TransmitFailure(
          'timeout',
          `the provider did not answer in ${String(Math.round(timeoutMs / 1000))} s`,
          timeoutMs,
        );
      }
      if (error instanceof TransmitFailure || error instanceof EgressRefusal) throw error;
      throw new TransmitFailure('network', String((error as Error).message ?? error));
    })
    .finally(() => clearTimeout(timer));
}

/**
 * One request, gated and bounded. Answers with the status and the body even when the status is a
 * refusal, because the caller needs the provider's own words to build its sentence. A status that is
 * not ok is still an answer: only a request that never completed is a failure.
 */
export async function transmit(request: TransmitRequest, ledger: Ledger): Promise<Transmitted> {
  const prepared = await prepare(request, ledger);
  const started = Date.now();
  const response = await withDeadline(
    (signal) =>
      fetch(request.url, {
        method: 'POST',
        headers: prepared.headers,
        body: request.body,
        signal,
      }),
    request.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    request.signal,
  );
  const body = redactSecret(await response.text(), prepared.secret);
  return {
    status: response.status,
    body,
    contentType: contentTypeOf(response),
    ms: Date.now() - started,
    row: prepared.row,
    retryAfterMs: retryAfterOf(response),
  };
}

export interface StreamedTransmit {
  readonly response: Response;
  readonly row: EgressRow;
  readonly contentType: string | null;
  /** Aborts an in-flight stream, so a caller's idle deadline can end it. */
  readonly abort: () => void;
}

/**
 * The streaming shape of the same request. The deadline here bounds the **wait for headers**; the
 * body is read by the caller, which owns the idle deadline for a stream that stops mid-flight.
 */
export async function transmitStream(request: TransmitRequest, ledger: Ledger): Promise<StreamedTransmit> {
  const prepared = await prepare(request, ledger);
  const controller = new AbortController();
  const response = await withDeadline(
    (signal) =>
      fetch(request.url, {
        method: 'POST',
        headers: prepared.headers,
        body: request.body,
        signal,
      }),
    request.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    AbortSignal.any([controller.signal, ...(request.signal === undefined ? [] : [request.signal])]),
  );
  return {
    response,
    row: prepared.row,
    contentType: contentTypeOf(response),
    abort: () => controller.abort(),
  };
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

  const answer = await transmit(
    {
      url,
      body: request.body,
      headers: {},
      auth: (secret) => ({ authorization: `Bearer ${secret}` }),
      secret: key,
      policy: request.policy,
      provider: request.provider,
      model: request.model,
      proposalId: request.proposalId ?? null,
    },
    ledger,
  ).catch((error: unknown) => {
    if (error instanceof TransmitFailure) {
      throw new EgressRefusal('provider-failed', `the provider did not answer: ${error.message}`);
    }
    throw error;
  });

  if (answer.status < 200 || answer.status >= 300) {
    throw new EgressRefusal('provider-failed', `the provider answered ${String(answer.status)}`, answer.row, answer.status);
  }
  let payload: unknown = null;
  try {
    payload = JSON.parse(answer.body) as unknown;
  } catch {
    payload = null;
  }
  return {
    sent: true,
    classification: answer.row.classification,
    bytes: answer.row.bytes,
    row: answer.row,
    text: assistantText(payload),
    refusal: null,
  };
}
