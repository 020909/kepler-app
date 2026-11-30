// @vitest-environment node
/**
 * A model that thinks before it answers, and a provider that says something this build cannot hear.
 *
 * Both are the same failure wearing different clothes: a run that looks dead while it is working, and
 * a run that looks empty because a payload went somewhere nobody was listening. The fix for each is a
 * name — `thinking` for the first, the field's own name for the second — and these tests are about
 * whether the name survives the whole way from the socket to the record.
 *
 * The wire is Ollama's, because it is the one shape in this build that separates reasoning from an
 * answer. Everything runs against a stub on `127.0.0.1`; no test here contacts a paid API.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProjectPolicy } from '../src/shared/ai.ts';
import type { ProviderSelection } from '../src/shared/agent.ts';
import { callOf, headerOf } from '../src/shared/operation.ts';
import { Ledger } from '../src/main/ai/ledger.ts';
import { CodeHost } from '../src/main/code/host.ts';
import { streamComplete } from '../src/main/agent/gateway.ts';
import { streamingFromGateway } from '../src/main/operation/provider.ts';
import { startOperationRun } from '../src/main/operation/runtime.ts';

/** Prose permitted: the brief this loop sends is prose, so the egress gate needs a class for it. */
const POLICY: ProjectPolicy = { ceiling: 'raw', providers: [], model: '', baseUrl: null, dailyTokens: 0 };

type Scenario = 'thinking-only' | 'thinking-then-tool' | 'unread-field';

let scenario: Scenario = 'thinking-only';
let lines: string[] = [];
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = '';
let workspace: string;
let ledger: Ledger;
let code: CodeHost;

function ndjson(response: ServerResponse, events: readonly unknown[]): void {
  response.writeHead(200, { 'content-type': 'application/x-ndjson' });
  for (const event of events) response.write(`${JSON.stringify(event)}\n`);
  response.end();
}

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-thinking-'));
  ledger = new Ledger(path.join(workspace, 'kepler.db'));
  code = new CodeHost({ file: path.join(workspace, 'kepler.db'), rulesFile: path.join(workspace, 'rules.json'), emit: () => undefined });
  server = createServer((request: IncomingMessage, response: ServerResponse) => {
    let body = '';
    request.on('data', (chunk: Buffer) => { body += chunk.toString(); });
    request.on('end', () => {
      lines.push(request.url ?? '');
      if (scenario === 'thinking-only') {
        ndjson(response, [
          { message: { role: 'assistant', content: '', thinking: 'the folder has ' }, done: false },
          { message: { role: 'assistant', content: '', thinking: 'no evaluation in it' }, done: false },
          { message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 1200, eval_count: 40 },
        ]);
        return;
      }
      if (scenario === 'thinking-then-tool') {
        ndjson(response, [
          { message: { role: 'assistant', content: '', thinking: 'I should read the outcomes first. ' }, done: false },
          {
            message: {
              role: 'assistant',
              content: '',
              tool_calls: [{ function: { name: 'read_outcomes', arguments: { root: workspace } } }],
            },
            done: false,
          },
          { message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 1250, eval_count: 60 },
        ]);
        return;
      }
      ndjson(response, [
        {
          /** `audio` is a field nothing in this build reads, which is exactly the point. */
          message: { role: 'assistant', content: 'nothing to report', audio: 'AAAA', thinking: '' },
          done: true,
          done_reason: 'stop',
          prompt_eval_count: 900,
          eval_count: 12,
        },
      ]);
    });
  });
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});

afterEach(async () => {
  lines = [];
  code.close();
  ledger.close();
  await new Promise<void>((resolve) => (server === null ? resolve() : server.close(() => resolve())));
  await rm(workspace, { recursive: true, force: true });
});

function selection(): ProviderSelection {
  return { kind: 'local', model: 'stub-thinker', baseUrl, localShape: 'ollama' };
}

