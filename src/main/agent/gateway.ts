/**
 * The model gateway: one interface, three shapes, and every failure turned into a sentence.
 *
 * `complete(messages, tools, options)` returns `{text, toolCalls, usage}`, and `streamComplete` does
 * the same while handing back text as it arrives. Which provider answers is configuration. Nothing
 * above this file knows whether the model is on a hosted endpoint or on this machine.
 *
 * Five properties this file exists to guarantee, each of which is a way an agent bricks a product:
 *
 * 1. **A hanging provider does not hang the application.** Every request has a deadline, a stream has
 *    an idle deadline, and a deadline that passes is a refusal rather than a promise that never lands.
 * 2. **A refusal is a sentence a loop can act on.** A 401, a 429, a malformed tool call and a stream
 *    that dies mid-flight each come back with words that name what happened and what to do next —
 *    never a stack trace, never a blank pane.
 * 3. **A retry is bounded and visible.** A 429 or a 5xx is retried a fixed number of times with a
 *    backoff, and the count comes back in the result so the panel can say "3 requests".
 * 4. **Nothing unpriced is counted as free.** A hosted model with no configured rate reports an
 *    unknown cost; a model on this machine reports zero because it is zero.
 * 5. **The key is used and forgotten.** It reaches one header, through `egress.ts`, and appears in no
 *    returned value, no refusal and no ledger row.
 */
import type {
  AgentMessage,
  AgentRefusalCode,
  AgentRefusalView,
  AgentTool,
  AgentToolCall,
  CompleteOptions,
  CompleteResult,
  Money,
  ProviderKind,
  ProviderSelection,
  SessionMeter,
  Usage,
} from '../../shared/agent.ts';
import {
  EMPTY_METER,
  PROVIDER_KEY_ENV,
  PROVIDER_LABELS,
  costOf,
  endpointRefusal,
  freeMoney,
  keyFromEnvironment,
  meterWith,
} from '../../shared/agent.ts';
import { CLASS_ORDER, type PayloadClass } from '../../shared/ai.ts';
import { EgressRefusal, TransmitFailure, transmit, transmitStream, type TransmitRequest } from '../ai/egress.ts';
import type { Ledger } from '../ai/ledger.ts';
import { buildAnthropicRequest, AnthropicStream, readAnthropicReply } from './wire/anthropic.ts';
import { buildOpenAiRequest, OpenAiStream, readOpenAiReply } from './wire/openai.ts';
import { buildOllamaRequest, OllamaStream, readOllamaReply } from './wire/ollama.ts';
import { MalformedToolCall, ProviderError, StreamBroken, type WireRequest, type WireReply } from './wire/common.ts';
import { readProviderKey } from './keys.ts';

/** A turn that ended without an answer, with the sentence the pane prints and a loop can use. */
export class AgentRefusal extends Error {
  readonly code: AgentRefusalCode;
  readonly sentence: string;
  readonly tool?: string;
  readonly retryAfterMs?: number;
  readonly partial?: string;
  constructor(view: AgentRefusalView) {
    super(view.sentence);
    this.code = view.code;
    this.sentence = view.sentence;
    if (view.tool !== undefined) this.tool = view.tool;
    if (view.retryAfterMs !== undefined) this.retryAfterMs = view.retryAfterMs;
    if (view.partial !== undefined) this.partial = view.partial;
    this.name = 'AgentRefusal';
  }

  view(): AgentRefusalView {
    return {
      code: this.code,
      sentence: this.sentence,
      ...(this.tool === undefined ? {} : { tool: this.tool }),
      ...(this.retryAfterMs === undefined ? {} : { retryAfterMs: this.retryAfterMs }),
      ...(this.partial === undefined ? {} : { partial: this.partial }),
    };
  }
}

export interface GatewayDeps {
  readonly ledger: Ledger;
  /** Injected so a test never touches the keychain, and so the default stays the one store. */
  readonly readSecret?: (kind: ProviderKind) => Promise<string | null>;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
}

export interface TurnOptions extends CompleteOptions {
  readonly provider: ProviderSelection;
  readonly messages: readonly AgentMessage[];
  readonly tools?: readonly AgentTool[];
  /**
   * The highest class this profile will send. The agent's medium is prose, so this is `raw` unless a
   * person lowered it; the ledger records the class of every turn either way.
   */
  readonly ceiling: PayloadClass;
  /** Where the key is stored, in the words the refusal names. */
  readonly storage?: string;
  /** Tokens this session may spend before the gateway refuses, or null for no cap. */
  readonly sessionTokenCap?: number | null;
}

