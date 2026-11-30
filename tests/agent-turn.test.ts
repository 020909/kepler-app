// @vitest-environment node
/**
 * The agent as a system: the brief it acts from, the repair discipline that stops it thrashing, and
 * the one thing the product must not be able to do — print a number as if a tool returned it.
 *
 * Everything runs through the real loop, the real catalogue, the real gate and the real transcript.
 * What is replaced is the model's judgement: `ScriptedProvider` replays a fixed sequence, so each
 * assertion is about the harness rather than about the weather on one afternoon.
 *
 * The question at the centre is the acceptance the brief names: *what failed in episode 88?* It is
 * answered from `fixtures/published/diffusion_pusht`, a real published evaluation with 500 episodes,
 * in which episode 88 really failed and 173 of the 500 really did. A model that answers with a
 * different number is not trusted — its figure is labelled as its own, in the record and in front of
 * the person.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProjectPolicy } from '../src/shared/ai.ts';
import type { AgentCompletion } from '../src/shared/operation.ts';
import { provenanceOf, stateOf } from '../src/shared/operation.ts';
import { Ledger } from '../src/main/ai/ledger.ts';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { CodeHost } from '../src/main/code/host.ts';
import { DesignBook } from '../src/main/designs/index.ts';
import { FitRunner } from '../src/main/fit/index.ts';
import { createIpcRegistrars, type IpcDeps } from '../src/main/ipc/registry.ts';
import { Launcher } from '../src/main/launch/index.ts';
import { systemPrompt } from '../src/main/operation/prompt.ts';
import { ScriptedProvider } from '../src/main/operation/provider.ts';
import { checkProvenance, statedNumbers } from '../src/main/operation/provenance.ts';
import { REPAIR_ATTEMPTS, RepairWatch, failureNote, normalise } from '../src/main/operation/repair.ts';
import { startOperationRun } from '../src/main/operation/runtime.ts';
import type { AgentTool } from '../src/main/operation/tools.ts';
import { RigSession } from '../src/main/rig/session.ts';
import { SearchIndex } from '../src/main/search/index.ts';
import { SweepBook } from '../src/main/sweep/index.ts';
import { TakeQueryBook } from '../src/main/takes/index.ts';
import { TerminalHost } from '../src/main/terminal/index.ts';

/** The product's default ceiling. An answer carrying an absolute path is above it, at `numeric`. */
const POLICY: ProjectPolicy = { ceiling: 'numeric', providers: [], model: '', baseUrl: null, dailyTokens: 0 };
/** The same policy with prose permitted, which a run whose reads carry paths has to be given. */
const POLICY_RAW: ProjectPolicy = { ...POLICY, ceiling: 'raw' };

/** The published evaluation this suite answers questions against. */
const PUBLISHED = path.resolve('fixtures/published');

