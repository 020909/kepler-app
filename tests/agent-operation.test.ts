// @vitest-environment node
/**
 * The operation surface, proved with a fake model.
 *
 * A real model is a different answer every run, so a test that passes against one proves the test
 * passed that time. Everything here runs against a fixed script through the real loop, the real
 * catalogue and the real transcript — which is why the assertions can be exact: these calls, these
 * gate verdicts, this refusal sentence reaching the model, this record.
 *
 * The catalogue under test is the application's own: it is flattened out of the registrars that mount
 * the channels, so a tool that lost its surface would fail here rather than in front of a person. The
 * record under test is the application's own too — the same `TranscriptStore` the code surface writes.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { IpcMain } from 'electron';
import type { ProjectPolicy } from '../src/shared/ai.ts';
import type { AgentCompletion } from '../src/shared/operation.ts';
import { callOf, stateOf } from '../src/shared/operation.ts';
import { Ledger } from '../src/main/ai/ledger.ts';
import { CodeHost } from '../src/main/code/host.ts';
import { createIpcRegistrars, type IpcDeps } from '../src/main/ipc/registry.ts';
import { ScriptedProvider, gatewayTools, providerFromGateway } from '../src/main/operation/provider.ts';
import { readOperationRun, startOperationRun } from '../src/main/operation/runtime.ts';
import { tool, type AgentTool } from '../src/main/operation/tools.ts';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { DesignBook } from '../src/main/designs/index.ts';
import { FitRunner } from '../src/main/fit/index.ts';
import { Launcher } from '../src/main/launch/index.ts';
import { RigSession } from '../src/main/rig/session.ts';
import { SearchIndex } from '../src/main/search/index.ts';
import { SweepBook } from '../src/main/sweep/index.ts';
import { TakeQueryBook } from '../src/main/takes/index.ts';
import { TerminalHost } from '../src/main/terminal/index.ts';

/** The product's default ceiling: what a project permits before anything is configured. */
const POLICY: ProjectPolicy = { ceiling: 'numeric', providers: [], model: '', baseUrl: null, dailyTokens: 0 };

let workspace: string;
let ledger: Ledger;
let code: CodeHost;
let attempts: AttemptBook;
let designs: DesignBook;
let sweeps: SweepBook;
let search: SearchIndex;
let deps: IpcDeps;
let tools: readonly AgentTool[];

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-operation-'));
  ledger = new Ledger(path.join(workspace, 'profile', 'kepler.db'));
  attempts = new AttemptBook({ file: path.join(workspace, 'profile', 'attempts.db') });
  designs = new DesignBook({ file: path.join(workspace, 'profile', 'designs.db') });
  sweeps = new SweepBook(path.join(workspace, 'profile', 'sweeps.db'));
  search = new SearchIndex({ file: path.join(workspace, 'profile', 'search.db') });
  /** The record both surfaces write, in the same file as the ledger the claims read. */
  code = new CodeHost({
    file: path.join(workspace, 'profile', 'kepler.db'),
    rulesFile: path.join(workspace, 'profile', 'agent-rules.json'),
    emit: () => undefined,
  });
  const launcher = new Launcher({ book: attempts });
  deps = {
    userData: workspace,
    home: workspace,
    ledger,
    code,
    launcher,
    attempts,
    terminal: new TerminalHost({
      file: path.join(workspace, 'profile', 'terminal.db'),
      spawn: () => {
        throw new Error('the operation harness opens no shell');
      },
    }),
    rigs: new RigSession({
      userData: workspace,
      open: async () => ({ ok: false, refusal: 'the operation harness connects no rig' }),
    }),
    designs,
    sweeps,
    sweepRunner: {
      submit: async () => {
        throw new Error('the operation harness runs no sweep');
      },
      poll: async () => {
        throw new Error('the operation harness runs no sweep');
      },
      score: async () => {
        throw new Error('the operation harness measures nothing');
      },
    },
    fits: new FitRunner({
      book: attempts,
      driverFor: async () => {
        throw new Error('the operation harness submits no fit');
      },
    }),
    search: { index: search, rows: async () => [], verdictsAt: () => [], cwdOf: () => null },
    takes: new TakeQueryBook(path.join(workspace, 'profile', 'take-queries.json')),
    sightings: async () => new Map(),
    score: async () => {
      throw new Error('the operation harness measures nothing');
    },
    basePython: () => null,
    corpusRigs: {
      read: async () => new Map(),
      write: async () => {
        throw new Error('the operation harness records no rig');
      },
      checkpointOf: async () => null,
    },
    envProgress: () => undefined,
    sweepProgress: () => undefined,
    intakeProgress: () => undefined,
  };
  /** The application's catalogue, built the way the application builds it. */
  tools = createIpcRegistrars(deps).flatMap((group) => group.tools ?? []);
});