let session: SessionMeter = { ...EMPTY_METER, startedAt: new Date().toISOString() };

export function sessionMeter(): SessionMeter {
  return session;
}

/** A test starts a fresh session; the application never calls this. */
export function resetSession(): void {
  session = { ...EMPTY_METER, startedAt: new Date().toISOString() };
}

const BACKOFF_MS = [250, 750, 2_000];

function wireFor(options: TurnOptions, stream: boolean): WireRequest {
  const tools = options.tools ?? [];
  if (options.provider.kind === 'anthropic') return buildAnthropicRequest(options.provider, options.messages, tools, options, stream);
  if (options.provider.kind === 'local' && (options.provider.localShape ?? 'ollama') === 'ollama') {
    return buildOllamaRequest(options.provider, options.messages, tools, options, stream);
  }
  return buildOpenAiRequest(options.provider, options.messages, tools, options, stream);
}

function readReply(provider: ProviderSelection, body: string, payload: unknown): WireReply {
  if (provider.kind === 'anthropic') return readAnthropicReply(payload, body);
  if (provider.kind === 'local' && (provider.localShape ?? 'ollama') === 'ollama') return readOllamaReply(payload, body);
  return readOpenAiReply(payload, body);
}

function streamOf(
  provider: ProviderSelection,
  body: string,
  onThinking: (delta: string) => void,
): AnthropicStream | OpenAiStream | OllamaStream {
  if (provider.kind === 'anthropic') return new AnthropicStream(body);
  if (provider.kind === 'local' && (provider.localShape ?? 'ollama') === 'ollama') return new OllamaStream(body, onThinking);
  return new OpenAiStream(body);
}

/** The provider's own words, cut to a sentence, because a refusal is read by a person. */
function complaintOf(body: string): string {
  const text = body.trim();
  if (text === '') return 'it sent no explanation';
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const error = parsed['error'];
    const message =
      typeof error === 'string' ? error : typeof (error as { message?: unknown } | undefined)?.message === 'string' ? String((error as { message: unknown }).message) : undefined;
    if (message !== undefined) return message.slice(0, 300);
  } catch {
    /** Not JSON: the first line of whatever it sent is the most useful thing it said. */
  }
  return text.split('\n')[0]!.slice(0, 300);
}

function pricedCost(provider: ProviderSelection, usage: Usage): Money {
  /** A model on this machine costs nothing, and that is a fact rather than an absence of a price. */
  if (provider.kind === 'local') return freeMoney();
  return costOf(usage, provider.price, provider.model);
}

/**
 * Where this provider's key lives, in the words a refusal can use.
 *
 * A hosted provider's key is in a store a person can replace. One whose key is environment-only has
 * no store at all, and telling somebody to replace a key "in the key store" when the build reads a
 * variable would send them looking for a file that does not exist.
 */
export function keyPlace(provider: ProviderSelection, storage: string): string {
  if (keyFromEnvironment(provider.kind)) {
    return `${PROVIDER_KEY_ENV[provider.kind].join(' or ')} in this process’s environment`;
  }
  return storage;
}

/**
 * A provider's own name, so a refusal says who refused.
 *
 * Three providers can be configured in a person's week, and "the provider" alone leaves them
 * guessing which one. The product name is what the pane shows, so it is what a sentence uses.
 */
function nameOf(provider: ProviderSelection): string {
  return PROVIDER_LABELS[provider.kind];
}

function refusalForStatus(
  status: number,
  body: string,
  attempts: number,
  retryAfterMs: number | null,
  storage: string,
  model: string,
  provider: string,
): AgentRefusal {
  const said = complaintOf(body);
  if (status === 401 || status === 403) {
    return new AgentRefusal({
      code: 'unauthorized',
      sentence: `${provider} refused the key (HTTP ${String(status)}: ${said}). The key in ${storage} may be revoked or belong to another account; replace it and the next turn will use the new one.`,
    });
  }
  if (status === 429) {
    const wait =
      retryAfterMs === null
        ? 'it named no wait'
        : `it asked for ${String(Math.round(retryAfterMs / 1000))} s before the next request`;
    return new AgentRefusal({
      code: 'rate-limited',
      sentence: `${provider} is rate limiting this key after ${String(attempts)} ${attempts === 1 ? 'request' : 'requests'}: ${said}, and ${wait}. Waiting is the only request that does not make it worse.`,
      ...(retryAfterMs === null ? {} : { retryAfterMs }),
    });
  }
  if (status >= 500) {
    return new AgentRefusal({
      code: 'unreachable',
      sentence: `${provider} could not answer (HTTP ${String(status)} after ${String(attempts)} ${attempts === 1 ? 'request' : 'requests'}): ${said}. The turn was refused rather than retried further.`,
    });
  }
  return new AgentRefusal({
    code: 'bad-request',
    sentence: `${provider} refused the request (HTTP ${String(status)}): ${said}. Nothing about the key or this machine is wrong; the request named something ${model} does not accept.`,
  });
}

