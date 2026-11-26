/**
 * The TAKES row in the brief.
 *
 * The row computes nothing: every number is the ledger channel's, and the four states a person can
 * land in — a ledger, an empty dataset, a refusal from a read, and a build with no channel — each
 * say what they are rather than rendering a zero that looks like a perfect dataset.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TakeLedgerView } from '../src/main/take-ledger/index.ts';

const { TakeLedgerRow } = await import('../src/renderer/src/stations/brief/TakeLedgerRow.tsx');
const { useKeplerStore } = await import('../src/renderer/src/state/store.ts');

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = '/lab/dataset';

const INDEX = {
  root: ROOT,
  info: { fps: 10, videoKeys: ['observation.images.wrist'], totalEpisodes: 3, features: {} },
  episodes: [],
  tasks: [],
  dataFiles: [],
  episodeFiles: [],
};

function ready(): void {
  useKeplerStore.setState({ dataset: { status: 'ready', index: INDEX, revision: 'v3.0', episodes: [], rows: [] } as never });
}

function ledger(over: Partial<TakeLedgerView> = {}): TakeLedgerView {
  return {
    root: ROOT,
    counts: { started: 50, kept: 41, rejected: 9, unjudged: 0, stalls: 2 },
    line: '50 takes · 41 kept · 9 rejected · 2 stalls',
    reasons: [
      { reason: 'camera-stall', count: 4 },
      { reason: 'grasp-slipped', count: 3 },
    ],
    reasonLine: '4 camera-stall · 3 grasp-slipped',
    cadence: [{ channel: 'observation.images.wrist', declared: 10, slowest: 9.8, fastest: 10, measured: 50 }],
    takes: [],
    read: 50,
    total: 50,
    absence: null,
    ...over,
  };
}

let container: HTMLDivElement;
let root: Root;

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  ready();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useKeplerStore.setState({ dataset: { status: 'idle' } });
  (window as unknown as { kepler: unknown }).kepler = undefined;
});

describe('the TAKES row', () => {
  it('prints the counts, the refusal codes and the rate each channel recorded at', async () => {
    const takeLedger = vi.fn(async () => ledger());
    (window as unknown as { kepler: unknown }).kepler = { takeLedger };

    await act(async () => {
      root.render(<TakeLedgerRow />);
    });
    await settle();

    expect(takeLedger).toHaveBeenCalledWith(ROOT);
    expect(container.querySelector('[data-take-ledger-line]')?.textContent).toBe('50 takes · 41 kept · 9 rejected · 2 stalls');
    expect(container.querySelector('[data-take-ledger-reasons]')?.textContent).toBe('4 camera-stall · 3 grasp-slipped');
    expect(container.querySelector('[data-take-ledger-channel="observation.images.wrist"]')?.textContent).toBe(
      'observation.images.wrist · declared 10 fps · measured 9.8-10.0 fps over 50 takes',
    );
    expect(container.querySelector('[data-take-ledger]')?.getAttribute('data-take-ledger')).toBe('50');
  });

  it('says a partial read covers only what it read', async () => {
    (window as unknown as { kepler: unknown }).kepler = { takeLedger: vi.fn(async () => ledger({ read: 500, total: 1693 })) };
    await act(async () => {
      root.render(<TakeLedgerRow />);
    });
    await settle();
    expect(container.querySelector('[data-take-ledger-partial]')?.textContent).toBe('500 of 1693 takes read, so these counts cover those');
  });

  it('prints the absence when the dataset cannot be read, rather than counts of zero', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      takeLedger: vi.fn(async () => ledger({ absence: 'this dataset holds no takes, so there is nothing to count' })),
    };
    await act(async () => {
      root.render(<TakeLedgerRow />);
    });
    await settle();
    expect(container.querySelector('[data-take-ledger-absence]')?.textContent).toBe('this dataset holds no takes, so there is nothing to count');
    expect(container.querySelector('[data-take-ledger-line]')).toBeNull();
  });

  it('prints a read failure by name', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      takeLedger: vi.fn(async () => {
        throw new Error('meta/info.json is missing, so this folder is not a dataset');
      }),
    };
    await act(async () => {
      root.render(<TakeLedgerRow />);
    });
    await settle();
    expect(container.querySelector('[data-take-ledger-refusal]')?.textContent).toBe(
      'meta/info.json is missing, so this folder is not a dataset',
    );
  });

  it('says a build with no channel cannot count the takes', async () => {
    (window as unknown as { kepler: unknown }).kepler = {};
    await act(async () => {
      root.render(<TakeLedgerRow />);
    });
    await settle();
    expect(container.querySelector('[data-take-ledger-refusal]')?.textContent).toBe('this build exposes no ledger channel');
  });

  it('renders nothing when no dataset is open', async () => {
    useKeplerStore.setState({ dataset: { status: 'idle' } });
    await act(async () => {
      root.render(<TakeLedgerRow />);
    });
    await settle();
    expect(container.innerHTML).toBe('');
  });
});