afterEach(async () => {
  code.close();
  search.close();
  sweeps.close();
  designs.close();
  attempts.close();
  ledger.close();
  await rm(workspace, { recursive: true, force: true });
});

describe('the catalogue is the registry', () => {
  it('holds the tools every registrar declared, and no tool nobody declared', () => {
    const names = tools.map((one) => one.spec.name);
    expect(names).toContain('read_take_table');
    expect(names).toContain('open_dataset');
    expect(names).toContain('read_verdicts');
    // A name twice would mean one surface silently shadowing another.
    expect(new Set(names).size).toBe(names.length);
  });

  it('gives every tool a surface a person can reach', () => {
    for (const one of tools) {
      expect(one.spec.surface.trim(), `${one.spec.name} names no surface`).not.toBe('');
      expect(one.spec.channel.startsWith('kepler:'), `${one.spec.name} names no channel`).toBe(true);
      expect(one.spec.description.length, `${one.spec.name} has no description for a model`).toBeGreaterThan(30);
    }
  });

  it('keeps the judgement channels out, because a verdict is the person\'s to record', () => {
    const channels = tools.map((one) => one.spec.channel);
    expect(channels).not.toContain('kepler:verdict:record');
    expect(channels).not.toContain('kepler:claim:file');
  });
});

describe('a scripted run, end to end', () => {
  it('records the calls, the gate verdicts and the refusal sentences the model was given', async () => {
    const root = path.join(workspace, 'a-folder-nothing-wrote');
    const script: readonly AgentCompletion[] = [
      {
        text: 'First, the judgements this folder carries.',
        toolCalls: [{ id: 'c1', name: 'read_verdicts', arguments: { root } }],
      },
      {
        text: 'Now two reads: one asks with no folder, one answers with a path in it.',
        toolCalls: [
          { id: 'c2', name: 'read_take_table', arguments: {} },
          { id: 'c3', name: 'read_outcomes', arguments: { root } },
        ],
      },
      { text: 'That is everything the script asked for.', toolCalls: [] },
    ];
    const provider = new ScriptedProvider(script);
    const started = startOperationRun(
      { prompt: 'What is in this folder?', root },
      { provider, tools, transcript: code.transcript, policy: POLICY },
    );
    const run = await started.done;
    const calls = run.entries.map(callOf).filter((call): call is NonNullable<typeof call> => call !== null);

    // 1. The calls, in the order the model made them.
    expect(calls.map((call) => call.tool)).toEqual(['read_verdicts', 'read_take_table', 'read_outcomes']);

    // 2. The gate's verdict on each answer.
    expect(calls[0]!.outcome).toBe('observed');
    expect(calls[0]!.gate).toMatchObject({ classification: 'numeric', allowed: true });
    // An empty list is numeric; an answer carrying an absolute path is not, and the ceiling is numeric.
    expect(calls[2]!.gate).toMatchObject({ allowed: false, ceiling: 'numeric' });
    expect(calls[2]!.outcome).toBe('blocked');
    // 3. The arguments were refused by name, and the sentence names what to supply.
    expect(calls[1]!.outcome).toBe('refused');
    expect(calls[1]!.refusal).toContain('needs `root`');

    // 4. The refusal sentences reached the model, in the tool messages of the next request.
    //
    // Since the repair loop landed, a sentence arrives with one line after it saying which kind of
    // sentence it is — a refusal from the product, or a failure of the call — so the assertion is a
    // prefix and the instruction beside it, which is a stronger claim than the bare equality it
    // replaces: the tool's own words are still first, unchanged.
    const last = provider.seen[provider.seen.length - 1] ?? [];
    const toolMessages = last.filter((message) => message.role === 'tool').map((message) => message.content);
    expect(toolMessages.find((one) => one.startsWith(calls[1]!.refusal!))).toBeDefined();
    expect(toolMessages.find((one) => one.startsWith(calls[1]!.refusal!))).toContain('This is the product refusing');
    expect(toolMessages).toContain(calls[2]!.refusal);
    expect(calls[2]!.refusal).toContain('this project permits numeric');
    // What came back is kept for the person even when the model was not shown it.
    expect(calls[2]!.observation).not.toBeNull();

    // 5. The record: the same rows, read back from the transcript rather than from memory.
    expect(run.state).toBe('answered');
    const replayed = readOperationRun(code.transcript, started.id);
    expect(replayed?.entries.map((entry) => entry.seq)).toEqual(run.entries.map((entry) => entry.seq));
    expect(replayed?.entries.map((entry) => entry.kind)).toEqual(run.entries.map((entry) => entry.kind));
    expect(run.header?.producer).toBe('typed-operation');
    expect(run.header?.claimable).toBe(true);
    // Every row says in a sentence what happened, because a person reads the sentences.
    for (const entry of run.entries) expect(entry.say.trim()).not.toBe('');
  });

  it('stops at the iteration ceiling with a sentence rather than going quiet', async () => {
    const loop: AgentCompletion[] = Array.from({ length: 40 }, (_unused, index) => ({
      text: '',
      toolCalls: [{ id: `c${index}`, name: 'read_verdicts', arguments: { root: workspace } }],
    }));
    const provider = new ScriptedProvider(loop);
    const started = startOperationRun(
      { prompt: 'Keep looking', root: workspace },
      { provider, tools, transcript: code.transcript, policy: POLICY, limits: { iterations: 3 } },
    );
    const run = await started.done;
    expect(run.state).toBe('capped');
    expect(provider.turns).toBe(3);
    // The record holds every round it took, not the one it wanted.
    expect(run.entries.filter((entry) => entry.kind === 'operation')).toHaveLength(3);
  });

  it('says there is no model rather than looking idle', async () => {
    const started = startOperationRun(
      { prompt: 'Anything', root: workspace },
      { provider: null, tools, transcript: code.transcript, policy: POLICY },
    );
    const run = await started.done;
    expect(run.state).toBe('failed');
    expect(run.entries[run.entries.length - 1]?.say).toContain('no model is configured');
  });
});

