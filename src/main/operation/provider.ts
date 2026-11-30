/**
 * The model, behind one interface.
 *
 * Another thread owns providers and keys, so this build never speaks to a provider itself. What the
 * harness needs is the shape of the answer: prose, and a list of calls. Everything below is written
 * against that shape, which is why the whole loop can be proved with a provider that replays a
 * fixed script — the same code, the same gate, the same record, and no network anywhere near it.
 */
import type { AgentCompletion, AgentMessage, AgentToolCall, OperationToolSpec } from '../../shared/operation.ts';
import type { AgentTool } from '../../shared/agent.ts';

export interface AgentProviderRequest {
  readonly messages: readonly AgentMessage[];
  readonly tools: readonly OperationToolSpec[];
  /** Aborts when a person stops the run. A provider that cannot be stopped is a run that cannot be. */
  readonly signal: AbortSignal;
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
    return answer ?? { text: 'the script ended and the provider had nothing further to say', toolCalls: [] };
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
export interface GatewayComplete {
  (
    messages: readonly AgentMessage[],
    tools: readonly AgentTool[],
    options: { readonly signal: AbortSignal },
  ): Promise<{ readonly text: string; readonly toolCalls: readonly AgentToolCall[] }>;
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

export function providerFromGateway(identity: { readonly name: string; readonly model: string }, complete: GatewayComplete): AgentProvider {
  return {
    name: identity.name,
    model: identity.model,
    async complete(request: AgentProviderRequest): Promise<AgentCompletion> {
      if (request.signal.aborted) throw abortedError();
      const answer = await complete(request.messages, gatewayTools(request.tools), { signal: request.signal });
      return { text: answer.text, toolCalls: answer.toolCalls };
    },
  };
}