describe('a thinking model behind the gateway', () => {
  it('streams its reasoning as thinking and never as the answer', async () => {
    scenario = 'thinking-only';
    const prose: string[] = [];
    const thought: string[] = [];
    const result = await streamComplete(
      { provider: selection(), messages: [{ role: 'user', content: 'anything judged?' }], ceiling: 'raw' },
      { ledger, readSecret: async () => null },
      (delta) => prose.push(delta),
      (delta) => thought.push(delta),
    );

    expect(thought.join('')).toBe('the folder has no evaluation in it');
    expect(prose.join('')).toBe('');
    expect(result.thinking).toBe('the folder has no evaluation in it');
    expect(result.text).toBe('');
  });

  it('carries thinking and a call in one turn, which is the shape a real model produces', async () => {
    scenario = 'thinking-then-tool';
    const result = await streamComplete(
      { provider: selection(), messages: [{ role: 'user', content: 'anything judged?' }], ceiling: 'raw' },
      { ledger, readSecret: async () => null },
      () => undefined,
      () => undefined,
    );
    expect(result.thinking).toContain('read the outcomes first');
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0]?.name).toBe('read_outcomes');
    expect(result.stopReason).toBe('tool-use');
  });

  it('names a field it does not read instead of dropping it', async () => {
    scenario = 'unread-field';
    const result = await streamComplete(
      { provider: selection(), messages: [{ role: 'user', content: 'anything?' }], ceiling: 'raw' },
      { ledger, readSecret: async () => null },
      () => undefined,
      () => undefined,
    );
    expect(result.unread).toEqual(['message.audio']);
    expect(result.text).toBe('nothing to report');
  });
});

describe('a run whose model thinks', () => {
  /** The loop's own provider, wired exactly as the application wires it. */
  function provider(): ReturnType<typeof streamingFromGateway> {
    return streamingFromGateway({ name: 'local', model: 'stub-thinker' }, (messages, tools, options, onText, onThinking) =>
      streamComplete(
        { provider: selection(), messages, tools, ceiling: 'raw', signal: options.signal },
        { ledger, readSecret: async () => null },
        onText,
        onThinking,
      ),
    );
  }

  it('records the thinking, and says the model thought and then said nothing', async () => {
    scenario = 'thinking-only';
    const live: string[] = [];
    const started = startOperationRun(
      { prompt: 'Has anything been judged?', root: workspace },
      {
        provider: provider(),
        tools: [],
        transcript: code.transcript,
        policy: POLICY,
        onThinking: (text) => live.push(text),
      },
    );
    const run = await started.done;

    expect(live.join('')).toBe('the folder has no evaluation in it');
    const thinking = run.entries.filter((entry) => entry.kind === 'thinking');
    expect(thinking).toHaveLength(1);
    expect(thinking[0]?.say).toBe('the folder has no evaluation in it');
    /** Thinking is recorded before how the run ended, which is the order it happened in. */
    expect(run.entries.map((entry) => entry.kind)).toEqual(['run-start', 'thinking', 'run-end']);
    const end = run.entries[run.entries.length - 1];
    expect(end?.say).toContain('the model thought and then said nothing');
  });

  it('runs the call the model asked for after thinking, and keeps both', async () => {
    scenario = 'thinking-then-tool';
    const started = startOperationRun(
      { prompt: 'Has anything been judged?', root: workspace },
      { provider: provider(), tools: [], transcript: code.transcript, policy: POLICY },
    );
    const run = await started.done;

    const kinds = run.entries.map((entry) => entry.kind);
    expect(kinds[0]).toBe('run-start');
    expect(kinds).toContain('thinking');
    /** No tool by that name is in this run's catalogue, so the loop refuses it and says what exists. */
    const call = run.entries.map(callOf).find((one) => one !== null) ?? null;
    expect(call?.tool).toBe('read_outcomes');
    expect(call?.outcome).toBe('refused');
    const header = run.entries[0] === undefined ? null : headerOf(run.entries[0]);
    expect(header?.provider).toBe('local');
  });

  it('writes the unread field into the record by name', async () => {
    scenario = 'unread-field';
    const started = startOperationRun(
      { prompt: 'Has anything been judged?', root: workspace },
      { provider: provider(), tools: [], transcript: code.transcript, policy: POLICY },
    );
    const run = await started.done;
    const named = run.entries.find((entry) => entry.say.includes('message.audio'));
    expect(named?.kind).toBe('refusal');
    expect(named?.say).toContain('which this build does not read');
  });
});
