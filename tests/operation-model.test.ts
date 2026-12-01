// @vitest-environment node
/**
 * The wire that makes the operation surface an agent.
 *
 * Two states are proved here, and the second matters as much as the first. With a provider configured
 * the surface is the gateway's: a real HTTP request, the real wire builder, the real loop, and a run
 * header naming the model that answered. With no provider — or one whose key is missing — the same
 * loop runs this build's script, and the catalogue, the header row and the pane all say `scripted`,
 * because a scripted run that reads as a model's is the one lie this surface could tell.
 *
 * The endpoint is a stub on `127.0.0.1`, which is what the gateway's own suite uses: no test in this
 * build contacts a paid API, and the base URL a test may reach is localhost or nothing.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectPolicy } from '../src/shared/ai.ts';
import { headerOf } from '../src/shared/operation.ts';
import { Ledger } from '../src/main/ai/ledger.ts';
import { CodeHost } from '../src/main/code/host.ts';
import { KEYS_FILE_ENV } from '../src/main/agent/keys.ts';
import { createIpcRegistrars, type IpcDeps } from '../src/main/ipc/registry.ts';
import { resolveOperationModel } from '../src/main/operation/model.ts';
import { startOperationRun } from '../src/main/operation/runtime.ts';
import type { AgentTool } from '../src/main/operation/tools.ts';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { DesignBook } from '../src/main/designs/index.ts';
import { FitRunner } from '../src/main/fit/index.ts';
import { Launcher } from '../src/main/launch/index.ts';
import { RigSession } from '../src/main/rig/session.ts';
import { SearchIndex } from '../src/main/search/index.ts';
import { SweepBook } from '../src/main/sweep/index.ts';
import { TakeQueryBook } from '../src/main/takes/index.ts';
import { TerminalHost } from '../src/main/terminal/index.ts';

/**
 * Prose permitted, which a real run needs: the brief this loop sends is prose, so at the default
 * `numeric` the egress gate refuses the request before it leaves — the same bar every other agent
 * turn in this build is held to, and the reason a person grants prose once before running one.
 */
const POLICY: ProjectPolicy = { ceiling: 'raw', providers: [], model: '', baseUrl: null, dailyTokens: 0 };

let bodies: { url: string; body: Record<string, unknown> }[] = [];
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = '';
let workspace: string;
let ledger: Ledger;
let code: CodeHost;
let tools: readonly AgentTool[];

function setup(profile: string): void {
  ledger = new Ledger(path.join(profile, 'kepler.db'));
  const attempts = new AttemptBook({ file: path.join(profile, 'attempts.db') });
  const designs = new DesignBook({ file: path.join(profile, 'designs.db') });
  const sweeps = new SweepBook(path.join(profile, 'sweeps.db'));
  const search = new SearchIndex({ file: path.join(profile, 'search.db') });
  code = new CodeHost({
    file: path.join(profile, 'kepler.db'),
    rulesFile: path.join(profile, 'agent-rules.json'),
    emit: () => undefined,
  });
  const deps: IpcDeps = {
    userData: profile,
    home: profile,
    ledger,
    code,
    launcher: new Launcher({ book: attempts }),
    attempts,
    terminal: new TerminalHost({ file: path.join(profile, 'terminal.db'), spawn: () => { throw new Error('no shell in this suite'); } }),
    rigs: new RigSession({ userData: profile, open: async () => ({ ok: false, refusal: 'no rig in this suite' }) }),
    designs,
    sweeps,
    sweepRunner: {
      submit: async () => { throw new Error('no sweep in this suite'); },
      poll: async () => { throw new Error('no sweep in this suite'); },
      score: async () => { throw new Error('no measure in this suite'); },
    },
    fits: new FitRunner({ book: attempts, driverFor: async () => { throw new Error('no fit in this suite'); } }),
    search: { index: search, rows: async () => [], verdictsAt: () => [], cwdOf: () => null },
    takes: new TakeQueryBook(path.join(profile, 'take-queries.json')),
    sightings: async () => new Map(),
    score: async () => { throw new Error('no measure in this suite'); },
    basePython: () => null,
    corpusRigs: { read: async () => new Map(), write: async () => { throw new Error('no rig in this suite'); }, checkpointOf: async () => null },
    envProgress: () => undefined,
    sweepProgress: () => undefined,
    intakeProgress: () => undefined,
  };
  tools = createIpcRegistrars(deps).flatMap((group) => group.tools ?? []);
}

