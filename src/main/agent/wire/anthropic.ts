/**
 * Anthropic's Messages API, both as one answer and as a stream.
 *
 * The shape differences that matter above this file: Anthropic carries the system prompt in its own
 * field rather than as a message, tool calls arrive as `tool_use` content blocks whose input is
 * already an object, and a tool result is a `user` message with a `tool_result` block. The assembler
 * below unifies all three into the interface this build holds.
 */
import type { AgentMessage, AgentTool, AgentToolCall, CompleteOptions, ProviderSelection, StopReason, Usage } from '../../../shared/agent.ts';
import { MalformedToolCall, ProviderError, StreamBroken, promptText, stopReasonOf, toolCallOf, usageOf, type WireReply, type WireRequest } from './common.ts';

export const ANTHROPIC_VERSION = '2023-06-01';

type Block =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; tool_use_id: string; content: string };

function contentOf(message: AgentMessage): Block[] {
  if (message.role === 'tool') {
    return [{ type: 'tool_result', tool_use_id: message.toolCallId ?? 'unknown', content: message.content }];
  }
  const blocks: Block[] = [];
  if (message.content !== '') blocks.push({ type: 'text', text: message.content });
  for (const call of message.toolCalls ?? []) {
    let input: unknown = {};
    try {
      input = JSON.parse(call.arguments) as unknown;
    } catch {
      input = {};
    }
    blocks.push({ type: 'tool_use', id: call.id, name: call.name, input });
  }
  return blocks;
}

export function buildAnthropicRequest(
  provider: ProviderSelection,
  messages: readonly AgentMessage[],
  tools: readonly AgentTool[],
  options: CompleteOptions,
  stream: boolean,
): WireRequest {
  const system = messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content)
    .join('\n\n');
  const conversation = messages
    .filter((message) => message.role !== 'system')
    .map((message) => ({ role: message.role === 'assistant' ? 'assistant' : 'user', content: contentOf(message) }));
  const body = {
    model: options.model ?? provider.model,
    max_tokens: options.maxTokens ?? 1024,
    ...(options.temperature === undefined ? {} : { temperature: options.temperature }),
    ...(system === '' ? {} : { system }),
    messages: conversation,
    ...(tools.length === 0
      ? {}
      : { tools: tools.map((tool) => ({ name: tool.name, description: tool.description, input_schema: tool.inputSchema })) }),
    stream,
  };
  return {
    url: `${provider.baseUrl.replace(/\/$/, '')}/v1/messages`,
    body: JSON.stringify(body),
    headers: { 'anthropic-version': ANTHROPIC_VERSION },
    auth: (secret) => ({ 'x-api-key': secret }),
  };
}

/** A non-streaming answer, read from the one JSON body Anthropic sends. */
export function readAnthropicReply(payload: unknown, body: string): WireReply {
  const record = (payload ?? {}) as Record<string, unknown>;
  if (record['type'] === 'error') {
    const message = (record['error'] as { message?: unknown } | undefined)?.message;
    throw new ProviderError(typeof message === 'string' ? message : 'the provider answered with an error and no message');
  }
  const blocks = Array.isArray(record['content']) ? (record['content'] as Record<string, unknown>[]) : [];
  let text = '';
  const toolCalls: AgentToolCall[] = [];
  for (const block of blocks) {
    if (block['type'] === 'text' && typeof block['text'] === 'string') text += block['text'];
    if (block['type'] === 'tool_use') {
      toolCalls.push(
        toolCallOf(
          typeof block['id'] === 'string' ? block['id'] : null,
          typeof block['name'] === 'string' ? block['name'] : null,
          JSON.stringify(block['input'] ?? {}),
        ),
      );
    }
  }
  const usage = (record['usage'] as Record<string, unknown> | undefined) ?? {};
  return {
    text,
    toolCalls,
    usage: usageOf(usage['input_tokens'], usage['output_tokens'], usage['cache_read_input_tokens'], promptText(body), text),
    stopReason: stopReasonOf(record['stop_reason']),
  };
}

/**
 * The stream: server-sent events, one block per `\n\n`, each with a `data:` line.
 *
 * `input_json_delta` arrives as fragments of the arguments string, so a tool call is incomplete until
 * its block stops; `message_stop` is what says the answer is whole. A stream that ends without it is
 * a broken stream, not a short answer.
 */
