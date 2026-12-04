/**
 * The OpenAI chat-completions shape, which is also llama.cpp's, vLLM's, and most gateways'.
 *
 * One adapter for four products is the point of this file: a person running `llama-server` on their
 * own machine and a person pointing at a hosted compatible endpoint are the same code path with a
 * different base URL, and neither needs an adapter written for it.
 */
import type { AgentMessage, AgentTool, AgentToolCall, CompleteOptions, ProviderSelection, StopReason, Usage } from '../../../shared/agent.ts';
import { MalformedToolCall, ProviderError, StreamBroken, promptText, stopReasonOf, toolCallOf, usageOf, type WireReply, type WireRequest } from './common.ts';

function messageOf(message: AgentMessage): Record<string, unknown> {
  if (message.role === 'tool') {
    return { role: 'tool', content: message.content, tool_call_id: message.toolCallId ?? 'unknown' };
  }
  if (message.role === 'assistant' && (message.toolCalls ?? []).length > 0) {
    return {
      role: 'assistant',
      content: message.content === '' ? null : message.content,
      tool_calls: (message.toolCalls ?? []).map((call) => ({
        id: call.id,
        type: 'function',
        function: { name: call.name, arguments: call.arguments },
      })),
    };
  }
  return { role: message.role, content: message.content };
}

/**
 * The completions address for a base URL, whether or not the base already names its version.
 *
 * A person reading a provider's documentation copies `https://integrate.api.nvidia.com/v1`, because
 * that is the address the documentation prints; the shape this file speaks is the root plus
 * `/v1/chat/completions`. Appending blind produced `/v1/v1/chat/completions` and a 404 that read as
 * "the provider is down", so a base that already ends in `/v1` is taken at its word and one that
 * does not gets the version path added.
 */
export function completionsUrl(baseUrl: string): string {
  const root = baseUrl.trim().replace(/\/+$/, '');
  /** Gemini's OpenAI-compatible root already ends in its own version path, `/v1beta/openai` (K31). */
  if (root.endsWith('/openai')) return `${root}/chat/completions`;
  const base = root.endsWith('/v1') ? root.slice(0, -'/v1'.length) : root;
  return `${base}/v1/chat/completions`;
}

export function buildOpenAiRequest(
  provider: ProviderSelection,
  messages: readonly AgentMessage[],
  tools: readonly AgentTool[],
  options: CompleteOptions,
  stream: boolean,
): WireRequest {
  const body = {
    model: options.model ?? provider.model,
    messages: messages.map(messageOf),
    ...(tools.length === 0
      ? {}
      : {
          tools: tools.map((tool) => ({
            type: 'function',
            function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
          })),
        }),
    ...(options.maxTokens === undefined ? {} : { max_tokens: options.maxTokens }),
    ...(options.temperature === undefined ? {} : { temperature: options.temperature }),
    stream,
    ...(stream ? { stream_options: { include_usage: true } } : {}),
  };
  return {
    url: completionsUrl(provider.baseUrl),
    body: JSON.stringify(body),
    headers: {},
    auth: (secret) => ({ authorization: `Bearer ${secret}` }),
  };
}

export function readOpenAiReply(payload: unknown, body: string): WireReply {
  const record = (payload ?? {}) as Record<string, unknown>;
  if (record['error'] !== undefined) {
    const message = (record['error'] as { message?: unknown }).message;
    throw new ProviderError(typeof message === 'string' ? message : 'the provider answered with an error and no message');
  }
  const choices = Array.isArray(record['choices']) ? (record['choices'] as Record<string, unknown>[]) : [];
  const first = (choices[0] ?? {}) as Record<string, unknown>;
  const message = (first['message'] as Record<string, unknown> | undefined) ?? {};
  const text = typeof message['content'] === 'string' ? message['content'] : '';
  const rawCalls = Array.isArray(message['tool_calls']) ? (message['tool_calls'] as Record<string, unknown>[]) : [];
  const toolCalls: AgentToolCall[] = [];
  for (const call of rawCalls) {
    const fn = (call['function'] as Record<string, unknown> | undefined) ?? {};
    const args = fn['arguments'];
    toolCalls.push(
      toolCallOf(
        typeof call['id'] === 'string' ? call['id'] : null,
        typeof fn['name'] === 'string' ? fn['name'] : null,
        typeof args === 'string' ? args : JSON.stringify(args ?? {}),
      ),
    );
  }
  const usage = (record['usage'] as Record<string, unknown> | undefined) ?? {};
  const cached = (usage['prompt_tokens_details'] as { cached_tokens?: unknown } | undefined)?.cached_tokens;
  return {
    text,
    toolCalls,
    usage: usageOf(usage['prompt_tokens'], usage['completion_tokens'], cached, promptText(body), text),
    stopReason: toolCalls.length > 0 ? 'tool-use' : stopReasonOf(first['finish_reason']),
  };
}

