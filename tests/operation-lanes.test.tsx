/**
 * The lanes of one investigation, on screen.
 *
 * The coordinator's arithmetic is proved in `operation-coordinator.test.ts`; this file proves the
 * pane reads its record the way the plan wrote it: four places in plan order, each with its own
 * live state, its own calls folded underneath, a stop aimed at that lane alone, and the answer it
 * ended with. The bridge is a stub, because what a person sees is what the main process streamed.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TranscriptEntry } from '../src/shared/code.ts';
import type { OperationCatalogueView } from '../src/shared/operation.ts';
import { OperationPane } from '../src/renderer/src/components/OperationPane.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { AGENT_INVESTIGATE } from '../src/renderer/src/state/loop-actions.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CATALOGUE: OperationCatalogueView = {
  tools: [],
  provider: 'anthropic',
  scripted: false,
  sentence: 'a model is answering',
  ceiling: 'numeric',
};

const PARENT = 'c-1';

let container: HTMLDivElement;
let root: Root;
let listener: ((entry: TranscriptEntry) => void) | null;
let cancelledLanes: { id: string; index: number }[];

function entry(runId: string, seq: number, kind: TranscriptEntry['kind'], say: string, data: Record<string, unknown> = {}): TranscriptEntry {
  return { seq, runId, at: `2026-12-06T00:00:0${seq}.000Z`, kind, say, data };
}

const laneStart = (index: number, role: string) =>
  entry(`${PARENT}:lane-${index}`, 10 + index, 'run-start', `run started: lane ${index}`, {
    prompt: 'investigate',
    root: null,
    provider: 'anthropic',
    model: 'sonnet',
    producer: 'typed-operation',
    claimable: true,
    ceiling: 'numeric',
    lane: { index, role },
  });

const laneCall = (index: number) =>
  entry(`${PARENT}:lane-${index}`, 30 + index, 'operation', 'read_take_table answered in 5 ms', {
    id: `call-${index}`,
    tool: 'read_take_table',
    args: {},
    surface: 'the take table',
    channel: 'kepler:takes:table',
    gate: { classification: 'numeric', ceiling: 'numeric', allowed: true, bytes: 10 },
    outcome: 'observed',
    observation: '{"episodes":4}',
    refusal: null,
    ms: 5,
  });

const laneEnd = (index: number, state: string, answer: string) =>
  entry(`${PARENT}:lane-${index}`, 50 + index, 'run-end', answer, { state });

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  listener = null;
  cancelledLanes = [];
  useKeplerStore.setState({ operationOpen: true });
  (window as unknown as { kepler: unknown }).kepler = {
    operationCatalogue: async () => CATALOGUE,
    operationInvestigate: async () => ({ id: PARENT }),
    operationCancelLane: async (request: { id: string; index: number }) => {
      cancelledLanes.push(request);
      return { stopped: true, sentence: null };
    },
    onOperationEntry: (incoming: (value: TranscriptEntry) => void) => {
      listener = incoming;
      return () => {
        listener = null;
      };
    },
  };
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (window as unknown as { kepler?: unknown }).kepler;
});

async function mount(): Promise<void> {
  await act(async () => root.render(<OperationPane variant="thread" />));
}

async function investigate(): Promise<void> {
  await act(async () => {
    window.dispatchEvent(new CustomEvent(AGENT_INVESTIGATE, { detail: { prompt: 'why did the last run fail?' } }));
  });
  /** The invoke resolves a tick later; the lanes are already on screen as waiting. */
  await act(async () => undefined);
}

async function send(value: TranscriptEntry): Promise<void> {
  await act(async () => listener?.(value));
}