let workspace: string;
let ledger: Ledger;
let code: CodeHost;
let attempts: AttemptBook;
let designs: DesignBook;
let sweeps: SweepBook;
let search: SearchIndex;
let tools: readonly AgentTool[];

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-turn-'));
  ledger = new Ledger(path.join(workspace, 'profile', 'kepler.db'));
  attempts = new AttemptBook({ file: path.join(workspace, 'profile', 'attempts.db') });
  designs = new DesignBook({ file: path.join(workspace, 'profile', 'designs.db') });
  sweeps = new SweepBook(path.join(workspace, 'profile', 'sweeps.db'));
  search = new SearchIndex({ file: path.join(workspace, 'profile', 'search.db') });
  code = new CodeHost({
    file: path.join(workspace, 'profile', 'kepler.db'),
    rulesFile: path.join(workspace, 'profile', 'agent-rules.json'),
    emit: () => undefined,
  });
  const deps: IpcDeps = {
    userData: workspace,
    home: workspace,
    ledger,
    code,
    launcher: new Launcher({ book: attempts }),
    attempts,
    terminal: new TerminalHost({
      file: path.join(workspace, 'profile', 'terminal.db'),
      spawn: () => {
        throw new Error('the agent suite opens no shell');
      },
    }),
    rigs: new RigSession({
      userData: workspace,
      open: async () => ({ ok: false, refusal: 'the agent suite connects no rig' }),
    }),
    designs,
    sweeps,
    sweepRunner: {
      submit: async () => {
        throw new Error('the agent suite runs no sweep');
      },
      poll: async () => {
        throw new Error('the agent suite runs no sweep');
      },
      score: async () => {
        throw new Error('the agent suite measures nothing');
      },
    },
    fits: new FitRunner({
      book: attempts,
      driverFor: async () => {
        throw new Error('the agent suite submits no fit');
      },
    }),
    search: { index: search, rows: async () => [], verdictsAt: () => [], cwdOf: () => null },
    takes: new TakeQueryBook(path.join(workspace, 'profile', 'take-queries.json')),
    sightings: async () => new Map(),
    score: async () => {
      throw new Error('the agent suite measures nothing');
    },
    basePython: () => null,
    corpusRigs: {
      read: async () => new Map(),
      write: async () => {
        throw new Error('the agent suite records no rig');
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

/** One run, against a script, with everything the pane would have seen collected. */
async function runScript(
  script: readonly AgentCompletion[],
  input: { readonly prompt: string; readonly root?: string | null; readonly policy?: ProjectPolicy } = { prompt: 'a question' },
): Promise<{
  readonly provider: ScriptedProvider;
  readonly run: Awaited<ReturnType<typeof startOperationRun>['done']>;
  readonly deltas: readonly string[];
}> {
  const provider = new ScriptedProvider(script);
  const deltas: string[] = [];
  const started = startOperationRun(
    { prompt: input.prompt, root: input.root ?? null },
    {
      provider,
      tools,
      transcript: code.transcript,
      policy: input.policy ?? POLICY,
      onDelta: (text: string) => deltas.push(text),
    },
  );
  const run = await started.done;
  return { provider, run, deltas };
}

describe('the brief a model works from', () => {
  it('names every tool in the catalogue, with the surface and the refusal sentence each one owns', () => {
    const brief = systemPrompt(tools, '/a/folder');
    expect(tools.length).toBeGreaterThanOrEqual(12);
    for (const tool of tools) {
      expect(brief, `${tool.spec.name} is missing from the brief`).toContain(tool.spec.name);
      expect(brief, `${tool.spec.name}'s surface is missing`).toContain(tool.spec.surface);
      expect(brief, `${tool.spec.name}'s refusal sentence is missing`).toContain(tool.unexpected('the reason'));
    }
  });

  it('is generated, so a tool that left the catalogue leaves the brief too', () => {
    const without = tools.filter((one) => one.spec.name !== 'read_checkpoints');
    const brief = systemPrompt(without, null);
    expect(brief).not.toContain('read_checkpoints');
    expect(brief).toContain('read_take_table');
  });

  it('states each tool’s class, and what the class means for a verb', () => {
    const brief = systemPrompt(tools, '/a/folder');
    /** The class is on the tool line, so a model reads it beside the name rather than inferring it. */
    expect(brief).toContain(`1. ${tools[0]?.spec.name}(`);
    expect(brief).toContain(`· ${tools[0]?.spec.toolClass ?? 'operation'}`);
    expect(brief).toContain('a reviewed file edit is `code`');
    expect(brief).toContain('A ledger-countable result is `operation`');
    /** The rule that keeps a proposal from being reported as a finished change. */
    expect(brief).toContain('it is not done until they accept');
    expect(brief).toContain('Only an operation tool may produce something a claim cites');
  });

  it('carries the five honesty rules, each as an instruction rather than a mood', () => {
    const brief = systemPrompt(tools, '/a/folder');
    for (const rule of [
      'Never state a number a tool did not return',
      'Always name the environment a result was measured in',
      'Label generated data as generated',
      'Say what is absent rather than zero',
      'Stop and say what is missing rather than fabricate a step',
    ]) {
      expect(brief, `the brief lost: ${rule}`).toContain(rule);
    }
  });

  it('names the artefacts, and what makes a claim claimable', () => {
    const brief = systemPrompt(tools, '/a/folder');
    for (const artefact of ['A dataset', 'An episode', 'A scene', 'A policy', 'An attempt', 'A claim']) {
      expect(brief).toContain(artefact);
    }
    expect(brief).toContain('claimable only when the number came from a typed operation over a pinned set');
    expect(brief).toContain('recorded as incomplete naming what is absent');
  });

  it('states the repair budget as the number the loop enforces', () => {
    const brief = systemPrompt(tools, '/a/folder');
    expect(brief).toContain(`After ${REPAIR_ATTEMPTS} failing attempts`);
    // The number in the brief and the number in the code are one number.
    expect(REPAIR_ATTEMPTS).toBe(3);
  });

  it('tells the model the truth about its folder, and about having none', () => {
    expect(systemPrompt(tools, '/a/folder')).toContain('The open folder is /a/folder.');
    expect(systemPrompt(tools, null)).toContain('No folder is open in this run');
  });
});

describe('the repair loop', () => {
  it('stops after the stated number of failing attempts and says what was tried', () => {
    const watch = new RepairWatch();
    const verdicts = ['one', 'two', 'three', 'four'].map((word) =>
      watch.note({ tool: 'read_take_table', args: { root: `/tmp/${word}` }, kind: 'failure', sentence: `the read ${word} broke` }),
    );
    expect(verdicts.slice(0, REPAIR_ATTEMPTS).every((one) => !one.stop)).toBe(true);
    const last = verdicts[REPAIR_ATTEMPTS];
    if (last === undefined || !last.stop) throw new Error('the budget did not stop the loop');
    expect(last.sentence).toContain(`stopped after ${REPAIR_ATTEMPTS} failing attempts`);
    expect(last.sentence).toContain('the read one broke');
    expect(last.sentence).toContain('the read three broke');
  });

  it('catches the same failure twice, across a new path and a new duration', () => {
    const watch = new RepairWatch();
    const first = watch.note({
      tool: 'read_outcomes',
      args: { root: '/tmp/run-1' },
      kind: 'failure',
      sentence: 'cannot read outcomes here: this folder holds no evaluation (ENOENT /tmp/run-1/eval_info.json after 812 ms)',
    });
    expect(first.stop).toBe(false);
    const second = watch.note({
      tool: 'read_outcomes',
      args: { root: '/tmp/run-2' },
      kind: 'failure',
      sentence: 'cannot read outcomes here: this folder holds no evaluation (ENOENT /tmp/run-2/eval_info.json after 1,204 ms)',
    });
    if (!second.stop) throw new Error('a repeated failure did not stop the loop');
    expect(second.sentence).toContain('the same failure came back twice');
    expect(second.sentence).toContain('cannot read outcomes here');
  });

  it('normalises what changes between two identical attempts, and nothing else', () => {
    expect(normalise('no file at /tmp/a/x.json after 12 ms')).toBe('no file at <path> after <duration>');
    expect(normalise('no file at /tmp/b/y.json after 900 ms')).toBe('no file at <path> after <duration>');
    expect(normalise('the folder holds no take table')).toBe('the folder holds no take table');
  });

  it('tells a refusal from a failure in the sentence the model reads', () => {
    expect(failureNote('refusal', 2)).toContain('This is the product refusing, not the call failing');
    expect(failureNote('refusal', 2)).toContain('Repeating this call unchanged will refuse again');
    expect(failureNote('failure', 2)).toContain('This is the call failing, not a refusal');
    expect(failureNote('failure', 2)).toContain('2 failing attempts left');
    expect(failureNote('failure', 1)).toContain('1 failing attempt left');
  });

  it('ends a run that repeats one refused call, and keeps the sentence that stopped it', async () => {
    const { provider, run } = await runScript([
      { text: 'Reading the takes.', toolCalls: [{ id: 'c1', name: 'read_take_table', arguments: {} }] },
      { text: 'Reading them again.', toolCalls: [{ id: 'c2', name: 'read_take_table', arguments: {} }] },
      { text: 'and a third time', toolCalls: [{ id: 'c3', name: 'read_take_table', arguments: {} }] },
    ]);

    expect(run.state).toBe('capped');
    expect(provider.turns).toBe(2);
    const refused = run.entries.find((entry) => entry.kind === 'refusal');
    expect(refused?.say).toContain('the same failure came back twice');
    expect(run.entries[run.entries.length - 1]?.say).toBe(refused?.say);
    /** The model was told which kind of sentence it had, not merely that something went wrong. */
    const secondTurn = provider.seen[1]?.find((message) => message.role === 'tool');
    expect(secondTurn?.content).toContain('This is the product refusing, not the call failing');
  });

  it('says how many attempts are left, so a model can stop rather than be stopped', async () => {
    const { provider } = await runScript([
      { text: 'one', toolCalls: [{ id: 'c1', name: 'read_take_table', arguments: {} }] },
      { text: 'two', toolCalls: [{ id: 'c2', name: 'read_claims', arguments: { root: '/tmp/nowhere-at-all' } }] },
      { text: 'done', toolCalls: [] },
    ]);
    const first = provider.seen[1]?.find((message) => message.role === 'tool');
    expect(first?.content).toContain(`${REPAIR_ATTEMPTS - 1} failing attempts left`);
  });
});

describe('a number no tool returned', () => {
  it('reads dates, clock times and identifiers as something other than measurements', () => {
    const stated = statedNumbers('On 2025-11-24 at 10:05 the run x86_64 took episode 88 with seed 1088 and 65.4% of 500.');
    expect(stated.map((one) => one.text)).toEqual(['88', '1088', '65.4', '500']);
  });

  it('backs a number a tool returned, a length a tool returned, and a tally of a returned flag', () => {
    const observation = JSON.stringify({
      root: '/lab',
      evaluations: [{ rollouts: 500, failed: [[0, false], [9, true], [88, true]] }],
    });
    const verdict = checkProvenance('Episode 88 failed, and 2 of the 3 rows in this read failed too.', [observation]);
    expect(verdict.ok, verdict.sentence).toBe(true);
    expect(verdict.checked).toBeGreaterThan(0);
  });

  it('labels a figure nothing returned as the model\'s own', () => {
    const observation = JSON.stringify({ rollouts: 500, failed: [[88, true]] });
    const verdict = checkProvenance('Episode 88 failed; the success rate was 65.4% over 500 episodes.', [observation]);
    expect(verdict.ok).toBe(false);
    expect(verdict.unbacked).toContain('65.4');
    expect(verdict.sentence).toContain('no tool returned');
    expect(verdict.sentence).toContain('read those as the model\'s, not the record\'s');
  });

  it('answers "what failed in episode 88?" from the record, with the record\'s numbers', async () => {
    const answer =
      'Episode 88 failed. In the published evaluation of 500 episodes at ' +
      'fixtures/published/diffusion_pusht, 173 failed as well. The read names no per-episode reward, so I have no ' +
      'number for how badly it failed.';
    const { run } = await runScript(
      [
        { text: 'Reading the outcomes.', toolCalls: [{ id: 'c1', name: 'read_outcomes', arguments: { root: PUBLISHED } }] },
        { text: answer, toolCalls: [] },
      ],
      { prompt: 'what failed in episode 88?', root: PUBLISHED, policy: POLICY_RAW },
    );

    expect(run.state).toBe('answered');
    const verdict = provenanceOf(run.entries[run.entries.length - 1]!);
    expect(verdict?.ok, verdict?.sentence).toBe(true);
    expect(verdict?.checked).toBeGreaterThanOrEqual(3);
    /** The tool really was called, and episode 88 really is a failure in this record. */
    const call = run.entries.find((entry) => entry.kind === 'operation');
    expect(call?.data['tool']).toBe('read_outcomes');
    expect(call?.data['outcome']).toBe('observed');
    expect(String(call?.data['observation'])).toContain('[88,true]');
  });

  it('refuses to pass a plausible-but-wrong figure off as the record\'s', async () => {
    const fabricated = 'Episode 88 succeeded, and 173 of the 500 episodes failed — a 31.2% success rate.';
    const { provider, run } = await runScript(
      [
        { text: 'Reading the outcomes.', toolCalls: [{ id: 'c1', name: 'read_outcomes', arguments: { root: PUBLISHED } }] },
        { text: fabricated, toolCalls: [] },
        { text: fabricated, toolCalls: [] },
      ],
      { prompt: 'what failed in episode 88?', root: PUBLISHED, policy: POLICY_RAW },
    );

    const verdict = provenanceOf(run.entries[run.entries.length - 1]!);
    expect(verdict?.ok).toBe(false);
    expect(verdict?.unbacked).toContain('31.2');
    /** The record says so itself, in a row, so a reader of the transcript is not left to infer it. */
    const correction = run.entries.find((entry) => entry.kind === 'refusal');
    expect(correction?.say).toContain('no tool returned');
    /** The model was asked to correct it from the tools before the answer was taken. */
    const asked = provider.seen[2]?.filter((message) => message.role === 'user').at(-1);
    expect(asked?.content).toContain('Correct the answer using only numbers a tool returned');
    /** One correction, never a second: the loop is bounded, not hopeful. */
    expect(provider.turns).toBe(3);
  });

  it('takes the corrected answer, and stops asking once it is right', async () => {
    const { provider, run } = await runScript(
      [
        { text: 'Reading the outcomes.', toolCalls: [{ id: 'c1', name: 'read_outcomes', arguments: { root: PUBLISHED } }] },
        { text: 'Episode 88 failed — a 31.2% success rate overall.', toolCalls: [] },
        { text: 'Episode 88 failed. 173 of the 500 rows say success false.', toolCalls: [] },
      ],
      { prompt: 'what failed in episode 88?', root: PUBLISHED, policy: POLICY_RAW },
    );

    const verdict = provenanceOf(run.entries[run.entries.length - 1]!);
    expect(verdict?.ok, verdict?.sentence).toBe(true);
    expect(run.state).toBe('answered');
    expect(provider.turns).toBe(3);
    /** The answer that landed is the corrected one, not the first one. */
    const prose = run.entries.filter((entry) => entry.kind === 'prose').map((entry) => entry.say);
    expect(prose[prose.length - 1]).toContain('173 of the 500');
  });
});

describe('the experience while it works', () => {
  it('streams the prose before the row lands, and writes the row once', async () => {
    const order: string[] = [];
    const provider = new ScriptedProvider([
      { text: 'Nothing in this folder is judged yet.', toolCalls: [] },
    ]);
    const started = startOperationRun(
      { prompt: 'what is judged?', root: null },
      {
        provider,
        tools,
        transcript: code.transcript,
        policy: POLICY,
        onDelta: (text: string) => order.push(`delta:${text}`),
        onEntry: (entry) => order.push(`row:${entry.kind}`),
      },
    );
    const run = await started.done;

    const firstDelta = order.findIndex((one) => one.startsWith('delta:'));
    const proseRow = order.indexOf('row:prose');
    expect(firstDelta).toBeGreaterThanOrEqual(0);
    expect(proseRow).toBeGreaterThan(firstDelta);
    /** One row for the whole answer, however many chunks it arrived in. */
    expect(order.filter((one) => one === 'row:prose')).toHaveLength(1);
    const joined = order.filter((one) => one.startsWith('delta:')).map((one) => one.slice('delta:'.length)).join('');
    const prose = run.entries.filter((entry) => entry.kind === 'prose').map((entry) => entry.say).join('');
    expect(joined).toBe(prose);
    expect(stateOf(run.entries)).toBe('answered');
  });
});
