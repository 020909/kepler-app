/**
 * The model, behind one interface.
 *
 * Two implementations, and the whole point of the interface is that they are interchangeable: the
 * gateway (`src/main/agent/gateway.ts`) owns providers, keys, pricing and the four ways a turn fails,
 * and this loop owns the bounds and the record. They meet at one shape — messages in, prose and calls
 * out — so a model and a script drive the same loop, the same gate and the same record, and only the
 * run's header row says which of them answered.
 */
import type { AgentCompletion, AgentMessage, AgentToolCall, OperationToolSpec } from '../../shared/operation.ts';
import type { AgentMessage as GatewayMessage, AgentTool } from '../../shared/agent.ts';

export interface AgentProviderRequest {
  readonly messages: readonly AgentMessage[];
  readonly tools: readonly OperationToolSpec[];
  /** Aborts when a person stops the run. A provider that cannot be stopped is a run that cannot be. */
  readonly signal: AbortSignal;
  /**
   * Prose as it arrives, so a person watching sees the answer being written rather than a spinner.
   *
   * It is a notification and never a record: the whole text lands as one `prose` row when the
   * generation is done, because a transcript row per token would be a record nobody can read. What
   * this buys is the one thing a slow model cannot otherwise give — the difference between working
   * and stuck.
   */
  readonly onDelta?: (text: string) => void;
  /**
   * Thinking as it arrives, which is not an answer and is never written as one.
   *
   * A thinking model can spend minutes here before it answers or calls anything. Without this the
   * pane shows a blank box for the whole of it, and a blank box is indistinguishable from a hang —
   * so the run looks broken for exactly as long as the model is working.
   */
  readonly onThinking?: (text: string) => void;
}

export interface AgentProvider {
  /** The name the record carries. A transcript that does not say who answered is not a record. */
  readonly name: string;
  readonly model: string;
  complete(request: AgentProviderRequest): Promise<AgentCompletion>;
}

/** What every provider raises when it was stopped, so the loop can tell a stop from a failure. */
export function abortedError(): Error {
  const error = new Error('the run was stopped');
  error.name = 'AbortError';
  return error;
}

export function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/**
 * A sleep that a stop can cut short.
 *
 * The loop's cancellation has to reach the generation, not just the next iteration, or "stop" would
 * mean "stop after this one finishes" — which on a slow model is indistinguishable from not
 * stopping at all.
 */
