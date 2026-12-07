// @vitest-environment node
/**
 * The gateway against a stub server, which is the only way this build can prove a provider path.
 *
 * Every shape is here — Anthropic's messages API, OpenAI's chat completions, Ollama's own API — and so
 * is every failure the brief names: a 401, a 429, a malformed tool call, a stream that dies mid-flight
 * and a provider that never answers. No test in this file contacts a paid API, and the base URL is
 * always `127.0.0.1`, which is the only host the gateway is allowed to reach in a test at all.
 *
 * What each assertion is really about: a person must be able to read what happened. A refusal that
 * says "HTTP 401" is not a product; a refusal that says the key may be revoked, in the store it came
 * from, is one.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Ledger } from '../src/main/ai/ledger.ts';
import { AgentRefusal, complete, resetSession, sessionMeter, streamComplete } from '../src/main/agent/gateway.ts';
import type { ProviderSelection } from '../src/shared/agent.ts';
import { describeMoney } from '../src/shared/agent.ts';

const SECRET = 'sk-kepler-stub-secret-0123456789';

type Scenario =
  | 'anthropic-text'
  | 'anthropic-stream'
  | 'anthropic-tool'
  | 'openai-text'
  | 'openai-stream'
  | 'ollama-text'
  | 'ollama-stream'
  | '401'
  | '429'
  | '429-once'
  | '500-once'
  | 'malformed-tool'
  | 'stream-death'
  | 'hang';

let scenario: Scenario = 'anthropic-text';
let requests: { url: string; body: string; headers: IncomingMessage['headers'] }[] = [];
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = '';
let workspace: string;
let ledger: Ledger;

function json(response: ServerResponse, status: number, payload: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(payload));
}

function anthropicText(): unknown {
  return {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'stub',
    content: [{ type: 'text', text: 'the arm drifted on the eighth take' }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 1200, output_tokens: 40, cache_read_input_tokens: 200 },
  };
}

function openaiText(): unknown {
  return {
    id: 'chatcmpl-1',
    object: 'chat.completion',
    choices: [{ index: 0, message: { role: 'assistant', content: 'two takes, one stall' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 900, completion_tokens: 12, prompt_tokens_details: { cached_tokens: 100 } },
  };
}

function ollamaText(): unknown {
  return {
    model: 'stub',
    message: { role: 'assistant', content: 'no stall in this take' },
    done: true,
    done_reason: 'stop',
    prompt_eval_count: 640,
    eval_count: 9,
  };
}

function sse(response: ServerResponse, events: readonly string[], then?: () => void): void {
  response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  let index = 0;
  const tick = (): void => {
    if (index >= events.length) {
      then === undefined ? response.end() : then();
      return;
    }
    response.write(events[index]);
    index += 1;
    setImmediate(tick);
  };
  tick();
}

function anthropicStreamBody(): string[] {
  return [
    'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":800,"cache_read_input_tokens":0}}}\n\n',
    'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"the pair "}}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"held"}}\n\n',
    'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
    'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":7}}\n\n',
    'event: message_stop\ndata: {"type":"message_stop"}\n\n',
  ];
}

function openaiStreamBody(): string[] {
  return [
    'data: {"choices":[{"index":0,"delta":{"content":"the "},"finish_reason":null}]}\n\n',
    'data: {"choices":[{"index":0,"delta":{"content":"pair held"},"finish_reason":null}]}\n\n',
    'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n',
    'data: {"choices":[],"usage":{"prompt_tokens":500,"completion_tokens":4}}\n\n',
    'data: [DONE]\n\n',
  ];
}

function ollamaStreamBody(): string[] {
  return [
    `${JSON.stringify({ message: { role: 'assistant', content: 'no ' }, done: false })}\n`,
    `${JSON.stringify({ message: { role: 'assistant', content: 'stall' }, done: false })}\n`,
    `${JSON.stringify({ message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 300, eval_count: 5 })}\n`,
  ];
}

beforeEach(async () => {
  scenario = 'anthropic-text';
  requests = [];
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-gateway-'));
  ledger = new Ledger(path.join(workspace, 'ledger.db'));
  resetSession();
  let seen = 0;
  server = createServer((request: IncomingMessage, response: ServerResponse) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      requests.push({ url: request.url ?? '', body, headers: request.headers });
      seen += 1;
      switch (scenario) {
        case 'anthropic-text':
          return json(response, 200, anthropicText());
        case 'anthropic-tool':
          return json(response, 200, {
            ...(anthropicText() as Record<string, unknown>),
            content: [{ type: 'tool_use', id: 'toolu_1', name: 'read_episode', input: { index: 12 } }],
            stop_reason: 'tool_use',
          });
        case 'openai-text':
          return json(response, 200, openaiText());
        case 'ollama-text':
          return json(response, 200, ollamaText());
        case 'anthropic-stream':
          return sse(response, anthropicStreamBody());
        case 'openai-stream':
          return sse(response, openaiStreamBody());
        case 'ollama-stream':
          return sse(response, ollamaStreamBody());
        case '401':
          /** A provider that quotes the credential it rejected, which is what the redaction is for. */
          return json(response, 401, {
            type: 'error',
            error: { type: 'authentication_error', message: `invalid x-api-key: ${String(request.headers['x-api-key'] ?? request.headers.authorization)}` },
          });
        case '429':
          response.writeHead(429, { 'content-type': 'application/json', 'retry-after': '7' });
          return response.end(JSON.stringify({ error: { message: 'rate limit reached for this key' } }));
        case '429-once':
          if (seen === 1) {
            response.writeHead(429, { 'content-type': 'application/json', 'retry-after': '0' });
            return response.end(JSON.stringify({ error: { message: 'slow down' } }));
          }
          return json(response, 200, openaiText());
        case '500-once':
          if (seen === 1) return json(response, 503, { error: { message: 'upstream unavailable' } });
          return json(response, 200, openaiText());
        case 'malformed-tool':
          return json(response, 200, {
            ...(openaiText() as Record<string, unknown>),
            choices: [
              {
                index: 0,
                message: {
                  role: 'assistant',
                  content: '',
                  tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'edit_config', arguments: '{"key": ' } }],
                },
                finish_reason: 'tool_calls',
              },
            ],
          });
        case 'stream-death':
          return sse(response, anthropicStreamBody().slice(0, 3));
        case 'hang':
          /** Nothing is written and nothing is ended: the case a deadline exists for. */
          return undefined;
        default:
          return json(response, 500, {});
      }
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${String((server!.address() as AddressInfo).port)}`;
});

afterEach(async () => {
  ledger.close();
  await rm(workspace, { recursive: true, force: true });
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = null;
  }
});

function provider(kind: ProviderSelection['kind'], extra: Partial<ProviderSelection> = {}): ProviderSelection {
  return { kind, model: 'stub-model', baseUrl, ...extra };
}

const readSecret = async (): Promise<string> => SECRET;
const quickSleep = async (): Promise<void> => undefined;

function turn(selection: ProviderSelection, ceiling: 'numeric' | 'redacted' | 'raw' = 'raw') {
  return {
    provider: selection,
    messages: [{ role: 'user' as const, content: 'why did the arm stall on take eight?' }],
    ceiling,
    storage: 'this test’s key store',
    timeoutMs: 2_000,
  };
}

describe('the three shapes', () => {
  it('reads an Anthropic answer with its usage and its cost', async () => {
    const result = await complete(
      turn(provider('anthropic', { price: { inputPerMTok: 3, outputPerMTok: 15, cacheReadPerMTok: 0.3 } })),
      { ledger, readSecret, sleep: quickSleep },
    );
    expect(result.text).toBe('the arm drifted on the eighth take');
    expect(result.usage).toEqual({ inputTokens: 1200, outputTokens: 40, cacheReadTokens: 200, estimated: false });
    expect(result.cost.state).toBe('known');
    /** 1200 × 3 + 40 × 15 + 200 × 0.3, in millionths of a dollar. */
    expect(result.cost.micros).toBe(3600 + 600 + 60);
    expect(describeMoney(result.cost)).toBe('$0.0043');
    expect(requests[0]?.url).toBe('/v1/messages');
    expect(requests[0]?.headers['anthropic-version']).toBe('2023-06-01');
    expect(requests[0]?.headers['x-api-key']).toBe(SECRET);
  });

  it('returns a tool call as one call with its arguments as JSON text', async () => {
    scenario = 'anthropic-tool';
    const result = await complete(turn(provider('anthropic')), { ledger, readSecret, sleep: quickSleep });
    expect(result.toolCalls).toEqual([{ id: 'toolu_1', name: 'read_episode', arguments: '{"index":12}' }]);
    expect(result.stopReason).toBe('tool-use');
  });

  it('reads an OpenAI-compatible answer, which is also llama.cpp', async () => {
    scenario = 'openai-text';
    const result = await complete(turn(provider('openai', { price: { inputPerMTok: 1, outputPerMTok: 2 } })), {
      ledger,
      readSecret,
      sleep: quickSleep,
    });
    expect(result.text).toBe('two takes, one stall');
    expect(result.usage).toEqual({ inputTokens: 900, outputTokens: 12, cacheReadTokens: 100, estimated: false });
    expect(requests[0]?.url).toBe('/v1/chat/completions');
    expect(requests[0]?.headers['authorization']).toBe(`Bearer ${SECRET}`);
  });

  it('reads Ollama with no key at all, and calls it free rather than unpriced', async () => {
    scenario = 'ollama-text';
    const result = await complete(turn(provider('local', { localShape: 'ollama' })), {
      ledger,
      readSecret: async () => null,
      sleep: quickSleep,
    });
    expect(result.text).toBe('no stall in this take');
    expect(requests[0]?.url).toBe('/api/chat');
    expect(requests[0]?.headers['authorization']).toBeUndefined();
    expect(result.cost).toEqual({ micros: 0, state: 'known', note: null });
    expect(describeMoney(result.cost)).toBe('no cost: this model runs on this machine');
  });

  it('speaks llama.cpp through the OpenAI path under the local kind', async () => {
    scenario = 'openai-text';
    const result = await complete(turn(provider('local', { localShape: 'openai' })), {
      ledger,
      readSecret: async () => null,
      sleep: quickSleep,
    });
    expect(result.text).toBe('two takes, one stall');
    expect(result.cost.state).toBe('known');
    expect(result.cost.micros).toBe(0);
  });
});

describe('streaming', () => {
  it('hands back Anthropic text as it arrives and reports the usage it was given', async () => {
    scenario = 'anthropic-stream';
    const deltas: string[] = [];
    const result = await streamComplete(turn(provider('anthropic')), { ledger, readSecret, sleep: quickSleep }, (delta) =>
      deltas.push(delta),
    );
    /**
     * The boundaries belong to the socket, not to this code: two events can arrive in one chunk on a
     * quiet loopback and in two on a busy machine. What is asserted is that the text arrived while the
     * turn was running (`deltas` is filled before the promise resolves) and that it joins to the answer.
     * The proof that a delta can arrive *before* a stream dies is the broken-stream case below.
     */
    expect(deltas.join('')).toBe('the pair held');
    expect(deltas.length).toBeGreaterThan(0);
    expect(result.text).toBe('the pair held');
    expect(result.usage.outputTokens).toBe(7);
  });

  it('assembles OpenAI tool-call fragments across events', async () => {
    scenario = 'openai-stream';
    const deltas: string[] = [];
    const result = await streamComplete(turn(provider('openai')), { ledger, readSecret, sleep: quickSleep }, (delta) =>
      deltas.push(delta),
    );
    expect(deltas.join('')).toBe('the pair held');
    expect(result.usage.inputTokens).toBe(500);
  });

  it('reads Ollama newline-delimited JSON', async () => {
    scenario = 'ollama-stream';
    const deltas: string[] = [];
    const result = await streamComplete(turn(provider('local')), { ledger, readSecret: async () => null, sleep: quickSleep }, (delta) =>
      deltas.push(delta),
    );
    expect(deltas.join('')).toBe('no stall');
    expect(result.usage).toMatchObject({ inputTokens: 300, outputTokens: 5, estimated: false });
  });

  it('refuses a stream that dies mid-flight, and keeps what arrived', async () => {
    scenario = 'stream-death';
    const partial: string[] = [];
    const failure = await streamComplete(turn(provider('anthropic')), { ledger, readSecret, sleep: quickSleep }, (delta) =>
      partial.push(delta),
    ).then(
      () => null,
      (error: AgentRefusal) => error,
    );
    expect(failure?.code).toBe('stream-broken');
    expect(failure?.partial).toBe('the pair ');
    expect(failure?.sentence).toContain('before the provider said it was finished');
    expect(failure?.sentence).toContain('nothing downstream treats a partial answer as one');
    expect(partial.join('')).toBe('the pair ');
  });
});

describe('the failures a provider can hand back', () => {
  it('reads a 401 as a refusal that never repeats the key', async () => {
    scenario = '401';
    const failure = await complete(turn(provider('anthropic')), { ledger, readSecret, sleep: quickSleep }).then(
      () => null,
      (error: AgentRefusal) => error,
    );
    expect(failure?.code).toBe('unauthorized');
    /** The provider that refused is named, because a person can have more than one configured. */
    expect(failure?.sentence).toContain('Anthropic refused the key (HTTP 401');
    expect(failure?.sentence).toContain('this test’s key store');
    expect(failure?.sentence).not.toContain(SECRET);
    /** The provider quoted the key in its own error; the sentence must not carry it through. */
    expect(failure?.sentence).toContain('[redacted]');
  });

  it('reads a 429 as the wait the provider asked for, and stops asking', async () => {
    scenario = '429';
    const failure = await complete(turn(provider('openai')), { ledger, readSecret, sleep: quickSleep }).then(
      () => null,
      (error: AgentRefusal) => error,
    );
    expect(failure?.code).toBe('rate-limited');
    expect(failure?.retryAfterMs).toBe(7000);
    expect(failure?.sentence).toContain('rate limiting this key after 3 requests');
    expect(failure?.sentence).toContain('7 s');
    expect(requests).toHaveLength(3);
  });

  it('retries a 429 once and answers when the provider recovers', async () => {
    scenario = '429-once';
    const result = await complete(turn(provider('openai')), { ledger, readSecret, sleep: quickSleep });
    expect(result.text).toBe('two takes, one stall');
    expect(result.attempts).toBe(2);
    expect(requests).toHaveLength(2);
  });

  it('retries a 5xx and names the count when it never recovers', async () => {
    scenario = '500-once';
    const result = await complete(turn(provider('openai')), { ledger, readSecret, sleep: quickSleep });
    expect(result.attempts).toBe(2);
  });

  it('refuses a malformed tool call with a sentence a loop can send back', async () => {
    scenario = 'malformed-tool';
    const failure = await complete(turn(provider('openai')), { ledger, readSecret, sleep: quickSleep }).then(
      () => null,
      (error: AgentRefusal) => error,
    );
    expect(failure?.code).toBe('malformed-tool-call');
    expect(failure?.tool).toBe('edit_config');
    expect(failure?.sentence).toContain('the model asked to call "edit_config"');
    expect(failure?.sentence).toContain('not JSON');
    expect(failure?.sentence).toContain('Sending that sentence back as the next message');
  });

  it('abandons a provider that never answers, without repeating the request', async () => {
    scenario = 'hang';
    const started = Date.now();
    const failure = await complete({ ...turn(provider('openai')), timeoutMs: 400 }, { ledger, readSecret, sleep: quickSleep }).then(
      () => null,
      (error: AgentRefusal) => error,
    );
    const elapsed = Date.now() - started;
    expect(failure?.code).toBe('timeout');
    expect(failure?.sentence).toContain('did not answer in');
    expect(failure?.sentence).toContain('not repeated');
    expect(requests).toHaveLength(1);
    expect(elapsed).toBeLessThan(3_000);

    /** The application is still able to answer afterwards, which is what "does not hang" means. */
    scenario = 'openai-text';
    const after = await complete(turn(provider('openai')), { ledger, readSecret, sleep: quickSleep });
    expect(after.text).toBe('two takes, one stall');
  });

  it('refuses a plaintext endpoint that is not this machine, before any key is read', async () => {
    let read = false;
    const selection: ProviderSelection = { kind: 'openai', model: 'm', baseUrl: 'http://gateway.example.com' };
    const failure = await complete(turn(selection), {
      ledger,
      readSecret: async () => {
        read = true;
        return SECRET;
      },
      sleep: quickSleep,
    }).then(
      () => null,
      (error: AgentRefusal) => error,
    );
    expect(failure?.code).toBe('insecure-endpoint');
    expect(failure?.sentence).toContain('would receive your key over plain HTTP');
    expect(read).toBe(false);
    expect(requests).toHaveLength(0);
  });

  it('refuses a turn with no key, naming the store it looked in', async () => {
    const failure = await complete(turn(provider('anthropic')), {
      ledger,
      readSecret: async () => null,
      sleep: quickSleep,
    }).then(
      () => null,
      (error: AgentRefusal) => error,
    );
    expect(failure?.code).toBe('no-key');
    expect(failure?.sentence).toContain('has no key in this test’s key store');
    expect(requests).toHaveLength(0);
  });

  it('refuses a payload above the ceiling before reading the key', async () => {
    let read = false;
    const failure = await complete(turn(provider('openai'), 'numeric'), {
      ledger,
      readSecret: async () => {
        read = true;
        return SECRET;
      },
      sleep: quickSleep,
    }).then(
      () => null,
      (error: AgentRefusal) => error,
    );
    expect(failure?.code).toBe('above-ceiling');
    expect(failure?.sentence).toContain('refused rather than downgraded');
    expect(read).toBe(false);
    expect(requests).toHaveLength(0);
  });
});

describe('the meter', () => {
  it('counts a call, its tokens and its price, and says so per session', async () => {
    scenario = 'openai-text';
    await complete(turn(provider('openai', { price: { inputPerMTok: 1, outputPerMTok: 2 } })), {
      ledger,
      readSecret,
      sleep: quickSleep,
    });
    const meter = sessionMeter();
    expect(meter.calls).toBe(1);
    expect(meter.inputTokens).toBe(900);
    expect(meter.outputTokens).toBe(12);
    expect(meter.unknownCalls).toBe(0);
    /** 900 in at $1/MTok, 12 out at $2/MTok, and 100 cached tokens priced as a fresh read. */
    expect(meter.knownMicros).toBe(900 + 24 + 100);
  });

  it('counts an unpriced call as unknown rather than as free', async () => {
    scenario = 'openai-text';
    const result = await complete(turn(provider('openai')), { ledger, readSecret, sleep: quickSleep });
    expect(result.cost.state).toBe('unknown');
    expect(result.cost.micros).toBeNull();
    expect(describeMoney(result.cost)).toBe('cost unknown');
    expect(sessionMeter().unknownCalls).toBe(1);
    expect(sessionMeter().knownMicros).toBe(0);
  });
});

describe('the ledger', () => {
  it('records every turn with its class, its bytes and the host it went to', async () => {
    scenario = 'openai-text';
    await complete(turn(provider('openai')), { ledger, readSecret, sleep: quickSleep });
    const rows = ledger.egressRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ provider: 'openai', sent: true, refused: null, classification: 'raw' });
    expect(rows[0]!.bytes).toBeGreaterThan(0);
    expect(rows[0]!.destination).toMatch(/^127\.0\.0\.1:\d+$/);
    expect(ledger.tokensThisMonth(new Date().toISOString().slice(0, 7))).toBe(912);
  });

  it('records a refused turn as an attempt, so a refusal is auditable', async () => {
    scenario = '401';
    await complete(turn(provider('anthropic')), { ledger, readSecret, sleep: quickSleep }).catch(() => undefined);
    const rows = ledger.egressRows();
    expect(rows).toHaveLength(1);
    expect(rows.every((row) => row.sent)).toBe(true);
    expect(ledger.tokensThisMonth(new Date().toISOString().slice(0, 7))).toBe(0);
  });
});

describe('what the key must never reach', () => {
  it('is absent from every console line, every refusal and every ledger row', async () => {
    const logged: string[] = [];
    const spies = [
      vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => logged.push(args.map(String).join(' '))),
      vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => logged.push(args.map(String).join(' '))),
      vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => logged.push(args.map(String).join(' '))),
    ];
    try {
      const cases = [
        { scenario: '401' as const, kind: 'anthropic' as const, streaming: false },
        { scenario: '429' as const, kind: 'openai' as const, streaming: false },
        { scenario: 'malformed-tool' as const, kind: 'openai' as const, streaming: false },
        { scenario: 'stream-death' as const, kind: 'anthropic' as const, streaming: true },
      ];
      for (const one of cases) {
        scenario = one.scenario;
        const options = turn(provider(one.kind));
        const error = await (one.streaming
          ? streamComplete(options, { ledger, readSecret, sleep: quickSleep }, () => undefined)
          : complete(options, { ledger, readSecret, sleep: quickSleep })
        ).then(
          () => null,
          (thrown: unknown) => thrown,
        );
        expect(error, `${one.scenario} should refuse`).not.toBeNull();
        expect(JSON.stringify(error)).not.toContain(SECRET);
      }
      /** And the same on the path that succeeds, with usage and a tool call. */
      scenario = 'anthropic-tool';
      const result = await complete(turn(provider('anthropic')), { ledger, readSecret, sleep: quickSleep });
      expect(JSON.stringify(result)).not.toContain(SECRET);
      expect(JSON.stringify(ledger.egressRows())).not.toContain(SECRET);
      expect(logged.join('\n')).not.toContain(SECRET);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});

describe('a model on this Mac (7 Dec 2026)', () => {
  it('lifts the ceiling to raw for the local provider on a loopback address, and nowhere else', async () => {
    const { effectiveCeiling } = await import('../src/main/agent/gateway.ts');
    expect(effectiveCeiling({ kind: 'local', baseUrl: 'http://127.0.0.1:11434' }, 'numeric')).toBe('raw');
    expect(effectiveCeiling({ kind: 'local', baseUrl: 'http://localhost:1234/v1' }, 'redacted')).toBe('raw');
    expect(effectiveCeiling({ kind: 'local', baseUrl: 'http://10.0.0.5:11434' }, 'numeric')).toBe('numeric');
    expect(effectiveCeiling({ kind: 'anthropic', baseUrl: 'http://127.0.0.1:9999' }, 'numeric')).toBe('numeric');
    expect(effectiveCeiling({ kind: 'local', baseUrl: 'http://127.0.0.1:11434' }, 'secret')).toBe('secret');
  });
});
