/**
 * What the three wire shapes have in common: one request to build, one answer to read, and the
 * errors a bad answer produces.
 *
 * A tool call is the one place a provider can produce something a loop cannot act on: arguments that
 * are not JSON, a call with no name, two calls with the id. Each of those becomes a named error with
 * the raw text in it, because the sentence a person reads when it happens has to say which tool the
 * model asked for and what it actually sent — that sentence is the next message the loop sends back.
 */
import type { AgentToolCall, StopReason, Usage } from '../../../shared/agent.ts';
import { estimateTokens } from '../../../shared/agent.ts';

export interface WireRequest {
  readonly url: string;
  readonly body: string;
  /** Headers that carry no secret. */
  readonly headers: Record<string, string>;
  /** Builds the header that carries the secret, called only after the gate has passed. */
  readonly auth?: (secret: string) => Record<string, string>;
}

export interface WireReply {
  readonly text: string;
  readonly toolCalls: readonly AgentToolCall[];
  readonly usage: Usage;
  readonly stopReason: StopReason;
  /**
   * What the model wrote while it was thinking, when the provider separates the two.
   *
   * A thinking model can spend minutes here and then answer in one sentence. Dropping it leaves a
   * pane that shows nothing for the whole of that time, which is indistinguishable from a hang — and
   * a hang is the one thing a person watching cannot diagnose from a blank box.
   */
  readonly thinking?: string;
  /**
   * Fields the provider filled in that this adapter does not understand, by name.
   *
   * A non-empty field nobody read is a payload that went somewhere and was discarded. Reading the
   * known shapes and ignoring the rest would hide the next one of those behind an empty answer, so
   * the names travel with the reply and land in the record.
   */
  readonly unread?: readonly string[];
}

/** The model asked for a tool in a shape nothing can execute. */
export class MalformedToolCall extends Error {
  readonly tool: string;
  readonly raw: string;
  constructor(tool: string, raw: string, why: string) {
    super(why);
    this.tool = tool;
    this.raw = raw;
    this.name = 'MalformedToolCall';
  }
}

/** The provider answered with its own error, in its own words. */
export class ProviderError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null = null) {
    super(message);
    this.status = status;
    this.name = 'ProviderError';
  }
}

/** The stream stopped before the provider said it was finished. */
export class StreamBroken extends Error {
  readonly received: number;
  constructor(message: string, received: number) {
    super(message);
    this.received = received;
    this.name = 'StreamBroken';
  }
}

/** Turns arguments the model sent into the one form the interface holds, refusing anything unreadable. */
export function toolCallOf(id: string | null, name: string | null, raw: string): AgentToolCall {
  const called = (name ?? '').trim();
  if (called === '') throw new MalformedToolCall('(no name)', raw, 'a tool call arrived with no name, so there is nothing to run');
  const text = raw.trim() === '' ? '{}' : raw.trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new MalformedToolCall(called, text, `the arguments are not JSON: ${text.slice(0, 160)}`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new MalformedToolCall(called, text, 'the arguments are not a JSON object');
  }
  return { id: id ?? `call_${called}`, name: called, arguments: JSON.stringify(parsed) };
}

/** Usage the provider reported, or an estimate that says it is one. */
export function usageOf(
  inputTokens: unknown,
  outputTokens: unknown,
  cacheReadTokens: unknown,
  prompt: string,
  answer: string,
): Usage {
  const input = typeof inputTokens === 'number' && Number.isFinite(inputTokens) ? inputTokens : null;
  const output = typeof outputTokens === 'number' && Number.isFinite(outputTokens) ? outputTokens : null;
  const cache = typeof cacheReadTokens === 'number' && Number.isFinite(cacheReadTokens) ? cacheReadTokens : null;
  if (input !== null && output !== null) {
    return { inputTokens: input, outputTokens: output, cacheReadTokens: cache, estimated: false };
  }
  return {
    inputTokens: estimateTokens(prompt),
    outputTokens: estimateTokens(answer),
    cacheReadTokens: null,
    estimated: true,
  };
}

export function stopReasonOf(value: unknown): StopReason {
  const reason = typeof value === 'string' ? value : '';
  if (reason === 'tool_use' || reason === 'tool_calls' || reason === 'function_call') return 'tool-use';
  if (reason === 'max_tokens' || reason === 'length') return 'length';
  if (reason === 'end_turn' || reason === 'stop' || reason === 'stop_sequence' || reason === '') return 'end';
  return 'other';
}

/** The prompt, flattened, so an estimate is computed over what was actually sent. */
export function promptText(body: string): string {
  try {
    const parsed = JSON.parse(body) as { messages?: { content?: unknown }[]; system?: unknown; prompt?: unknown };
    const parts = (parsed.messages ?? []).map((message) => (typeof message.content === 'string' ? message.content : ''));
    if (typeof parsed.system === 'string') parts.push(parsed.system);
    if (typeof parsed.prompt === 'string') parts.push(parsed.prompt);
    return parts.join('\n');
  } catch {
    return body;
  }
}
