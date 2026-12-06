// @vitest-environment node
/**
 * The coordinator, proved with fake models and the real transcript.
 *
 * Four claims, one per test that would fail if the claim were only a comment: lanes share one
 * budget, a lane cannot call outside its remit, a stop reaches every lane, and the merge is the
 * plan's order rather than the finish order. The provider is a script because a real model is a
 * different answer each run, and the pass condition here is about the coordinator's arithmetic.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProjectPolicy } from '../src/shared/ai.ts';
import type { AgentCompletion } from '../src/shared/operation.ts';
import type { AgentProvider, AgentProviderRequest } from '../src/main/operation/provider.ts';
import { abortedError } from '../src/main/operation/provider.ts';
import { TranscriptStore } from '../src/main/transcript/index.ts';
import { readCoordinatedRun, startCoordinatedRun } from '../src/main/operation/coordinator.ts';
import { tool, type AgentTool } from '../src/main/operation/tools.ts';

const POLICY: ProjectPolicy = { ceiling: 'numeric', providers: [], model: '', baseUrl: null, dailyTokens: 0 };

let workspace: string;
let transcript: TranscriptStore;
let calls = 0;

const readTakeTable = tool({
  name: 'read_take_table',
  description: 'Read the take table for a folder, with one row per episode and its result.',
  channel: 'kepler:test:take-table',
  surface: 'the Take table drawer',
  properties: { root: { type: 'string', description: 'the dataset folder to read' } },
  required: ['root'],
  call: async () => {
    calls += 1;
    return { episodes: 4, failed: ['episode-0002'] };
  },
  unexpected: (detail) => `the take table could not be read: ${detail}`,
});

const inspect = tool({
  name: 'inspect_dataset',
  description: 'Inspect a dataset folder and answer its episode count and columns.',
  channel: 'kepler:test:inspect',
  surface: 'Data station',
  properties: { root: { type: 'string', description: 'the dataset folder to inspect' } },
  required: ['root'],
  call: async () => {
    calls += 1;
    return { episodes: 4 };
  },
  unexpected: (detail) => `the dataset could not be inspected: ${detail}`,
});

const forbidden = tool({
  name: 'test_model',
  description: 'Test a model on a benchmark. This spends GPU time and belongs to another lane.',
  channel: 'kepler:test:model',
  surface: 'Evaluate',
  properties: { model: { type: 'string', description: 'the checkpoint to test' } },
  required: ['model'],
  call: async () => {
    throw new Error('a forbidden tool was called');
  },
  unexpected: (detail) => `the model test failed: ${detail}`,
});

const tools: readonly AgentTool[] = [readTakeTable, inspect, forbidden];

/** A script: one completion per turn, with the lane's own title stamped into the answer. */
class LaneProvider implements AgentProvider {
  readonly name = 'script';
  readonly model = 'fixed';
  turns = 0;
  readonly aborted: string[] = [];

  constructor(
    private readonly make: (turn: number, lane: string) => AgentCompletion | Promise<AgentCompletion>,
    private readonly delayMs = 0,
  ) {}

  async complete(request: AgentProviderRequest): Promise<AgentCompletion> {
    this.turns += 1;
    const prompt = request.messages.find((message) => message.role === 'user')?.content ?? '';
    const lane = /## Your lane: (.+)/.exec(String(prompt))?.[1] ?? 'none';
    const turn = this.turns;
    if (this.delayMs > 0) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, this.delayMs);
        request.signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            this.aborted.push(lane);
            reject(abortedError());
          },
          { once: true },
        );
      });
    }
    return this.make(turn, lane);
  }
}

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-coordinator-'));
  transcript = new TranscriptStore(path.join(workspace, 'transcript.db'));
  calls = 0;
});

afterEach(async () => {
  transcript.close();
  await rm(workspace, { recursive: true, force: true });
});

const deps = (provider: AgentProvider, extra: Record<string, unknown> = {}) => ({
  provider,
  tools,
  transcript,
  policy: POLICY,
  ...extra,
});

