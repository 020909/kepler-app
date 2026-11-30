/**
 * Ollama's own chat API, which is the local path that needs no account anywhere.
 *
 * Ollama is not OpenAI-compatible on `/api/chat`, so it has its own adapter: newline-delimited JSON
 * rather than server-sent events, `prompt_eval_count`/`eval_count` rather than `usage`, and tool calls
 * that arrive whole as objects rather than as fragments of a JSON string.
 *
 * llama.cpp and every other local server that speaks OpenAI's shape go through `openai.ts` instead —
 * `local` names *where the model is*, and the shape is a second field, so one adapter does not have to
 * pretend to be the other.
 */
import type { AgentMessage, AgentTool, AgentToolCall, CompleteOptions, ProviderSelection, StopReason, Usage } from '../../../shared/agent.ts';
import { MalformedToolCall, ProviderError, StreamBroken, promptText, stopReasonOf, toolCallOf, usageOf, type WireReply, type WireRequest } from './common.ts';

function messageOf(message: AgentMessage): Record<string, unknown> {
  if (message.role === 'tool') return { role: 'tool', content: message.content };
  if (message.role === 'assistant' && (message.toolCalls ?? []).length > 0) {
    return {
      role: 'assistant',
      content: message.content,
      tool_calls: (message.toolCalls ?? []).map((call) => {
        let args: unknown = {};
        try {
          args = JSON.parse(call.arguments) as unknown;
        } catch {
          args = {};
        }
        return { function: { name: call.name, arguments: args } };
      }),
    };
  }
  return { role: message.role, content: message.content };
}

/** The keys of a message this adapter reads. Anything else with a value is a fact it discarded. */
const MESSAGE_KEYS: ReadonlySet<string> = new Set(['role', 'content', 'tool_calls', 'thinking']);

/**
 * The fields of one message that arrived non-empty and that nothing here reads.
 *
 * Ollama answers in `content`, `thinking` and `tool_calls`; a future field is a payload going
 * somewhere with the product unaware. Naming it in the record is the difference between "the model
 * said nothing" and "the model said something this build cannot hear".
 */
function unreadOf(message: Record<string, unknown>): string[] {
  const names: string[] = [];
  for (const [key, value] of Object.entries(message)) {
    if (MESSAGE_KEYS.has(key)) continue;
    if (value === null || value === undefined || value === '' || value === false) continue;
    names.push(`message.${key}`);
  }
  return names;
}

function thinkingOf(message: Record<string, unknown>): string {
  return typeof message['thinking'] === 'string' ? message['thinking'] : '';
}

export function buildOllamaRequest(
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
    stream,
    options: {
      ...(options.temperature === undefined ? {} : { temperature: options.temperature }),
      ...(options.maxTokens === undefined ? {} : { num_predict: options.maxTokens }),
    },
  };
  return { url: `${provider.baseUrl.replace(/\/$/, '')}/api/chat`, body: JSON.stringify(body), headers: {} };
}

function callsOf(raw: unknown): AgentToolCall[] {
  const list = Array.isArray(raw) ? (raw as Record<string, unknown>[]) : [];
  const calls: AgentToolCall[] = [];
  for (const [index, call] of list.entries()) {
    const fn = (call['function'] as Record<string, unknown> | undefined) ?? {};
    const args = fn['arguments'];
    calls.push(
      toolCallOf(
        typeof call['id'] === 'string' ? call['id'] : `call_${String(index)}`,
        typeof fn['name'] === 'string' ? fn['name'] : null,
        typeof args === 'string' ? args : JSON.stringify(args ?? {}),
      ),
    );
  }
  return calls;
}