export function sleepUnlessStopped(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return signal.aborted ? Promise.reject(abortedError()) : Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(abortedError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** A script's prose, split the way a token stream splits it: at spaces, keeping them. */
export function chunksOf(text: string): readonly string[] {
  return text.match(/\S+\s*/g) ?? [text];
}

/**
 * A model that replays a fixed script.
 *
 * This is the evidence. A real model is a different answer every run, so a test that passes against
 * one proves the test passes that time; a script is the same sequence every run, so a failure is the
 * harness and not the weather. `turns` and `seen` are here for the assertion that matters most: what
 * the model was actually shown, refusal sentences included.
 */
export class ScriptedProvider implements AgentProvider {
  readonly name = 'scripted';
  readonly model = 'scripted-v1';
  readonly #script: readonly AgentCompletion[];
  readonly #delayMs: number;
  readonly #seen: AgentMessage[][] = [];
  #turn = 0;

  constructor(script: readonly AgentCompletion[], options: { readonly delayMs?: number } = {}) {
    this.#script = script;
    this.#delayMs = options.delayMs ?? 0;
  }

  /** Each request's messages, as they were handed over. */
  get seen(): readonly (readonly AgentMessage[])[] {
    return this.#seen;
  }

  /** How many generations ran, which is what an iteration cap is a cap on. */
  get turns(): number {
    return this.#turn;
  }

  get exhausted(): boolean {
    return this.#turn >= this.#script.length;
  }

  async complete(request: AgentProviderRequest): Promise<AgentCompletion> {
    this.#seen.push([...request.messages]);
    // Counted when it starts, so a generation a stop cut short still reads as a turn that was taken.
    const turn = this.#turn;
    this.#turn += 1;
    await sleepUnlessStopped(this.#delayMs, request.signal);
    if (request.signal.aborted) throw abortedError();
    const answer = this.#script[turn];
    /**
     * A script that runs out says so rather than looping: a harness that invented an answer past the
     * end of its script would hide exactly the bug it exists to find.
     */
    const reply = answer ?? { text: 'the script ended and the provider had nothing further to say', toolCalls: [] };
    /**
     * A scripted model streams the way a hosted one does, so the pane's path from a delta to a row is
     * proved by the same code that runs against a network. It is a script playing a streaming model,
     * and it says so by starting from the same word boundary the real stream does.
     */
    if (request.onDelta !== undefined && reply.text.trim() !== '') {
      for (const chunk of chunksOf(reply.text)) request.onDelta(chunk);
    }
    return reply;
  }
}

/**
 * The gateway's completion, adapted to this loop's interface.
 *
 * The model gateway (`src/main/agent/gateway.ts`) owns providers, keys, pricing and the four ways a
 * turn fails; this loop owns the bounds and the record. They meet at one shape — a list of messages
 * in, text and tool calls out — and `complete(messages, tools, options)` is exactly that shape, so
 * nothing about a provider is invented here.
 *
 * Two things the adapter does *not* do, and both are its owner's to fix rather than this file's to
 * fake: it cannot carry a `signal` into a request the gateway does not offer one on, so a stop ends
 * the loop and abandons the promise while the socket finishes; and it does not choose a provider,
 * because that is the gateway's configuration surface. The caller closes over its selection.
 */
/**
 * One call as a provider sent it. The arguments are the JSON text it answered with, not a parsed
 * object: that is the gateway's shape, and parsing it here is what keeps the two honest.
 */
export interface GatewayCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: string;
}

/** A gateway turn's answer: prose, and the calls in the gateway's own shape. */
export interface GatewayAnswer {
  readonly text: string;
  readonly toolCalls: readonly GatewayCall[];
  readonly thinking?: string;
  readonly unread?: readonly string[];
}

export interface GatewayComplete {
  (
    messages: readonly GatewayMessage[],
    tools: readonly AgentTool[],
    options: { readonly signal: AbortSignal },
  ): Promise<GatewayAnswer>;
}

/** The tool shape the gateway sends to a provider, built from the catalogue's own specs. */
export function gatewayTools(tools: readonly OperationToolSpec[]): readonly AgentTool[] {
  return tools.map((one) => ({
    name: one.name,
    description: one.description,
    /** The schema is already a JSON Schema object; the gateway types it loosely, so it is widened here. */
    inputSchema: { type: 'object', properties: one.input.properties, required: one.input.required } as Record<string, unknown>,
  }));
}

/**
 * The gateway's streaming completion, adapted to this loop's interface.
 *
 * `streamComplete` already exists and is the gateway's own; what this adds is the shape the loop
 * speaks, and nothing else. The two adapters sit side by side on purpose: a loop can upgrade from
 * complete to streaming without the gateway, the wire formats or the record learning a new habit.
 */
export interface GatewayStream {
  (
    messages: readonly GatewayMessage[],
    tools: readonly AgentTool[],
    options: { readonly signal: AbortSignal },
    onText: (delta: string) => void,
    onThinking: (delta: string) => void,
  ): Promise<GatewayAnswer>;
}

/**
 * The gateway's calls in the loop's shape.
 *
 * The gateway refuses a call whose arguments are not a JSON object, so by the time an answer reaches
 * here the parse cannot fail. The empty object is still written rather than asserted: a `throw` in
 * this line would reach a person as "the harness failed" over a model's stray token, where the loop's
 * own argument check instead tells the model exactly which field it left out.
 */
export function loopCallsOf(calls: readonly GatewayCall[]): readonly AgentToolCall[] {
  return calls.map((call) => {
    let parsed: unknown = {};
    try {
      parsed = JSON.parse(call.arguments) as unknown;
    } catch {
      parsed = {};
    }
    const args = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    return { id: call.id, name: call.name, arguments: args };
  });
}

/**
 * The loop's history in the gateway's shape.
 *
 * An assistant message that asked for a call carries those calls back, with their arguments as JSON
 * text again — which is the form every wire expects. An OpenAI or Anthropic request that answers a
 * `tool` message with no matching `tool_calls` in the message before it is refused outright, and the
 * history this loop builds is exactly what it is refused for.
 */
export function gatewayMessages(messages: readonly AgentMessage[]): readonly GatewayMessage[] {
  return messages.map((message): GatewayMessage => {
    if (message.toolCalls === undefined || message.toolCalls.length === 0) {
      return message.toolCallId === undefined
        ? { role: message.role, content: message.content }
        : { role: message.role, content: message.content, toolCallId: message.toolCallId };
    }
    /** The arguments go back out as JSON text, which is the only form a wire reads them in. */
    return {
      role: message.role,
      content: message.content,
      toolCalls: message.toolCalls.map((call) => ({ id: call.id, name: call.name, arguments: JSON.stringify(call.arguments) })),
      ...(message.toolCallId === undefined ? {} : { toolCallId: message.toolCallId }),
    };
  });
}

export function streamingFromGateway(identity: { readonly name: string; readonly model: string }, stream: GatewayStream): AgentProvider {
  return {
    name: identity.name,
    model: identity.model,
    async complete(request: AgentProviderRequest): Promise<AgentCompletion> {
      if (request.signal.aborted) throw abortedError();
      const answer = await stream(
        gatewayMessages(request.messages),
        gatewayTools(request.tools),
        { signal: request.signal },
        request.onDelta ?? ((): void => undefined),
        request.onThinking ?? ((): void => undefined),
      );
      return {
        text: answer.text,
        toolCalls: loopCallsOf(answer.toolCalls),
        ...(answer.thinking === undefined ? {} : { thinking: answer.thinking }),
        ...(answer.unread === undefined ? {} : { unread: answer.unread }),
      };
    },
  };
}

export function providerFromGateway(identity: { readonly name: string; readonly model: string }, complete: GatewayComplete): AgentProvider {
  return {
    name: identity.name,
    model: identity.model,
    async complete(request: AgentProviderRequest): Promise<AgentCompletion> {
      if (request.signal.aborted) throw abortedError();
      const answer = await complete(gatewayMessages(request.messages), gatewayTools(request.tools), { signal: request.signal });
      return {
        text: answer.text,
        toolCalls: loopCallsOf(answer.toolCalls),
        ...(answer.thinking === undefined ? {} : { thinking: answer.thinking }),
        ...(answer.unread === undefined ? {} : { unread: answer.unread }),
      };
    },
  };
}