function malformedRefusal(error: MalformedToolCall): AgentRefusal {
  return new AgentRefusal({
    code: 'malformed-tool-call',
    sentence: `the model asked to call "${error.tool}" and ${error.message}, so the call was refused. Sending that sentence back as the next message is what lets it try again.`,
    tool: error.tool,
  });
}

/**
 * A model served on this Mac (Ollama or LM Studio on a loopback address) is not egress: the prompt never
 * leaves the machine, so the outbound ceiling that protects a project from a hosted model does not stop
 * it. It still never carries a secret: the ceiling rises to raw and no further (7 Dec 2026).
 */
export function effectiveCeiling(provider: { readonly kind: string; readonly baseUrl: string }, ceiling: PayloadClass): PayloadClass {
  if (provider.kind !== 'local') return ceiling;
  let host = '';
  try {
    host = new URL(provider.baseUrl).hostname;
  } catch {
    return ceiling;
  }
  const loopback = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  if (!loopback) return ceiling;
  return CLASS_ORDER.indexOf(ceiling) >= CLASS_ORDER.indexOf('raw') ? ceiling : 'raw';
}

function transmitRequestOf(options: TurnOptions, wire: WireRequest, deps: GatewayDeps): TransmitRequest {
  const policy = {
    ceiling: effectiveCeiling(options.provider, options.ceiling),
    providers: [options.provider.kind],
    model: options.provider.model,
    baseUrl: options.provider.baseUrl,
    dailyTokens: 0,
  };
  return {
    url: wire.url,
    body: wire.body,
    headers: wire.headers,
    ...(wire.auth === undefined ? {} : { auth: wire.auth }),
    /** Resolved after the gate, so a refused payload never reads a key. */
    resolveSecret: () => secretFor(options, deps),
    policy,
    provider: options.provider.kind,
    model: options.provider.model,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  };
}

/**
 * A key goes to https, or it goes to this machine. Checked before the key is read, so a plaintext
 * address cannot even cause a keychain prompt — the refusal happens on the address alone.
 */
function assertEndpoint(provider: ProviderSelection): void {
  const refusal = endpointRefusal(provider.baseUrl);
  if (refusal !== null) throw new AgentRefusal({ code: 'insecure-endpoint', sentence: refusal });
}

/** The key, or the refusal that says there isn't one and where it would go. */
async function secretFor(options: TurnOptions, deps: GatewayDeps): Promise<string | null> {
  const secret = await (deps.readSecret ?? readProviderKey)(options.provider.kind);
  if (secret !== null && secret.trim() !== '') return secret;
  if (options.provider.kind === 'local') return null;
  const place = keyPlace(options.provider, options.storage ?? 'this machine’s key store');
  throw new AgentRefusal({
    code: 'no-key',
    sentence: keyFromEnvironment(options.provider.kind)
      ? `${nameOf(options.provider)} has no key: ${place} is empty, and there is no field for it in the pane because this build reads it where it is used. Set it and start Kepler from that shell.`
      : `${nameOf(options.provider)} (${options.provider.model}) has no key in ${place}. Add it in the operations pane, or point Kepler at a model on this machine, which needs none.`,
  });
}

/** A cap is enforced before a request is built, so a refused turn costs nothing at all. */
function assertBudget(options: TurnOptions): void {
  const cap = options.sessionTokenCap ?? null;
  if (cap === null) return;
  const spent = session.inputTokens + session.outputTokens;
  if (spent < cap) return;
  throw new AgentRefusal({
    code: 'budget',
    sentence: `this session has spent ${String(spent)} tokens against a cap of ${String(cap)}, so no request was made. Raise the cap in the operations pane, or restart Kepler to start a new session's count.`,
  });
}