describe('stopping', () => {
  it('cuts the generation and leaves the rows it already wrote', async () => {
    const provider = new ScriptedProvider(
      [
        { text: 'A first look.', toolCalls: [{ id: 'c1', name: 'read_verdicts', arguments: { root: workspace } }] },
        { text: 'A second look.', toolCalls: [{ id: 'c2', name: 'read_verdicts', arguments: { root: workspace } }] },
      ],
      { delayMs: 20 },
    );
    /**
     * The stop is pressed the instant the first call lands — driven by the row rather than by a timer,
     * so the test is about the record and not about how fast this laptop is tonight.
     */
    let started: ReturnType<typeof startOperationRun> | null = null;
    started = startOperationRun(
      { prompt: 'Look twice', root: workspace },
      {
        provider,
        tools,
        transcript: code.transcript,
        policy: POLICY,
        onEntry: (entry) => {
          if (entry.kind === 'operation') started?.cancel();
        },
      },
    );
    const run = await started.done;

    expect(run.state).toBe('cancelled');
    // The second generation was never asked for: a stop that only shortened the list would be a pause.
    expect(provider.turns).toBe(1);
    const calls = run.entries.map(callOf).filter((call) => call !== null);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.outcome).toBe('observed');
    expect(stateOf(run.entries)).toBe('cancelled');
  });

  it('aborts the tool that is running, not just the next generation', async () => {
    /**
     * A harness tool: it is not in the application's catalogue (the test above proves the catalogue is
     * what the registrars declared), and it exists to prove the signal reaches the work itself.
     */
    let sawAbort = false;
    const slow: AgentTool = tool({
      name: 'harness-slow-read',
      description: 'A read that waits forever, so a stop has something in flight to stop.',
      channel: 'kepler:takes:table',
      surface: 'harness only',
      properties: {},
      call: (_args, context) =>
        new Promise((_resolve, reject) => {
          context.signal.addEventListener('abort', () => {
            sawAbort = true;
            reject(new Error('stopped'));
          });
        }),
      unexpected: (detail) => `the read failed: ${detail}`,
    });
    const provider = new ScriptedProvider([
      { text: '', toolCalls: [{ id: 'c1', name: 'harness-slow-read', arguments: {} }] },
    ]);
    const started = startOperationRun(
      { prompt: 'Wait', root: workspace },
      { provider, tools: [slow], transcript: code.transcript, policy: POLICY },
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    started.cancel();
    const run = await started.done;

    expect(sawAbort).toBe(true);
    expect(run.state).toBe('cancelled');
    expect(run.entries.map(callOf).find((call) => call !== null)?.outcome).toBe('stopped');
  });

  it('aborts a call that passes its ceiling and tells the model so', async () => {
    const hang: AgentTool = tool({
      name: 'harness-hang',
      description: 'A read that never returns, so the per-call ceiling has something to cross.',
      channel: 'kepler:takes:table',
      surface: 'harness only',
      properties: {},
      call: () => new Promise(() => undefined),
      unexpected: (detail) => `the read failed: ${detail}`,
    });
    const provider = new ScriptedProvider([
      { text: '', toolCalls: [{ id: 'c1', name: 'harness-hang', arguments: {} }] },
      { text: 'Understood.', toolCalls: [] },
    ]);
    const started = startOperationRun(
      { prompt: 'Hang', root: workspace },
      { provider, tools: [hang], transcript: code.transcript, policy: POLICY, limits: { callMs: 30 } },
    );
    const run = await started.done;

    const call = run.entries.map(callOf).find((one) => one !== null)!;
    expect(call.outcome).toBe('timeout');
    expect(call.refusal).toContain('did not answer within');
    const last = provider.seen[provider.seen.length - 1] ?? [];
    // The sentence, then the line that tells the model a ceiling is a failure rather than a refusal.
    expect(last.some((message) => message.content.startsWith(call.refusal!) && message.content.includes('This is the call failing'))).toBe(true);
    expect(run.state).toBe('answered');
  });
});