beforeEach(async () => {
  bodies = [];
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-model-'));
  /** No keychain in a test, and no chance of reading a developer's real one. */
  vi.stubEnv(KEYS_FILE_ENV, path.join(workspace, 'keys.json'));
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  vi.stubEnv('OPENAI_API_KEY', '');
  server = createServer((request: IncomingMessage, response: ServerResponse) => {
    let body = '';
    request.on('data', (chunk: Buffer) => { body += chunk.toString(); });
    request.on('end', () => {
      bodies.push({ url: request.url ?? '', body: JSON.parse(body === '' ? '{}' : body) as Record<string, unknown> });
      /**
       * The surface streams, so the stub answers as a stream: `data:` events and a `[DONE]`
       * sentinel. The tool call arrives as fragments addressed by index, which is what a real
       * OpenAI-compatible server sends and what the assembler has to join.
       */
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (event: unknown): void => {
        response.write(`data: ${JSON.stringify(event)}\n\n`);
      };
      if (bodies.length === 1) {
        send({ choices: [{ index: 0, delta: { role: 'assistant', content: 'Reading the claims.' } }] });
        send({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call-1', type: 'function', function: { name: 'read_claims', arguments: '{"root":"' } }] } }] });
        send({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '/lab"}' } }] }, finish_reason: 'tool_calls' }] });
      } else {
        send({ choices: [{ index: 0, delta: { role: 'assistant', content: 'No claim has been judged in this folder.' } }] });
        send({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
        send({ usage: { prompt_tokens: 950, completion_tokens: 9 } });
      }
      response.write('data: [DONE]\n\n');
      response.end();
    });
  });
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  setup(path.join(workspace, 'profile'));
});

afterEach(async () => {
  code.close();
  ledger.close();
  vi.unstubAllEnvs();
  await new Promise<void>((resolve) => (server === null ? resolve() : server.close(() => resolve())));
  await rm(workspace, { recursive: true, force: true });
});

describe('a configured provider', () => {
  it('is what the surface runs on, and the request it makes is the gateway', async () => {
    vi.stubEnv('KEPLER_AGENT_PROVIDER', 'local');
    vi.stubEnv('KEPLER_AGENT_MODEL', 'stub-1b');
    vi.stubEnv('KEPLER_AGENT_BASE_URL', baseUrl);
    vi.stubEnv('KEPLER_AGENT_LOCAL_SHAPE', 'openai');

    const model = await resolveOperationModel({ root: workspace, ceiling: POLICY.ceiling }, { profile: path.join(workspace, 'profile'), ledger });
    expect(model.scripted).toBe(false);
    expect(model.name).toBe('local');
    expect(model.model).toBe('stub-1b');

    const deltas: string[] = [];
    const started = startOperationRun(
      { prompt: 'Has anything been judged?', root: workspace },
      { provider: model.provider, tools, transcript: code.transcript, policy: POLICY, onDelta: (text) => deltas.push(text) },
    );
    const run = await started.done;

    /** The gateway was called, over HTTP, at the address the settings name. */
    expect(bodies.length).toBe(2);
    expect(bodies[0]?.url).toBe('/v1/chat/completions');
    expect((bodies[0]?.body['model'] as string)).toBe('stub-1b');
    expect((bodies[0]?.body['tools'] as unknown[]).length).toBe(tools.length);

    /** The second request carries the call back, which is what a hosted wire requires. */
    const sent = bodies[1]?.body['messages'] as { role: string; tool_calls?: { function: { name: string; arguments: string } }[] }[];
    const assistant = sent.find((one) => one.role === 'assistant' && (one.tool_calls ?? []).length > 0);
    expect(assistant?.tool_calls?.[0]?.function.name).toBe('read_claims');
    expect(assistant?.tool_calls?.[0]?.function.arguments).toBe(JSON.stringify({ root: '/lab' }));
    expect(sent.filter((one) => one.role === 'tool').length).toBe(1);

    expect(run.state).toBe('answered');
    expect(run.entries.some((entry) => entry.kind === 'operation' && entry.data['tool'] === 'read_claims')).toBe(true);
    const header = run.entries[0] === undefined ? null : headerOf(run.entries[0]);
    expect(header?.provider).toBe('local');
    expect(header?.model).toBe('stub-1b');
    expect(deltas.join('')).toContain('No claim has been judged');
  });
});

describe('no provider at all', () => {
  it('runs the script and says it is a script, in the catalogue and in the record', async () => {
    const model = await resolveOperationModel({ root: workspace, ceiling: 'numeric' }, { profile: path.join(workspace, 'profile'), ledger });
    expect(model.scripted).toBe(true);
    expect(model.name).toBe('scripted');
    expect(model.sentence).toContain('script, not a model');
    expect(model.sentence).toContain('No model connected');

    const started = startOperationRun({ prompt: 'Anything?', root: workspace }, { provider: model.provider, tools, transcript: code.transcript, policy: POLICY });
    const run = await started.done;
    const header = run.entries[0] === undefined ? null : headerOf(run.entries[0]);
    expect(header?.provider).toBe('scripted');
    expect(header?.model).toBe('scripted-v1');
    expect(bodies.length).toBe(0);
  });

  it('still runs the script when a hosted provider is configured without a key, and says where the key goes', async () => {
    vi.stubEnv('KEPLER_AGENT_PROVIDER', 'openai');
    vi.stubEnv('KEPLER_AGENT_MODEL', 'gpt-anything');
    vi.stubEnv('KEPLER_AGENT_BASE_URL', baseUrl);

    const model = await resolveOperationModel({ root: workspace, ceiling: 'numeric' }, { profile: path.join(workspace, 'profile'), ledger });
    expect(model.scripted).toBe(true);
    expect(model.sentence).toContain('openai/gpt-anything is configured');
    expect(model.sentence).toContain('operations pane');
    expect(bodies.length).toBe(0);
  });
});