function finish(provider: ProviderSelection, reply: WireReply, started: number, attempts: number): CompleteResult {
  const cost = pricedCost(provider, reply.usage);
  session = meterWith(session, reply.usage, cost);
  return {
    text: reply.text,
    toolCalls: reply.toolCalls,
    usage: reply.usage,
    stopReason: reply.stopReason,
    provider,
    cost,
    ms: Date.now() - started,
    attempts,
    ...(reply.thinking === undefined ? {} : { thinking: reply.thinking }),
    ...(reply.unread === undefined ? {} : { unread: reply.unread }),
  };
}

function recordSpend(deps: GatewayDeps, usage: Usage): void {
  const tokens = usage.inputTokens + usage.outputTokens;
  if (tokens > 0) deps.ledger.recordSpend(new Date().toISOString().slice(0, 7), tokens);
}

/** One turn, answered or refused. Never throws anything but an `AgentRefusal`. */
export async function complete(options: TurnOptions, deps: GatewayDeps): Promise<CompleteResult> {
  assertBudget(options);
  assertEndpoint(options.provider);
  const started = Date.now();
  const wire = wireFor(options, false);
  const request = transmitRequestOf(options, wire, deps);
  const retries = Math.max(0, options.retries ?? 2);
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  for (let attempt = 1; attempt <= retries + 1; attempt += 1) {
    let answer;
    try {
      answer = await transmit(request, deps.ledger);
    } catch (error) {
      if (error instanceof EgressRefusal) {
        throw new AgentRefusal({
          code: error.code === 'above-ceiling' ? 'above-ceiling' : 'unreachable',
          sentence:
            error.code === 'above-ceiling'
              ? `${error.message}. Lower the ceiling in the operations pane only if you mean to send prose; nothing was sent this turn.`
              : `the request could not be made: ${error.message}`,
        });
      }
      if (error instanceof TransmitFailure) {
        if (error.code === 'timeout') {
          throw new AgentRefusal({
            code: 'timeout',
            sentence: `${error.message}. The turn was abandoned and not repeated, because a provider that hangs is not a provider that is slow: the pane stays responsive and nothing is left waiting.`,
          });
        }
        throw new AgentRefusal({
          code: 'unreachable',
          sentence: `nothing answered at ${options.provider.baseUrl}: ${error.message}. For a model on this machine that usually means the server is not running; for a hosted endpoint it is the network.`,
        });
      }
      throw error;
    }

    if (answer.status >= 200 && answer.status < 300) {
      let payload: unknown;
      try {
        payload = JSON.parse(answer.body) as unknown;
      } catch {
        throw new AgentRefusal({
          code: 'bad-request',
          sentence: `the provider answered 200 with a body that is not JSON, so there is no answer to read. Its first line was "${answer.body.slice(0, 120)}".`,
        });
      }
      try {
        const reply = readReply(options.provider, answer.body, payload);
        recordSpend(deps, reply.usage);
        return finish(options.provider, reply, started, attempt);
      } catch (error) {
        if (error instanceof MalformedToolCall) throw malformedRefusal(error);
        if (error instanceof ProviderError) {
          throw new AgentRefusal({
            code: 'bad-request',
            sentence: `the provider answered 200 and then reported an error: ${error.message}. The turn was refused rather than read as an answer.`,
          });
        }
        throw error;
      }
    }

    const retryable = answer.status === 429 || answer.status >= 500;
    if (retryable && attempt <= retries) {
      const wait = BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)] ?? 250;
      await sleep(wait);
      continue;
    }
    throw refusalForStatus(
      answer.status,
      answer.body,
      attempt,
      answer.retryAfterMs,
      keyPlace(options.provider, options.storage ?? 'this machine’s key store'),
      options.provider.model,
      nameOf(options.provider),
    );
  }
  /** The loop always returns or throws above; this line exists only so the function has no fall-through. */
  throw new AgentRefusal({
    code: 'unreachable',
    sentence: 'the request loop ended without an answer or a refusal, which is a defect in the gateway rather than a fact about the provider',
  });
}

/**
 * The streaming variant: the same interface, with text handed to `onText` as it arrives.
 *
 * A stream that stops mid-flight is refused with what arrived attached, because a partial answer that
 * is returned as a complete one is the failure mode this method exists to prevent.
 */