describe('the coordinator', () => {
  it('stops the whole investigation when the shared round pool is spent, not once per lane', async () => {
    /** Every lane keeps asking for one read, so without one shared pool each lane would get two rounds. */
    const provider = new LaneProvider(() => ({
      text: '',
      toolCalls: [{ id: `c${String(calls)}`, name: 'inspect_dataset', arguments: { root: workspace } }],
    }));
    const started = startCoordinatedRun(
      { prompt: 'Look at this folder', root: workspace, roles: ['data-curator', 'sim-auditor'] },
      deps(provider, { limits: { iterations: 2 } }),
    );
    const run = await started.done;

    // The first lane takes both rounds; the second finds the pool empty and starts no generation.
    // Without the shared pool this would be four turns, two per lane, and still "capped".
    expect(provider.turns).toBe(2);
    expect(calls).toBe(2);
    expect(run.state).toBe('capped');
    expect(run.lanes.map((lane) => lane.role)).toEqual(['data-curator', 'sim-auditor']);
    expect(run.lanes.map((lane) => lane.calls)).toEqual([2, 0]);
    expect(run.lanes.every((lane) => lane.state === 'capped')).toBe(true);
    // Each lane's own record exists, and the parent points at it.
    for (const lane of run.lanes) {
      expect(readCoordinatedRun(transcript, lane.runId)?.header?.lane?.role).toBe(lane.role);
    }
  });

  it('refuses a tool outside a lane’s remit, and says which lane it is', async () => {
    let first = true;
    const provider = new LaneProvider(() => {
      if (first) {
        first = false;
        return { text: '', toolCalls: [{ id: 'c1', name: 'test_model', arguments: { model: 'act' } }] };
      }
      return { text: 'Nothing in my remit tests a model.', toolCalls: [] };
    });
    const started = startCoordinatedRun(
      { prompt: 'Should this checkpoint be retested?', root: workspace, roles: ['data-curator'] },
      deps(provider),
    );
    const run = await started.done;

    expect(run.state).toBe('answered');
    const lane = run.lanes[0]!;
    expect(lane.state).toBe('answered');
    expect(lane.allows).toContain('read_take_table');
    expect(lane.allows).not.toContain('test_model');
    const own = readCoordinatedRun(transcript, lane.runId)!;
    const refusal = own.entries.find((entry) => entry.kind === 'operation' && entry.data['outcome'] === 'refused');
    expect(String(refusal?.data['refusal'])).toContain('Data curator lane has no tool called `test_model`');
  });

  it('stops a lane that is still queued, and the later lane still runs', async () => {
    /** The first generation is slow enough that lane 1 is still queued when its Stop is pressed. */
    const provider = new LaneProvider(() => ({ text: 'The first lane answered.', toolCalls: [] }), 150);
    const started = startCoordinatedRun(
      { prompt: 'Stop the second job', root: workspace, roles: ['data-curator', 'sim-auditor', 'eval-judge'] },
      deps(provider),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(started.cancelLane(1)).toBe(true);
    const run = await started.done;

    /** No parent cancel: deleting the queued-lane set would let lane 1 start and answer, failing this. */
    expect(run.lanes.map((lane) => lane.state)).toEqual(['answered', 'cancelled', 'answered']);
    expect(run.lanes[1]?.runId).toBe('');
    expect(run.lanes[1]?.answer).toContain('stopped before this lane ran');
    // A position that does not exist, or one that already ended, is not a stop.
    expect(started.cancelLane(9)).toBe(false);
    expect(started.cancelLane(0)).toBe(false);
  });

  it('cascades one stop to every lane, including the one waiting its turn', async () => {
    const provider = new LaneProvider(() => ({ text: 'never reached', toolCalls: [] }), 5_000);
    const started = startCoordinatedRun(
      { prompt: 'Compare the two records', root: workspace, roles: ['data-curator', 'sim-auditor', 'eval-judge'], parallel: true },
      deps(provider),
    );
    /** Pressed after the first wave is in its generation, with the third lane still waiting. */
    await new Promise((resolve) => setTimeout(resolve, 30));
    started.cancel();
    const run = await started.done;

    expect(run.state).toBe('cancelled');
    expect(run.lanes.map((lane) => lane.state)).toEqual(['cancelled', 'cancelled', 'cancelled']);
    // The third lane never started; its sentence says so rather than reading like a failure.
    expect(run.lanes[2]?.answer).toContain('stopped before this lane ran');
    // Both started generations were aborted, not left running behind a resolved record.
    expect(provider.aborted.length).toBe(2);
  });

  it('stops a lane when the shared clock is what ran out', async () => {
    let clock = 0;
    const provider = new LaneProvider(() => {
      /** The first generation takes longer than the investigation was given. */
      clock += 400_000;
      return { text: '', toolCalls: [{ id: 'c1', name: 'inspect_dataset', arguments: { root: workspace } }] };
    });
    const started = startCoordinatedRun(
      { prompt: 'One lane, one clock', root: workspace, roles: ['data-curator'] },
      deps(provider, { millis: () => clock }),
    );
    const run = await started.done;

    expect(provider.turns).toBe(1);
    expect(run.state).toBe('capped');
    expect(run.lanes[0]?.answer).toContain('shared time');
    // Not one tool call left the second round: the clock, not the model, ended it.
    expect(calls).toBe(0);
  });

  it('runs at most two lanes at a time when they are planned in parallel', async () => {
    let active = 0;
    let peak = 0;
    const provider = new LaneProvider(() => {
      active += 1;
      peak = Math.max(peak, active);
      return new Promise<AgentCompletion>((resolve) => {
        setTimeout(() => {
          active -= 1;
          resolve({ text: 'done', toolCalls: [] });
        }, 30);
      });
    });
    const started = startCoordinatedRun(
      { prompt: 'All four at once', root: workspace, roles: ['data-curator', 'sim-auditor', 'eval-judge', 'patch-architect'], parallel: true },
      deps(provider),
    );
    const run = await started.done;

    expect(peak).toBe(2);
    expect(run.lanes.map((lane) => lane.state)).toEqual(['answered', 'answered', 'answered', 'answered']);
  });

  it('merges in the order the lanes were planned, not the order they finished', async () => {
    const finished: string[] = [];
    const provider = new LaneProvider(
      (turn, lane) => {
        // The second lane answers at once; the first one is held by a delay in its own call.
        if (lane === 'Data curator') {
          return new Promise<AgentCompletion>((resolve) => setTimeout(() => {
            finished.push(lane);
            resolve({ text: 'Data curator found four episodes.', toolCalls: [] });
          }, 80));
        }
        finished.push(lane);
        return { text: 'Simulation auditor found one divergence.', toolCalls: [] };
      },
      0,
    );
    const started = startCoordinatedRun(
      { prompt: 'Investigate the failure', root: workspace, roles: ['data-curator', 'sim-auditor'], parallel: true },
      deps(provider),
    );
    const run = await started.done;

    expect(finished).toEqual(['Simulation auditor', 'Data curator']);
    expect(run.lanes.map((lane) => lane.role)).toEqual(['data-curator', 'sim-auditor']);
    expect(run.lanes[0]?.answer).toContain('Data curator found');
    expect(run.lanes[1]?.answer).toContain('Simulation auditor found');
    expect(run.state).toBe('answered');
  });
});

