/**
 * What the pane shows while the agent works, and what it shows about the answer afterwards.
 *
 * Two questions a person watching has: *is it working or is it stuck*, and *did the model make that
 * number up*. The first is answered by rows as they land plus the prose arriving before its row; the
 * second by the verdict on the run's ending, which is drawn from the record rather than from the
 * model's own confidence.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TranscriptEntry } from '../src/shared/code.ts';
import type { OperationCatalogueView } from '../src/shared/operation.ts';
import { OperationPane } from '../src/renderer/src/components/OperationPane.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const RUN = 'o-1';

const CATALOGUE: OperationCatalogueView = {
  tools: [
    {
      name: 'read_outcomes',
      description: 'Read every evaluation\'s per-episode outcome in the folder.',
      input: { type: 'object', properties: {}, required: [] },
      channel: 'kepler:outcomes:read',
      surface: 'the episode table\'s Success column',
      toolClass: 'operation',
    },
  ],
  provider: 'anthropic',
  scripted: false,
  sentence: 'this run is a script, not a model: add a key in the agent pane to run one.',
  ceiling: 'raw',
};

function entry(seq: number, kind: TranscriptEntry['kind'], say: string, data: Record<string, unknown> = {}): TranscriptEntry {
  return { seq, runId: RUN, at: `2026-11-30T00:00:0${seq}.000Z`, kind, say, data };
}

const START = entry(1, 'run-start', 'run started: what failed in episode 88?', {
  prompt: 'what failed in episode 88?',
  root: '/lab',
  provider: 'scripted',
  model: 'scripted-v1',
  producer: 'typed-operation',
  claimable: true,
  ceiling: 'raw',
});

const CALL = entry(2, 'operation', 'read_outcomes answered in 6 ms · gate allowed it as raw', {
  id: 'c1',
  tool: 'read_outcomes',
  args: { root: '/lab' },
  surface: 'the episode table\'s Success column',
  channel: 'kepler:outcomes:read',
  gate: { classification: 'raw', ceiling: 'raw', allowed: true, bytes: 21 },
  outcome: 'observed',
  observation: '{"rollouts":500,"failed":[[88,true]]}',
  refusal: null,
  ms: 6,
});

const ANSWERED = entry(3, 'run-end', 'Episode 88 failed.', {
  state: 'answered',
  provenance: {
    checked: 2,
    unbacked: [],
    unbackedTotal: 0,
    ok: true,
    sentence: 'every one of the 2 numbers in this answer came from a tool',
  },
});

const FABRICATED = entry(4, 'run-end', 'Episode 88 failed at a 31.2% success rate.', {
  state: 'answered',
  provenance: {
    checked: 3,
    unbacked: ['31.2'],
    unbackedTotal: 1,
    ok: false,
    sentence: 'this answer states 1 number no tool returned — 31.2 — so read those as the model\'s, not the record\'s',
  },
});

let container: HTMLDivElement;
let root: Root;
let listener: ((incoming: TranscriptEntry) => void) | null;
let delta: ((incoming: { runId: string | null; text: string }) => void) | null;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  listener = null;
  delta = null;
  useKeplerStore.setState({ operationOpen: true });
  (window as unknown as { kepler: unknown }).kepler = {
    operationCatalogue: async () => CATALOGUE,
    operationRun: async () => ({ id: RUN }),
    operationCancel: async () => ({ stopped: true, sentence: null }),
    operationRecord: async () => null,
    onOperationEntry: (incoming: (value: TranscriptEntry) => void) => {
      listener = incoming;
      return () => {
        listener = null;
      };
    },
    onOperationDelta: (incoming: (value: { runId: string | null; text: string }) => void) => {
      delta = incoming;
      return () => {
        delta = null;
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

async function start(): Promise<void> {
  await act(async () => {
    const field = container.querySelector('.operation-prompt') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(field, 'Read the outcomes.');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    (container.querySelector('.operation-primary') as HTMLButtonElement).click();
  });
  await act(async () => listener?.(START));
}

/** The click alone, which is the moment before the first row — where the working line first shows. */
async function clickRun(): Promise<void> {
  await act(async () => {
    const field = container.querySelector('.operation-prompt') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(field, 'Read the outcomes.');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    (container.querySelector('.operation-primary') as HTMLButtonElement).click();
  });
}

async function send(value: TranscriptEntry): Promise<void> {
  await act(async () => listener?.(value));
}

describe('while the run is live', () => {
  it('says it is working, and how long it has been working, before any row lands', async () => {
    await mount();
    await clickRun();
    const working = container.querySelector('[data-operation-working]');
    expect(working?.getAttribute('data-operation-working')).toBe('true');
    expect(working?.textContent).toContain('waiting for the first word from the model');
  });

  it('shows the prose as it arrives, and swaps it for its row rather than printing it twice', async () => {
    await mount();
    await start();
    await act(async () => delta?.({ runId: RUN, text: 'Reading the ' }));
    await act(async () => delta?.({ runId: RUN, text: 'outcomes.' }));

    const live = container.querySelector('[data-operation-live]');
    expect(live?.textContent).toBe('Reading the outcomes.');

    await send(entry(2, 'prose', 'Reading the outcomes.'));
    expect(container.querySelector('[data-operation-live]')).toBeNull();
    expect(container.querySelector('[data-operation-kind="prose"]')?.textContent).toBe('Reading the outcomes.');
  });

  it('drops prose from another run, because the stream carries every run on this machine', async () => {
    await mount();
    await start();
    await act(async () => delta?.({ runId: 'o-somebody-else', text: 'not mine' }));
    expect(container.querySelector('[data-operation-live]')).toBeNull();
  });

  it('stops claiming to be working when the run ends', async () => {
    await mount();
    await start();
    await send(CALL);
    await send(ANSWERED);
    expect(container.querySelector('[data-operation-working]')).toBeNull();
  });
});

describe('the answer carries its arithmetic', () => {
  it('says every number came from a tool when the record backs them', async () => {
    await mount();
    await start();
    await send(CALL);
    await send(ANSWERED);
    const line = container.querySelector('[data-operation-provenance="backed"]');
    expect(line?.getAttribute('data-operation-provenance')).toBe('backed');
    expect(line?.textContent).toContain('every one of the 2 numbers in this answer came from a tool');
  });

  it('names the figure the record does not back, in the row it belongs to', async () => {
    await mount();
    await start();
    await send(CALL);
    await send(FABRICATED);
    const line = container.querySelector('[data-operation-provenance="unbacked"]');
    expect(line?.getAttribute('data-operation-provenance')).toBe('unbacked');
    expect(line?.querySelector('.operation-provenance')?.getAttribute('data-operation-unbacked')).toBe('31.2');
    expect(line?.textContent).toContain('read those as the model\'s, not the record\'s');
  });
});