export async function streamComplete(
  options: TurnOptions,
  deps: GatewayDeps,
  onText: (delta: string) => void,
  onThinking: (delta: string) => void = () => undefined,
): Promise<CompleteResult> {
  assertBudget(options);
  assertEndpoint(options.provider);
  const started = Date.now();
  const wire = wireFor(options, true);
  const request = transmitRequestOf(options, wire, deps);
  const retries = Math.max(0, options.retries ?? 2);
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  for (let attempt = 1; attempt <= retries + 1; attempt += 1) {
    let opened;
    try {
      opened = await transmitStream(request, deps.ledger);
    } catch (error) {
      if (error instanceof TransmitFailure) {
        throw new AgentRefusal({
          code: error.code === 'timeout' ? 'timeout' : 'unreachable',
          sentence:
            error.code === 'timeout'
              ? `${error.message}. The turn was abandoned and not repeated, because a provider that hangs is not a provider that is slow.`
              : `nothing answered at ${options.provider.baseUrl}: ${error.message}.`,
        });
      }
      if (error instanceof EgressRefusal) {
        throw new AgentRefusal({
          code: error.code === 'above-ceiling' ? 'above-ceiling' : 'unreachable',
          sentence: error.message,
        });
      }
      throw error;
    }
    /** A stream is the long one: a stop closes the connection rather than letting it run on. */
    options.signal?.addEventListener('abort', () => opened?.abort(), { once: true });

    if (opened.response.status < 200 || opened.response.status >= 300) {
      const body = await opened.response.text().catch(() => '');
      const retryable = opened.response.status === 429 || opened.response.status >= 500;
      if (retryable && attempt <= retries) {
        await sleep(BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)] ?? 250);
        continue;
      }
      const retryAfter = opened.response.headers.get('retry-after');
      const retryAfterMs = retryAfter === null ? null : Number.isFinite(Number(retryAfter)) ? Number(retryAfter) * 1000 : null;
      throw refusalForStatus(
        opened.response.status,
        body,
        attempt,
        retryAfterMs,
        keyPlace(options.provider, options.storage ?? 'this machine’s key store'),
        options.provider.model,
        nameOf(options.provider),
      );
    }

    const assembler = streamOf(options.provider, wire.body, onThinking);
    const reader = opened.response.body?.getReader() ?? null;
    const idleMs = options.timeoutMs ?? 60_000;
    const decoder = new TextDecoder();
    let idle: ReturnType<typeof setTimeout> | null = null;
    let stalled = false;
    const armIdle = (): void => {
      if (idle !== null) clearTimeout(idle);
      idle = setTimeout(() => {
        stalled = true;
        opened.abort();
      }, idleMs);
    };

    try {
      armIdle();
      if (reader !== null) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value !== undefined) {
            const delta = assembler.push(decoder.decode(value, { stream: true }));
            if (delta !== '') onText(delta);
          }
          armIdle();
        }
      }
      const reply = assembler.finish();
      recordSpend(deps, reply.usage);
      return finish(options.provider, reply, started, attempt);
    } catch (error) {
      if (stalled) {
        throw new AgentRefusal({
          code: 'timeout',
          sentence: `${String(Math.round(idleMs / 1000))} s passed with no token from the provider, so the stream was abandoned after ${String(assembler.text.length)} characters. What arrived is kept and the turn is refused, because a half answer read as a whole one is worse than no answer.`,
          partial: assembler.text,
        });
      }
      if (error instanceof StreamBroken) {
        throw new AgentRefusal({
          code: 'stream-broken',
          sentence: `${error.message}, after ${String(assembler.text.length)} characters. What arrived is kept and the turn is refused, so nothing downstream treats a partial answer as one.`,
          partial: assembler.text,
        });
      }
      if (error instanceof MalformedToolCall) throw malformedRefusal(error);
      if (error instanceof ProviderError) {
        throw new AgentRefusal({
          code: 'bad-request',
          sentence: `the provider reported an error mid-stream: ${error.message}.`,
          partial: assembler.text,
        });
      }
      throw error;
    } finally {
      if (idle !== null) clearTimeout(idle);
      reader?.releaseLock();
    }
  }
  throw new AgentRefusal({
    code: 'unreachable',
    sentence: 'the request loop ended without an answer or a refusal, which is a defect in the gateway rather than a fact about the provider',
  });
}

export type { AgentToolCall };
