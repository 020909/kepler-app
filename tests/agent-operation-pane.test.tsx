/**
 * The operation pane proves the run, not the model.
 *
 * One row per call, prose and calls as different rows, the gate's verdict on each answer, and a stop
 * that keeps the record — and then the record read back, which is the claim that a stopped run still
 * stands. The bridge is a stub here: what a person sees is what the main process streamed, so this
 * test is about the surface telling the truth about the stream rather than about the loop.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TranscriptEntry } from '../src/shared/code.ts';
import type { OperationCatalogueView, OperationRun } from '../src/shared/operation.ts';
import { OperationPane } from '../src/renderer/src/components/OperationPane.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CATALOGUE: OperationCatalogueView = {
  tools: [
    {
      name: 'read_take_table',
      description: 'Read the take table of the open dataset.',
      input: { type: 'object', properties: {}, required: [] },
      channel: 'kepler:takes:table',
      surface: 'the takes panel',
      toolClass: 'operation',
    },
  ],
  provider: 'anthropic',
  scripted: false,
  sentence: 'this run is a script, not a model: add a key in the agent pane to run one.',
  ceiling: 'numeric',
};

/** The run's id, which is what the pane filters the shared stream by. */
const RUN = 'o-1';

function entry(seq: number, kind: TranscriptEntry['kind'], say: string, data: Record<string, unknown> = {}): TranscriptEntry {
  return { seq, runId: RUN, at: `2026-11-30T00:00:0${seq}.000Z`, kind, say, data };
}

const START = entry(1, 'run-start', 'run started: read the table', {
  prompt: 'read the table',
  root: null,
  provider: 'scripted',
  model: 'scripted-v1',
  producer: 'typed-operation',
  claimable: true,
  ceiling: 'numeric',
});

const SAID = entry(2, 'prose', 'Reading the table.');

const OBSERVED = entry(3, 'operation', 'read_take_table answered in 7 ms · gate allowed it as numeric', {
  id: 'c1',
  tool: 'read_take_table',
  args: { root: '/tmp/demo' },
  surface: 'the takes panel',
  channel: 'kepler:takes:table',
  gate: { classification: 'numeric', ceiling: 'numeric', allowed: true, bytes: 12 },
  outcome: 'observed',
  observation: '[{"episode":1}]',
  refusal: null,
  ms: 7,
});

const BLOCKED = entry(4, 'operation', 'read_claims was read and withheld: above the ceiling', {
  id: 'c2',
  tool: 'read_claims',
  args: { root: '/tmp/demo' },
  surface: 'the brief',
  channel: 'kepler:claims:read',
  gate: { classification: 'raw', ceiling: 'numeric', allowed: false, bytes: 900 },
  outcome: 'blocked',
  observation: '{"pins":[{"name":"policy","value":"/Users/aly/run/policy.pt"}]}',
  refusal: 'this answer is raw and this project permits numeric, so the model was not shown it.',
  ms: 3,
});

let container: HTMLDivElement;
let root: Root;
let listener: ((incoming: TranscriptEntry) => void) | null;
let cancelled: string[];
let started: number;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  listener = null;
  cancelled = [];
  started = 0;
  useKeplerStore.setState({ operationOpen: true });
  (window as unknown as { kepler: unknown }).kepler = {
    operationCatalogue: async () => CATALOGUE,
    operationRun: async () => {
      started += 1;
      return { id: RUN };
    },
    operationCancel: async (id: string) => {
      cancelled.push(id);
      return { stopped: true, sentence: null };
    },
    operationRecord: async (): Promise<OperationRun> => ({
      id: RUN,
      startedAt: '2026-11-30T00:00:00.000Z',
      endedAt: '2026-11-30T00:00:09.000Z',
      header: {
        prompt: 'read the table',
        root: null,
        provider: 'scripted',
        model: 'scripted-v1',
        producer: 'typed-operation',
        claimable: true,
        ceiling: 'numeric',
      },
      state: 'cancelled',
      entries: [START, SAID, OBSERVED, entry(9, 'run-end', 'the run was stopped', { state: 'cancelled' })],
    }),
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
  useKeplerStore.setState({ operationOpen: false });
  delete (window as unknown as { kepler?: unknown }).kepler;
});

async function mount(): Promise<void> {
  await act(async () => root.render(<OperationPane />));
}

