// @vitest-environment node
/**
 * A stop has to stop the request, not just the waiting.
 *
 * A cancelled turn that leaves a socket open and a token bill running is not cancelled, and no amount
 * of the loop reporting `cancelled` makes it so. This file proves the three links of that chain
 * separately and then together: the gateway closes the connection when its option's signal aborts, the
 * provider adapter passes the run's signal in, and a run stopped mid-generation is seen closing the
 * connection by the stub that was holding it open.
 *
 * The stub server is loopback only and never answers the hanging cases, which is the point: the only
 * thing that can end them is the abort.
 */
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ledger } from '../src/main/ai/ledger.ts';
import { complete, resetSession } from '../src/main/agent/gateway.ts';
import { ScriptedProvider } from '../src/main/operation/provider.ts';
import { providerFromGateway } from '../src/main/operation/provider.ts';
import { startOperationRun } from '../src/main/operation/runtime.ts';
import { goalTool } from './helpers/abort-tools.ts';

let server: ReturnType<typeof createServer> | null = null;
let baseUrl = '';
let workspace: string;
let ledger: Ledger;
/** How the server saw each request end: a clean end, or the client closing it. */
let closed: string[] = [];
/** How many requests the stub accepted; the abort waits for one so it always closes a live request. */
let received = 0;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-abort-'));
  ledger = new Ledger(path.join(workspace, 'kepler.db'));
  resetSession();
  closed = [];
  received = 0;
  server = createServer((request, response: ServerResponse) => {
    received += 1;
    request.on('close', () => closed.push(request.destroyed ? 'destroyed' : 'closed'));
    /**
     * Nothing is written and nothing is ended: the connection is held open until the client gives up,
     * so the only way out of this request is the signal reaching `fetch`.
     */
    void request.resume();
    void response;
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${String((server!.address() as AddressInfo).port)}`;
});

afterEach(async () => {
  ledger.close();
  await rm(workspace, { recursive: true, force: true });
  if (server !== null) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = null;
  }
});

/** Built per call: the port is only known once the stub is listening. */
const selection = (): { kind: 'openai'; model: string; baseUrl: string } => ({ kind: 'openai', model: 'stub-model', baseUrl });
const readSecret = async (): Promise<string> => '[redacted]';

describe('the gateway closes the connection on abort', () => {
  it('refuses the turn instead of waiting, and the server sees the request end', async () => {
    const controller = new AbortController();
    const started = Date.now();
    const turn = complete(
      {
        provider: selection(),
        messages: [{ role: 'user', content: 'why did the arm stall on take eight?' }],
        ceiling: 'raw',
        storage: 'this test’s key store',
        timeoutMs: 30_000,
        signal: controller.signal,
      },
      { ledger, readSecret },
    );
    // Wait until the stub has actually accepted the request: under a loaded suite the abort can
    // otherwise fire before the socket exists, and there is no live connection left to close.
    const accepted = Date.now() + 5_000;
    while (received === 0 && Date.now() < accepted) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    controller.abort();

    await expect(turn).rejects.toThrow(/nothing answered|abandoned/);
    expect(Date.now() - started).toBeLessThan(5_000);
    /**
     * The close is the server's event, which lands a tick after the client's rejection. Wait for it
     * rather than sleeping a fixed 100 ms: under a full-suite load the tick can arrive later, and a
     * test that fails from scheduling is not a test of the abort.
     */
    const deadline = Date.now() + 5_000;
    while (closed.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    // The stub held the socket: it is only closed because the abort reached the request.
    expect(closed.length).toBeGreaterThan(0);
  });

  it('refuses before opening a socket at all when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      complete(
        {
          provider: selection(),
          messages: [{ role: 'user', content: 'anything' }],
          ceiling: 'raw',
          storage: 'this test’s key store',
          timeoutMs: 5_000,
          signal: controller.signal,
        },
        { ledger, readSecret },
      ),
    ).rejects.toThrow();
    expect(closed).toHaveLength(0);
  });
});

describe('a run stopped mid-generation stops the request', () => {
  it('closes the connection the stub was holding and records the stop', async () => {
    const provider = providerFromGateway({ name: 'gateway', model: 'stub-model' }, (messages, tools, options) =>
      complete(
        {
          provider: selection(),
          messages: messages.map((message) => ({ role: message.role, content: message.content })),
          tools,
          ceiling: 'raw',
          storage: 'this test’s key store',
          timeoutMs: 30_000,
          signal: options.signal,
        },
        { ledger, readSecret },
      ),
    );
    const started = startOperationRun(
      { prompt: 'Look at the take table and tell me what failed.', root: workspace },
      {
        provider,
        tools: [goalTool()],
        transcript: new (await import('../src/main/transcript/index.ts')).TranscriptStore(path.join(workspace, 'kepler.db')),
        policy: { ceiling: 'raw', providers: [], model: '', baseUrl: null, dailyTokens: 0 },
        limits: { generationMs: 30_000 },
      },
    );
    /** Stopped while the request is open, which is the case the signal exists for. */
    await new Promise((resolve) => setTimeout(resolve, 120));
    started.cancel();
    const run = await started.done;

    expect(run.state).toBe('cancelled');
    expect(closed.length).toBeGreaterThan(0);
  });

  it('leaves a scripted provider’s stop exactly as it was, so the harness still proves the loop', async () => {
    /** Without a gateway there is no socket, and the loop's own cancellation is unchanged. */
    const provider = new ScriptedProvider([{ text: 'a look', toolCalls: [] }], { delayMs: 40 });
    const started = startOperationRun(
      { prompt: 'anything', root: workspace },
      {
        provider,
        tools: [goalTool()],
        transcript: new (await import('../src/main/transcript/index.ts')).TranscriptStore(path.join(workspace, 'kepler2.db')),
        policy: { ceiling: 'raw', providers: [], model: '', baseUrl: null, dailyTokens: 0 },
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
    started.cancel();
    const run = await started.done;
    expect(run.state).toBe('cancelled');
  });
});