export class AnthropicStream {
  #buffer = '';
  #text = '';
  #stopReason: StopReason = 'end';
  #usage: { input: number | null; output: number | null; cache: number | null } = { input: null, output: null, cache: null };
  #blocks = new Map<number, { id: string | null; name: string | null; json: string }>();
  #done = false;
  #started = false;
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

  /** Consumes a chunk of the response and appends whatever text it carried. */
  push(chunk: string): string {
    this.#buffer += chunk;
    const parts = this.#buffer.split(/\r?\n\r?\n/);
    this.#buffer = parts.pop() ?? '';
    let added = '';
    for (const part of parts) added += this.#event(part);
    return added;
  }

  /** The answer, or the reason there isn't one. */
  finish(): WireReply {
    if (!this.#done) {
      throw new StreamBroken(
        this.#started
          ? 'the stream stopped before the provider said it was finished'
          : 'the provider closed the stream without sending an event',
        this.#text.length,
      );
    }
    const toolCalls: AgentToolCall[] = [];
    for (const [, block] of [...this.#blocks.entries()].sort((a, b) => a[0] - b[0])) {
      toolCalls.push(toolCallOf(block.id, block.name, block.json));
    }
    return {
      text: this.#text,
      toolCalls,
      usage: usageOf(this.#usage.input, this.#usage.output, this.#usage.cache, promptText(this.#body), this.#text),
      stopReason: this.#stopReason,
    };
  }

  #event(part: string): string {
    const data = part
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .join('');
    if (data === '') return '';
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(data) as Record<string, unknown>;
    } catch {
      throw new ProviderError('the provider sent a stream event that is not JSON');
    }
    const type = typeof event['type'] === 'string' ? event['type'] : '';
    if (type === 'error') {
      const message = (event['error'] as { message?: unknown } | undefined)?.message;
      throw new ProviderError(typeof message === 'string' ? message : 'the provider reported an error mid-stream');
    }
    if (type === 'message_start') {
      this.#started = true;
      const usage = (event['message'] as { usage?: Record<string, unknown> } | undefined)?.usage ?? {};
      this.#usage.input = typeof usage['input_tokens'] === 'number' ? usage['input_tokens'] : this.#usage.input;
      this.#usage.cache = typeof usage['cache_read_input_tokens'] === 'number' ? usage['cache_read_input_tokens'] : this.#usage.cache;
      return '';
    }
    if (type === 'content_block_start') {
      const index = typeof event['index'] === 'number' ? event['index'] : 0;
      const block = (event['content_block'] as Record<string, unknown> | undefined) ?? {};
      if (block['type'] === 'tool_use') {
        this.#blocks.set(index, {
          id: typeof block['id'] === 'string' ? block['id'] : null,
          name: typeof block['name'] === 'string' ? block['name'] : null,
          json: '',
        });
        this.#stopReason = 'tool-use';
      } else if (block['type'] === 'text' && typeof block['text'] === 'string' && block['text'] !== '') {
        this.#text += block['text'];
        return block['text'];
      }
      return '';
    }
    if (type === 'content_block_delta') {
      const index = typeof event['index'] === 'number' ? event['index'] : 0;
      const delta = (event['delta'] as Record<string, unknown> | undefined) ?? {};
      if (delta['type'] === 'text_delta' && typeof delta['text'] === 'string') {
        this.#text += delta['text'];
        return delta['text'];
      }
      if (delta['type'] === 'input_json_delta' && typeof delta['partial_json'] === 'string') {
        const block = this.#blocks.get(index);
        if (block !== undefined) block.json += delta['partial_json'];
      }
      return '';
    }
    if (type === 'message_delta') {
      const delta = (event['delta'] as Record<string, unknown> | undefined) ?? {};
      const usage = (event['usage'] as Record<string, unknown> | undefined) ?? {};
      if (typeof usage['output_tokens'] === 'number') this.#usage.output = usage['output_tokens'];
      if (typeof usage['input_tokens'] === 'number') this.#usage.input = usage['input_tokens'];
      if (typeof delta['stop_reason'] === 'string') this.#stopReason = stopReasonOf(delta['stop_reason']);
      return '';
    }
    if (type === 'message_stop') this.#done = true;
    return '';
  }
}

export type { MalformedToolCall, Usage };