async function send(value: TranscriptEntry): Promise<void> {
  await act(async () => listener?.(value));
}

/** Starts a run, which is what gives the pane the id it filters the stream by. */
async function run(): Promise<void> {
  await act(async () => {
    const field = container.querySelector('.operation-prompt') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(field, 'Read the take table and tell me how many takes are unjudged.');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    (container.querySelector('.operation-primary') as HTMLButtonElement).click();
  });
}

describe('the pane shows what was said and what was done', () => {
  it('names the catalogue it is driving, and the ceiling the gate holds it to', async () => {
    await mount();
    const fact = container.querySelector('[data-operation-provider]');
    /** Both halves of the catalogue are counted, because the pane offers both. */
    expect(fact?.textContent).toBe('anthropic');
    expect(fact?.getAttribute('title')).toBe('1 tools · anthropic · ceiling numeric');
  });

  it('draws prose and a call as different rows', async () => {
    await mount();
    await run();
    await send(START);
    await send(SAID);
    await send(OBSERVED);

    const said = container.querySelector('[data-operation-kind="prose"]');
    expect(said?.textContent).toBe('Reading the table.');

    const call = container.querySelector('[data-operation-kind="call"]');
    expect(call?.getAttribute('data-operation-tool')).toBe('read_take_table');
    expect(call?.getAttribute('data-operation-outcome')).toBe('observed');
    expect(call?.getAttribute('data-operation-gate')).toBe('allowed');
    expect(call?.getAttribute('data-operation-ms')).toBe('7');
    // The surface travels with the row: a call that cannot name its button has no business being shown.
    expect(call?.textContent).toContain('the takes panel');
  });

  it('shows a refusal from the gate, and the observation the model was not shown', async () => {
    await mount();
    await run();
    await send(BLOCKED);
    const call = container.querySelector('[data-operation-kind="call"]');
    expect(call?.getAttribute('data-operation-gate')).toBe('blocked');
    expect(call?.getAttribute('data-operation-outcome')).toBe('blocked');
    expect(call?.querySelector('.operation-gate')?.textContent).toBe('gate refused · raw over numeric');
    // The sentence the model was given is what a person reads; the answer stays in the record beside it.
    expect(call?.textContent).toContain('the model was not shown it');
  });

  it('drops a row from another run, because the stream carries every producer', async () => {
    await mount();
    await run();
    await send({ ...OBSERVED, runId: 'o-somebody-else' });
    expect(container.querySelectorAll('[data-operation-kind="call"]')).toHaveLength(0);
    await send(OBSERVED);
    expect(container.querySelectorAll('[data-operation-kind="call"]')).toHaveLength(1);
  });
});

describe('stopping and reading the record back', () => {
  it('stops the run that is going and leaves the rows on screen', async () => {
    await mount();
    await run();
    await send(OBSERVED);

    const stop = container.querySelector('[data-operation-action="stop"]') as HTMLButtonElement;
    expect(stop.disabled).toBe(false);
    await act(async () => stop.click());
    expect(started).toBe(1);
    expect(cancelled).toEqual([RUN]);
    // Nothing was cleared: a stop ends the run, it does not erase it.
    expect(container.querySelectorAll('[data-operation-kind="call"]')).toHaveLength(1);
  });

  it('reads the same run back from the transcript, which is what a stopped record has to survive', async () => {
    await mount();
    const record = container.querySelector('[data-operation-action="record"]') as HTMLButtonElement;
    // The button needs the run's id, so it is only live once a run was started.
    expect(record.disabled).toBe(true);

    await run();
    await send(SAID);
    await send(entry(5, 'run-end', 'the run was stopped', { state: 'cancelled' }));
    expect(container.querySelector('[data-operation="pane"]')?.getAttribute('data-operation-source')).toBe('live');
    expect(container.querySelector('[data-operation="pane"]')?.getAttribute('data-operation-state')).toBe('cancelled');

    expect(record.disabled).toBe(false);
    await act(async () => record.click());

    expect(container.querySelector('[data-operation="pane"]')?.getAttribute('data-operation-source')).toBe('record');
    expect(container.querySelector('[data-operation="pane"]')?.getAttribute('data-operation-state')).toBe('cancelled');
    expect(container.querySelectorAll('[data-operation-kind="call"]')).toHaveLength(1);
  });
});
