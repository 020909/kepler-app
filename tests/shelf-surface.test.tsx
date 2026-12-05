import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ShelfPanel } from '../src/renderer/src/stations/train/ShelfPanel.tsx';
import type { ShelfCell, ShelfReport } from '../src/shared/shelf.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function cell(overrides: Partial<ShelfCell> = {}): ShelfCell {
  return {
    step: 20000,
    name: '020000',
    path: '/tmp/run/checkpoints/020000',
    bytes: 84 * 1024 * 1024,
    writtenAt: '2026-11-26T00:00:00.000Z',
    kind: 'resume',
    parameters: 20,
    metric: 0.61,
    marks: [],
    configHash: 'aa11bb22',
    ...overrides,
  };
}

const REPORT: ShelfReport = {
  root: '/tmp/run/checkpoints',
  cells: [cell(), cell({ step: 30000, name: '030000', kind: 'weights-only', metric: null })],
  bytes: 168 * 1024 * 1024,
  budgetBytes: 1024 ** 3,
  elapsedMs: 3,
  absence: null,
};

const EMPTY: ShelfReport = { ...REPORT, cells: [], bytes: 0, absence: '/tmp/run/checkpoints is there and holds no checkpoint' };

let host: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
  delete (window as unknown as { kepler?: unknown }).kepler;
});

function mount(report: ShelfReport, onResume: (cell: ShelfCell) => void): void {
  (window as unknown as { kepler: unknown }).kepler = { shelf: async () => report };
  root = createRoot(host);
  act(() => root?.render(<ShelfPanel attemptRoot="/tmp/run" onResume={onResume} />));
}

/** A shelf read is a promise, so the list lands one turn after the mount. */
async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

describe('the shelf surface says what each checkpoint can do', () => {
  it('lists every cell and offers a resume only where the optimizer is beside the weights', async () => {
    mount(REPORT, () => {});
    await settle();

    expect(host.querySelector('[data-shelf]')?.getAttribute('data-shelf')).toBe('listed');
    expect(host.querySelector('[data-shelf-cell="020000"]')?.getAttribute('data-kind')).toBe('resume');
    expect(host.querySelector('[data-shelf-act="020000:resume"]')).not.toBeNull();
    expect(host.querySelector('[data-shelf-act="030000:resume"]')).toBeNull();
    expect(host.querySelector('[data-shelf-act="030000:export"]')).not.toBeNull();
    expect(host.querySelector('[data-shelf-total]')?.textContent).toContain('2 cells');
  });

  it('explains a weights-only resume instead of offering a button with no reason', async () => {
    mount({ ...REPORT, cells: [cell({ kind: 'weights-only' })] }, () => {});
    await settle();

    const refusal = host.querySelector('[data-shelf-line]')?.textContent ?? '';
    act(() => {
      const button = host.querySelector<HTMLButtonElement>('[data-shelf-act="020000:export"]');
      button?.click();
    });
    expect(refusal.length).toBeGreaterThan(0);
    expect(host.querySelector('[data-shelf-act="020000:resume"]')).toBeNull();
  });

  it('carries the checkpoint path into the fit when a resume is chosen', async () => {
    const resumed: ShelfCell[] = [];
    mount(REPORT, (chosen) => resumed.push(chosen));
    await settle();

    act(() => {
      host.querySelector<HTMLButtonElement>('[data-shelf-act="020000:resume"]')?.click();
    });

    expect(resumed.map((chosen) => chosen.path)).toEqual(['/tmp/run/checkpoints/020000']);
    expect(host.querySelector('[data-shelf-line]')?.textContent).toContain('resuming from step 20000');
  });

  it('compares the two cells a person selected', async () => {
    mount(REPORT, () => {});
    await settle();

    act(() => {
      host.querySelector<HTMLButtonElement>('[data-shelf-act="020000:diff"]')?.click();
    });
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-shelf-act="030000:diff"]')?.click();
    });

    const difference = host.querySelector('[data-shelf-diff]');
    expect(difference?.getAttribute('data-shelf-diff')).toBe('different');
    expect(difference?.textContent).toContain('step 20000');
  });

  it('prints the absence sentence when the run wrote nothing', async () => {
    mount(EMPTY, () => {});
    await settle();

    expect(host.querySelector('[data-shelf]')?.getAttribute('data-shelf')).toBe('empty');
    // K31 (M6): one line on screen, the full sentence on hover.
    expect(host.querySelector('[data-shelf-absence]')?.textContent).toBe('No checkpoints yet');
    expect(host.querySelector('[data-shelf-absence]')?.getAttribute('title')).toContain('holds no checkpoint');
  });

  it('says so when this build cannot read a shelf at all', async () => {
    root = createRoot(host);
    act(() => root?.render(<ShelfPanel attemptRoot="/tmp/run" />));
    await settle();

    expect(host.querySelector('[data-shelf-line]')?.textContent).toBe('this build cannot read a shelf');
  });
});