describe('a coordinated investigation in the thread', () => {
  it('plans four lanes in order, and says what each one is', async () => {
    await mount();
    await investigate();

    const section = container.querySelector('[data-operation-lanes]');
    expect(section?.getAttribute('data-operation-lanes')).toBe('4');
    const lanes = [...container.querySelectorAll('[data-operation-lane]')];
    expect(lanes.map((lane) => lane.getAttribute('data-lane-role'))).toEqual([
      'data-curator',
      'sim-auditor',
      'eval-judge',
      'patch-architect',
    ]);
    expect(lanes.map((lane) => lane.getAttribute('data-lane-state'))).toEqual(['waiting', 'waiting', 'waiting', 'waiting']);
    expect(lanes[0]?.textContent).toContain('Data curator');
  });

  it('names every planned lane failed when the investigation cannot start at all', async () => {
    (window as unknown as { kepler: { operationInvestigate: () => Promise<never> } }).kepler.operationInvestigate = async () => {
      throw new Error('the coordinator is offline');
    };
    await mount();
    await investigate();

    const lanes = [...container.querySelectorAll('[data-operation-lane]')];
    expect(lanes.map((lane) => lane.getAttribute('data-lane-state'))).toEqual(['failed', 'failed', 'failed', 'failed']);
    expect(container.textContent).toContain('the coordinator is offline');
  });

  it('holds a Stop pressed before the investigation has an id, then sends it', async () => {
    let release: (value: { id: string }) => void = () => undefined;
    (window as unknown as { kepler: { operationInvestigate: () => Promise<{ id: string }> } }).kepler.operationInvestigate = () =>
      new Promise((resolve) => {
        release = resolve;
      });
    await mount();
    await investigate();

    const lane = container.querySelector('[data-operation-lane="2"]');
    expect(lane?.getAttribute('data-lane-state')).toBe('waiting');
    await act(async () => (lane?.querySelector('[data-lane-cancel]') as HTMLButtonElement).click());
    expect(cancelledLanes).toEqual([]);

    await act(async () => {
      release({ id: PARENT });
      await Promise.resolve();
    });
    expect(cancelledLanes).toEqual([{ id: PARENT, index: 2 }]);
  });

  it('follows one lane live, keeps its calls under it, and stops only that lane', async () => {
    await mount();
    await investigate();
    await send(laneStart(1, 'sim-auditor'));
    await send(laneCall(1));

    const lane = container.querySelector('[data-operation-lane="1"]');
    expect(lane?.getAttribute('data-lane-state')).toBe('running');
    expect(lane?.querySelector('[data-operation-kind="call"]')?.getAttribute('data-operation-tool')).toBe('read_take_table');

    await act(async () => (lane?.querySelector('[data-lane-cancel]') as HTMLButtonElement).click());
    expect(cancelledLanes).toEqual([{ id: PARENT, index: 1 }]);
    // The other lanes were not touched by a stop aimed at one.
    expect(container.querySelector('[data-operation-lane="0"]')?.getAttribute('data-lane-state')).toBe('waiting');
  });

  it('merges the parent’s end row in plan order and prints each lane’s answer', async () => {
    await mount();
    await investigate();
    await send(laneStart(0, 'data-curator'));
    await send(laneCall(0));
    await send(laneEnd(0, 'answered', 'Four episodes, one failed: episode-0002.'));
    await send(laneStart(1, 'sim-auditor'));
    await send(laneEnd(1, 'capped', 'The shared budget ran out before the second rollout.'));
    await send(
      entry(PARENT, 99, 'run-end', 'the investigation finished: 1 of 4 lanes answered', {
        state: 'answered',
        lanes: [
          { index: 0, role: 'data-curator', runId: `${PARENT}:lane-0`, state: 'answered', answer: 'Four episodes, one failed: episode-0002.', calls: 1, allows: ['read_take_table'] },
          { index: 1, role: 'sim-auditor', runId: `${PARENT}:lane-1`, state: 'capped', answer: 'The shared budget ran out before the second rollout.', calls: 0, allows: ['scan_audit'] },
          { index: 2, role: 'eval-judge', runId: `${PARENT}:lane-2`, state: 'answered', answer: 'No number here supports a regression.', calls: 2, allows: ['read_run_sheet'] },
          { index: 3, role: 'patch-architect', runId: `${PARENT}:lane-3`, state: 'cancelled', answer: 'the investigation was stopped before this lane ran', calls: 0, allows: ['read_file'] },
        ],
      }),
    );

    expect(container.querySelector('[data-operation-lanes]')?.textContent).toContain('2 of 4 answered');
    const lanes = [...container.querySelectorAll('[data-operation-lane]')];
    expect(lanes.map((lane) => lane.getAttribute('data-lane-state'))).toEqual(['answered', 'capped', 'answered', 'cancelled']);
    expect(lanes[0]?.textContent).toContain('Four episodes, one failed');
    // Lane 0's live call survives the merge: the parent's end row names outcomes, not a second record.
    expect(lanes[0]?.querySelectorAll('[data-operation-kind="call"]').length).toBe(1);
    expect(lanes[1]?.textContent).toContain('shared budget ran out');
  });

  it('drops the side-panel shadow when the conversation is inline, which painted a box over light mode', () => {
    const css = readFileSync(join(process.cwd(), 'src/renderer/src/components/operation.css'), 'utf8');
    const inline = /:root:root \.operation\.operation-in-thread \{[\s\S]*?\n\}/.exec(css)?.[0] ?? '';
    expect(inline).toContain('background: transparent');
    expect(inline).toContain('box-shadow: none');
  });
});
