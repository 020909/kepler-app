/**
 * The pane proves the run, not the model.
 *
 * One row per call, prose and calls as different rows, the gate's verdict on each answer, and a stop
 * that keeps the record — and then the record read back, which is the claim that a stopped run still
 * stands. The bridge is a stub here: what a person sees is what the main process streamed, so this
 * test is about the surface telling the truth about the stream rather than about the loop.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentCatalogueView, AgentEvent, AgentRunView } from '../src/shared/agent.ts';
import { AgentPane } from '../src/renderer/src/components/AgentPane.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CATALOGUE: AgentCatalogueView = {
  tools: [
    {
      name: 'read_take_table',
      description: 'Read the take table of the open dataset.',
      input: { type: 'object', properties: {}, required: [] },
      channel: 'kepler:takes:table',
      surface: 'the takes panel',
    },
  ],
  provider: 'scripted',
  ceiling: 'numeric',
};

function event(seq: number, kind: AgentEvent['kind'], extra: Partial<AgentEvent> = {}): AgentEvent {
  return { runId: 'a-1', seq, at: `2026-11-30T00:00:0${seq}.000Z`, kind, text: null, call: null, ...extra };
}

const OBSERVED = event(2, 'call', {
  call: {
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
  },
});

const BLOCKED = event(4, 'call', {
  call: {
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
  },
});

let container: HTMLDivElement;
let root: Root;
let listener: ((incoming: AgentEvent) => void) | null;
let cancelled: string[];
let started: number;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  listener = null;
  cancelled = [];
  started = 0;
  useKeplerStore.setState({ agentOpen: true });
  (window as unknown as { kepler: unknown }).kepler = {
    agentCatalogue: async () => CATALOGUE,
    agentRun: async () => {
      started += 1;
      return { id: 'a-1' };
    },
    agentCancel: async (id: string) => {
      cancelled.push(id);
      return { stopped: true, sentence: null };
    },
    agentRunRecord: async (): Promise<AgentRunView> => ({
      id: 'a-1',
      startedAt: '2026-11-30T00:00:00.000Z',
      endedAt: '2026-11-30T00:00:09.000Z',
      prompt: 'anything',
      root: null,
      provider: 'scripted',
      model: 'scripted-v1',
      producer: 'typed-operation',
      claimable: true,
      state: 'cancelled',
      events: [event(1, 'said', { text: 'Reading the table.' }), OBSERVED, event(3, 'cancelled', { text: 'the run was stopped' })],
    }),
    onAgentEvent: (incoming: (value: AgentEvent) => void) => {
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
  useKeplerStore.setState({ agentOpen: false });
  delete (window as unknown as { kepler?: unknown }).kepler;
});

async function mount(): Promise<void> {
  await act(async () => root.render(<AgentPane />));
}

async function send(value: AgentEvent): Promise<void> {
  await act(async () => listener?.(value));
}

/** Starts a run, which is what gives the pane the id it filters the stream by. */
async function run(): Promise<void> {
  await act(async () => {
    (container.querySelector('.agent-primary') as HTMLButtonElement).click();
  });
}

describe('the pane shows what was said and what was done', () => {
  it('names the catalogue it is driving, and the ceiling the gate holds it to', async () => {
    await mount();
    const fact = container.querySelector('[data-agent-provider]');
    expect(fact?.textContent).toBe('1 tools · scripted · ceiling numeric');
  });

  it('draws prose and a call as different rows', async () => {
    await mount();
    await run();
    await send(event(1, 'said', { text: 'Reading the table.' }));
    await send(OBSERVED);

    const said = container.querySelector('[data-agent-kind="said"]');
    expect(said?.textContent).toBe('Reading the table.');

    const call = container.querySelector('[data-agent-kind="call"]');
    expect(call?.getAttribute('data-agent-tool')).toBe('read_take_table');
    expect(call?.getAttribute('data-agent-outcome')).toBe('observed');
    expect(call?.getAttribute('data-agent-gate')).toBe('allowed');
    expect(call?.getAttribute('data-agent-ms')).toBe('7');
    // The surface travels with the row: a call that cannot name its button has no business being shown.
    expect(call?.textContent).toContain('the takes panel');
  });

  it('shows a refusal from the gate, and the observation the model was not shown', async () => {
    await mount();
    await run();
    await send(BLOCKED);
    const call = container.querySelector('[data-agent-kind="call"]');
    expect(call?.getAttribute('data-agent-gate')).toBe('blocked');
    expect(call?.getAttribute('data-agent-outcome')).toBe('blocked');
    expect(call?.querySelector('.agent-gate')?.textContent).toBe('gate refused · raw over numeric');
    // The sentence the model was given is what a person reads; the answer stays in the record beside it.
    expect(call?.textContent).toContain('the model was not shown it');
  });
});

describe('stopping and reading the record back', () => {
  it('stops the run that is going and leaves the rows on screen', async () => {
    await mount();
    await run();
    await send(OBSERVED);

    const stop = container.querySelector('[data-agent-action="stop"]') as HTMLButtonElement;
    expect(stop.disabled).toBe(false);
    await act(async () => stop.click());
    expect(started).toBe(1);
    expect(cancelled).toEqual(['a-1']);
    // Nothing was cleared: a stop ends the run, it does not erase it.
    expect(container.querySelectorAll('[data-agent-kind="call"]')).toHaveLength(1);
  });

  it('reads the same run back from the ledger, which is what a stopped record has to survive', async () => {
    await mount();
    const record = container.querySelector('[data-agent-action="record"]') as HTMLButtonElement;
    // The button needs the run's id, so it is only live once a run was started.
    expect(record.disabled).toBe(true);

    await run();
    await send(event(1, 'said', { text: 'Reading the table.' }));
    await send(event(2, 'cancelled', { text: 'the run was stopped' }));
    expect(container.querySelector('[data-agent="pane"]')?.getAttribute('data-agent-source')).toBe('live');

    expect(record.disabled).toBe(false);
    await act(async () => record.click());

    expect(container.querySelector('[data-agent="pane"]')?.getAttribute('data-agent-source')).toBe('record');
    expect(container.querySelector('[data-agent="pane"]')?.getAttribute('data-agent-state')).toBe('cancelled');
    expect(container.querySelectorAll('[data-agent-kind="call"]')).toHaveLength(1);
  });
});