/**
 * The stream: `data: {...}` events, a `[DONE]` sentinel, and tool-call arguments that arrive as
 * fragments addressed by `index`. A stream that ends without `[DONE]` is broken, because the sentinel
 * is the only thing that distinguishes a finished answer from a connection that dropped.
 */
export class OpenAiStream {
  #buffer = '';
  #text = '';
  #done = false;
  #started = false;
  #stopReason: StopReason = 'end';
  #usage: { input: number | null; output: number | null; cache: number | null } = { input: null, output: null, cache: null };
  #calls = new Map<number, { id: string | null; name: string | null; arguments: string }>();
  readonly #body: string;

  constructor(body: string) {
    this.#body = body;
  }

  get text(): string {
    return this.#text;
  }

  get finished(): boolean {
    return this.#done;
  }

  push(chunk: string): string {
    this.#buffer += chunk;
    const lines = this.#buffer.split(/\r?\n/);
    this.#buffer = lines.pop() ?? '';
    let added = '';
    for (const line of lines) added += this.#line(line);
    return added;
  }

  finish(): WireReply {
    /** Some gateways end the body without a trailing newline, and the last line still counts. */
    if (this.#buffer.trim() !== '') {
      this.#line(this.#buffer);
      this.#buffer = '';
    }
    if (!this.#done) {
      throw new StreamBroken(
        this.#started
          ? 'the stream stopped before the provider sent [DONE]'
          : 'the provider closed the stream without sending a token',
        this.#text.length,
      );
    }
    const toolCalls: AgentToolCall[] = [];
    for (const [, call] of [...this.#calls.entries()].sort((a, b) => a[0] - b[0])) {
      toolCalls.push(toolCallOf(call.id, call.name, call.arguments));
    }
    return {
      text: this.#text,
      toolCalls,
      usage: usageOf(this.#usage.input, this.#usage.output, this.#usage.cache, promptText(this.#body), this.#text),
      stopReason: toolCalls.length > 0 ? 'tool-use' : this.#stopReason,
    };
  }

  #line(raw: string): string {
    const line = raw.trim();
    if (!line.startsWith('data:')) return '';
    const data = line.slice(5).trim();
    if (data === '[DONE]') {
      this.#done = true;
      return '';
    }
    if (data === '') return '';
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(data) as Record<string, unknown>;
    } catch {
      throw new ProviderError('the provider sent a stream event that is not JSON');
    }
    if (event['error'] !== undefined) {
      const message = (event['error'] as { message?: unknown }).message;
      throw new ProviderError(typeof message === 'string' ? message : 'the provider reported an error mid-stream');
    }
    this.#started = true;
    const usage = (event['usage'] as Record<string, unknown> | undefined) ?? {};
    if (typeof usage['prompt_tokens'] === 'number') this.#usage.input = usage['prompt_tokens'];
    if (typeof usage['completion_tokens'] === 'number') this.#usage.output = usage['completion_tokens'];
    const cached = (usage['prompt_tokens_details'] as { cached_tokens?: unknown } | undefined)?.cached_tokens;
    if (typeof cached === 'number') this.#usage.cache = cached;

    const choices = Array.isArray(event['choices']) ? (event['choices'] as Record<string, unknown>[]) : [];
    const first = (choices[0] ?? {}) as Record<string, unknown>;
    const delta = (first['delta'] as Record<string, unknown> | undefined) ?? {};
    const calls = Array.isArray(delta['tool_calls']) ? (delta['tool_calls'] as Record<string, unknown>[]) : [];
    for (const call of calls) {
      const index = typeof call['index'] === 'number' ? call['index'] : 0;
      const existing = this.#calls.get(index) ?? { id: null, name: null, arguments: '' };
      if (typeof call['id'] === 'string') existing.id = call['id'];
      const fn = (call['function'] as Record<string, unknown> | undefined) ?? {};
      if (typeof fn['name'] === 'string' && fn['name'] !== '') existing.name = fn['name'];
      if (typeof fn['arguments'] === 'string') existing.arguments += fn['arguments'];
      this.#calls.set(index, existing);
    }
    if (typeof first['finish_reason'] === 'string') this.#stopReason = stopReasonOf(first['finish_reason']);
    if (typeof delta['content'] === 'string' && delta['content'] !== '') {
      this.#text += delta['content'];
      return delta['content'];
    }
    return '';
  }
}

export type { MalformedToolCall, Usage };