describe('the gateway is a collaborator, not a stub', () => {
  it('adapts the catalogue to the tool shape the gateway sends a provider', () => {
    const specs = tools.map((one) => one.spec);
    const sent = gatewayTools(specs);
    expect(sent).toHaveLength(specs.length);
    for (const [at, one] of sent.entries()) {
      const spec = specs[at]!;
      expect(one.name).toBe(spec.name);
      expect(one.description).toBe(spec.description);
      // The schema travels with its arguments, so a provider is told what to send, not merely that it may.
      expect(one.inputSchema['type']).toBe('object');
      expect(one.inputSchema['properties']).toEqual(spec.input.properties);
    }
  });

  it('drives a run from a completion handed over by the gateway', async () => {
    const seen: { messages: readonly { role: string; toolCalls?: readonly { name: string; arguments: string }[] }[]; tools: number }[] = [];
    const provider = providerFromGateway({ name: 'gateway', model: 'any' }, async (messages, sent) => {
      seen.push({ messages: messages.map((one) => ({ role: one.role, ...(one.toolCalls === undefined ? {} : { toolCalls: one.toolCalls }) })), tools: sent.length });
      if (seen.length === 1) {
        /** The gateway's own shape: a call's arguments are the JSON text the provider sent. */
        return { text: 'Looking.', toolCalls: [{ id: 'c1', name: 'read_verdicts', arguments: JSON.stringify({ root: workspace }) }] };
      }
      return { text: 'Nothing judged here.', toolCalls: [] };
    });
    const started = startOperationRun(
      { prompt: 'Anything judged?', root: workspace },
      { provider, tools, transcript: code.transcript, policy: POLICY },
    );
    const run = await started.done;

    expect(run.state).toBe('answered');
    expect(run.entries.some((entry) => entry.kind === 'prose' && entry.say === 'Looking.')).toBe(true);
    expect(seen[0]?.tools).toBe(tools.length);
    // The loop's second request carries the observation back to the model, which is the whole point.
    expect(seen[1]?.messages.length).toBeGreaterThan(seen[0]?.messages.length ?? 0);
    /**
     * And it carries the call the model asked for, with its arguments as JSON text again. A request
     * holding a tool result whose call is missing is refused by every hosted wire.
     */
    const assistant = seen[1]?.messages.find((one) => one.role === 'assistant');
    expect(assistant?.toolCalls).toEqual([{ id: 'c1', name: 'read_verdicts', arguments: JSON.stringify({ root: workspace }) }]);
  });

  it('turns a gateway refusal into a sentence rather than a stack trace', async () => {
    const provider = providerFromGateway({ name: 'gateway', model: 'any' }, async () => {
      throw new Error('no key is stored for openai, so this turn was refused');
    });
    const started = startOperationRun(
      { prompt: 'Anything', root: workspace },
      { provider, tools, transcript: code.transcript, policy: POLICY },
    );
    const run = await started.done;
    expect(run.state).toBe('failed');
    expect(run.entries[run.entries.length - 1]?.say).toContain('no key is stored for openai');
  });
});
