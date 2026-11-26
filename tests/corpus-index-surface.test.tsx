import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CorpusDrawer } from '../src/renderer/src/components/CorpusDrawer.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { CorpusRow } from '../src/shared/corpus.ts';
import type { IndexAnswer } from '../src/shared/search.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The index as a person reaches it.
 *
 * The hash fixture the capture uses is not a channel: this suite mounts the drawer with a bridge whose
 * `searchIndex` is a spy, types into the box, and asserts that what comes back is what is on screen.
 * That is the difference the audit draws between a component a harness drives and a feature.
 */

const ROWS: readonly CorpusRow[] = [
  {
    id: '413',
    source: 'book',
    service: 'this machine',
    state: 'exited',
    dataset: 'me/pusht',
    config: 'fit.json',
    configFile: '/lab/fit.json',
    checkpoint: null,
    recordedAt: '2026-11-25T13:58:11.000Z',
    note: 'read me/pusht',
    takes: 10,
    takesAbsence: null,
    evaluations: 0,
    rate: null,
    rig: {
      version: 1,
      attemptId: '413',
      hostname: 'laptop-a',
      platform: 'darwin 25.0.0',
      arch: 'x64',
      cpu: 'Intel',
      cores: 8,
      memoryGb: 16,
      python: '3.11.9',
      pythonPath: '/usr/bin/python3',
      torch: null,
      gpu: null,
      recordedAt: '2026-11-25T13:58:09.000Z',
    },
    rigAbsence: null,
  },
  {
    id: '414',
    source: 'book',
    service: 'this machine',
    state: 'exited',
    dataset: 'me/pusht',
    config: 'fit.json',
    configFile: '/lab/fit-cuda.json',
    checkpoint: null,
    recordedAt: '2026-11-25T14:10:00.000Z',
    note: 'a rerun with the device moved',
    takes: 10,
    takesAbsence: null,
    evaluations: 0,
    rate: null,
    rig: null,
    rigAbsence: 'no rig was written for this attempt',
  },
];

const ANSWER: IndexAnswer & { rigs: { rig: string; attempts: number; policies: { policy: string; attempts: number; last: string | null }[]; last: string | null }[]; written: number } = {
  hits: [
    {
      key: 'book:414',
      id: '414',
      source: 'book',
      state: 'exited',
      dataset: 'me/pusht',
      config: 'fit.json',
      rig: 'laptop-a',
      at: '2026-11-25T14:10:00.000Z',
      change: ['training.device=cuda'],
      defects: ['joint-lag'],
      score: 0.82,
      textScore: 0.4,
      changeScore: 1,
      rigMatch: 1,
      because: ['shares training.device, seed with 413', 'the same rig'],
    },
  ],
  searched: 2,
  sentence: '1 of 2 attempts mention "device"',
  method: 'fts5 over the defect vocabulary and the record words · cosine over the change vector · rig equality',
  rigs: [{ rig: 'laptop-a', attempts: 1, policies: [{ policy: 'act', attempts: 1, last: '2026-11-25T13:58:11.000Z' }], last: '2026-11-25T13:58:11.000Z' }],
  written: 2,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  useKeplerStore.setState({ corpusOpen: true, fossils: { status: 'empty' } as never });
  window.location.hash = '';
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

async function type(value: string): Promise<void> {
  const field = container.querySelector('[name="corpus-text"]') as HTMLInputElement;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 220));
  });
}

describe('the index in the drawer', () => {
  it('asks the live channel when a person types, and draws what it answered', async () => {
    const searchIndex = vi.fn(async () => ANSWER);
    (window as unknown as { kepler: unknown }).kepler = {
      corpus: vi.fn(async () => ROWS),
      searchIndex,
    };

    await act(async () => {
      root.render(<CorpusDrawer />);
      await Promise.resolve();
    });
    await type('device');

    expect(searchIndex).toHaveBeenCalled();
    const asked = searchIndex.mock.calls.at(-1)?.[0] as { text?: string };
    expect(asked.text).toBe('device');

    expect(container.querySelector('[data-corpus-index]')?.getAttribute('data-corpus-index')).toBe('1-of-2');
    expect(container.querySelector('[data-corpus-index-sentence]')?.textContent).toBe('1 of 2 attempts mention "device"');
    expect(container.querySelector('[data-hit-change]')?.textContent).toContain('training.device=cuda');
    expect(container.querySelector('[data-hit-defects]')?.textContent).toContain('joint-lag');
    expect(container.querySelector('[data-hit-because]')?.textContent).toContain('the same rig');
    expect(container.querySelector('[data-corpus-index-method]')?.textContent).toContain('cosine');
    expect(container.querySelector('[data-rig-line="laptop-a"]')?.textContent).toContain('act 1');
  });

  it('holds the rig narrow to the answer, so a person can ask who ran what on one machine', async () => {
    const searchIndex = vi.fn(async () => ANSWER);
    (window as unknown as { kepler: unknown }).kepler = {
      corpus: vi.fn(async () => ROWS),
      searchIndex,
    };

    await act(async () => {
      root.render(<CorpusDrawer />);
      await Promise.resolve();
    });
    const select = container.querySelector('[name="corpus-rig"]') as HTMLSelectElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      setter?.call(select, 'laptop-a');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 220));
    });

    const asked = searchIndex.mock.calls.at(-1)?.[0] as { rig?: string };
    expect(asked.rig).toBe('laptop-a');
  });

  it('asks for attempts like this one from the row a person points at', async () => {
    const searchIndex = vi.fn(async () => ANSWER);
    (window as unknown as { kepler: unknown }).kepler = {
      corpus: vi.fn(async () => ROWS),
      searchIndex,
    };

    await act(async () => {
      root.render(<CorpusDrawer />);
      await Promise.resolve();
    });
    await type('device');
    const like = container.querySelector('[data-like="book:414"]') as HTMLButtonElement | null;
    expect(like).not.toBeNull();
    await act(async () => {
      like?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 220));
    });

    const asked = searchIndex.mock.calls.at(-1)?.[0] as { like?: string };
    expect(asked.like).toBe('book:414');
  });

  it('says the index is not in this build rather than pretending to rank', async () => {
    (window as unknown as { kepler: unknown }).kepler = { corpus: vi.fn(async () => ROWS) };
    await act(async () => {
      root.render(<CorpusDrawer />);
      await Promise.resolve();
    });
    await type('device');

    /** No channel means no ranked answer, and the list stays the table it was. */
    expect(container.querySelector('[data-corpus-index]')).toBeNull();
    /** The substring filter the audit found, still doing its job on the words it can see. */
    expect(container.querySelectorAll('[data-row]').length).toBe(1);
    expect(container.querySelector('[data-row="414"]')).not.toBeNull();
  });
});