export function readOllamaReply(payload: unknown, body: string): WireReply {
  const record = (payload ?? {}) as Record<string, unknown>;
  if (typeof record['error'] === 'string') throw new ProviderError(record['error']);
  const message = (record['message'] as Record<string, unknown> | undefined) ?? {};
  const text = typeof message['content'] === 'string' ? message['content'] : '';
  const thinking = thinkingOf(message);
  const unread = unreadOf(message);
  const toolCalls = callsOf(message['tool_calls']);
  return {
    text,
    toolCalls,
    usage: usageOf(record['prompt_eval_count'], record['eval_count'], null, promptText(body), text),
    stopReason: toolCalls.length > 0 ? 'tool-use' : stopReasonOf(record['done_reason']),
    ...(thinking === '' ? {} : { thinking }),
    ...(unread.length === 0 ? {} : { unread }),
  };
}

/** The stream: one JSON object per line, and `done: true` is what says the answer is whole. */
export class OllamaStream {
  #buffer = '';
  #text = '';
  #thinking = '';
  #unread: string[] = [];
  #done = false;
  #started = false;
  #toolCalls: AgentToolCall[] = [];
  #stopReason: StopReason = 'end';
  #usage: { input: number | null; output: number | null } = { input: null, output: null };
  readonly #body: string;
  readonly #onThinking: (delta: string) => void;

  constructor(body: string, onThinking: (delta: string) => void = () => undefined) {
    this.#body = body;
    this.#onThinking = onThinking;
  }

  get text(): string {
    return this.#text;
  }

  get thinking(): string {
    return this.#thinking;
  }

  get finished(): boolean {
    return this.#done;
  }

  push(chunk: string): string {
    this.#buffer += chunk;
    const lines = this.#buffer.split('\n');
    this.#buffer = lines.pop() ?? '';
    let added = '';
    for (const line of lines) added += this.#line(line);
    return added;
  }

  finish(): WireReply {
    if (this.#buffer.trim() !== '') {
      this.#line(this.#buffer);
      this.#buffer = '';
    }
    if (!this.#done) {
      /** A stream that carried thinking is not one that said nothing: the sentence says which. */
      throw new StreamBroken(
        this.#started
          ? this.#thinking === ''
            ? 'the stream stopped before the model said it was done'
            : `the stream stopped before the model said it was done, after ${String(this.#thinking.length)} characters of thinking`
          : 'the model server closed the stream without answering',
        this.#text.length,
      );
    }
    return {
      text: this.#text,
      toolCalls: this.#toolCalls,
      usage: usageOf(this.#usage.input, this.#usage.output, null, promptText(this.#body), this.#text),
      stopReason: this.#toolCalls.length > 0 ? 'tool-use' : this.#stopReason,
      ...(this.#thinking === '' ? {} : { thinking: this.#thinking }),
      ...(this.#unread.length === 0 ? {} : { unread: [...new Set(this.#unread)] }),
    };
  }

  #line(raw: string): string {
    const line = raw.trim();
    if (line === '') return '';
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(line) as Record<string, unknown>;
    } catch {
      throw new ProviderError('the model server sent a line that is not JSON');
    }
    if (typeof event['error'] === 'string') throw new ProviderError(event['error']);
    this.#started = true;
    if (typeof event['prompt_eval_count'] === 'number') this.#usage.input = event['prompt_eval_count'];
    if (typeof event['eval_count'] === 'number') this.#usage.output = event['eval_count'];
    const message = (event['message'] as Record<string, unknown> | undefined) ?? {};
    for (const name of unreadOf(message)) if (!this.#unread.includes(name)) this.#unread.push(name);
    const thought = thinkingOf(message);
    /** Thinking is not the answer, so it never joins `text`; the pane shows it where it belongs. */
    if (thought !== '') {
      this.#thinking += thought;
      this.#onThinking(thought);
    }
    const calls = callsOf(message['tool_calls']);
    if (calls.length > 0) this.#toolCalls = calls;
    if (event['done'] === true) {
      this.#done = true;
      this.#stopReason = stopReasonOf(event['done_reason']);
    }
    if (typeof message['content'] === 'string' && message['content'] !== '') {
      this.#text += message['content'];
      return message['content'];
    }
    return '';
  }
}

export type { MalformedToolCall, Usage };
