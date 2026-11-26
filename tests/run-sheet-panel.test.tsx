/**
 * The identity rows in the inspector.
 *
 * The panel decides nothing: the four keys come from the channel, and each row's text is the line
 * the record produced. These tests hold the two promises the sheet makes to a person — a key the
 * record cannot prove is shown dimmed with its sentence rather than filled in, and opening a row
 * names the attempts that share it.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunSheet } from '../src/main/run-sheet/index.ts';

const { RunSheetPanel } = await import('../src/renderer/src/components/RunSheetPanel.tsx');

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function sheet(over: Partial<RunSheet> = {}): RunSheet {
  return {
    attemptId: 'a1',
    compared: 3,
    rows: [
      { kind: 'policy', label: 'policy', value: 'act@9f3c', absence: null },
      { kind: 'set', label: 'set', value: 'lerobot/pusht', absence: null },
      { kind: 'rig', label: 'rig', value: null, absence: 'no rig was recorded for this attempt, so the machine that produced these episodes is unknown' },
      { kind: 'serving', label: 'serving', value: 'rtc20', absence: null },
      { kind: 'protocol', label: 'protocol', value: 'card4f2a', absence: null },
    ],
    siblings: [
      { kind: 'policy', others: [{ attemptId: 'a2bbbbbb', episodes: [2, 7] }], line: '1 attempt share it · episodes 2, 7' },
      { kind: 'set', others: [{ attemptId: 'a2bbbbbb', episodes: [2, 7] }], line: '1 attempt share it · episodes 2, 7' },
      { kind: 'rig', others: [], line: 'no other attempt shares this key' },
      { kind: 'serving', others: [], line: 'no other attempt shares this key' },
      { kind: 'protocol', others: [], line: 'no other attempt shares this key' },
    ],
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
  window.location.hash = '#attempt=a1';
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.location.hash = '';
  (window as unknown as { kepler: unknown }).kepler = undefined;
});

describe('the identity rows', () => {
  it('renders the four keys in the order the sheet prints them', async () => {
    const runSheet = vi.fn(async () => sheet());
    (window as unknown as { kepler: unknown }).kepler = { runSheet };

    await act(async () => {
      root.render(<RunSheetPanel />);
    });
    await settle();

    expect(runSheet).toHaveBeenCalledWith('a1');
    const rows = [...container.querySelectorAll('[data-run-sheet-row]')];
    expect(rows.map((row) => row.getAttribute('data-run-sheet-row'))).toEqual(['policy', 'set', 'rig', 'serving', 'protocol']);
    expect(rows.map((row) => row.textContent)).toEqual([
      'policy act@9f3c',
      'set lerobot/pusht',
      'rig unknown',
      'serving rtc20',
      'protocol card4f2a',
    ]);
    expect(container.querySelector('[data-run-sheet-scope]')?.getAttribute('data-run-sheet-scope')).toBe('attempt');
    expect(container.querySelector('[data-run-sheet-scope]')?.textContent).toBe(
      'every key here belongs to the run, not to one episode',
    );
  });

  it('dims a key the record cannot prove and says which fact is missing', async () => {
    (window as unknown as { kepler: unknown }).kepler = { runSheet: vi.fn(async () => sheet()) };
    await act(async () => {
      root.render(<RunSheetPanel />);
    });
    await settle();

    const rig = container.querySelector('[data-run-sheet-row="rig"] button') as HTMLButtonElement;
    expect(rig.className).toContain('is-unknown');
    expect(rig.getAttribute('data-run-sheet-value')).toBe('unknown');
    await act(async () => {
      rig.click();
    });
    expect(container.querySelector('[data-run-sheet-card="rig"]')?.textContent).toContain('no rig was recorded for this attempt');
  });

  it('opens what a key shares, and closes it again', async () => {
    (window as unknown as { kepler: unknown }).kepler = { runSheet: vi.fn(async () => sheet()) };
    await act(async () => {
      root.render(<RunSheetPanel />);
    });
    await settle();

    expect(container.querySelector('[data-run-sheet-card]')).toBeNull();
    const policy = container.querySelector('[data-run-sheet-row="policy"] button') as HTMLButtonElement;
    await act(async () => {
      policy.click();
    });
    const card = container.querySelector('[data-run-sheet-card="policy"]');
    expect(card?.textContent).toContain('1 attempt share it · episodes 2, 7');
    expect(card?.textContent).toContain('a2bbbbbb');
    await act(async () => {
      policy.click();
    });
    expect(container.querySelector('[data-run-sheet-card]')).toBeNull();
  });

  it('says a build with no channel cannot read the sheet rather than showing nothing', async () => {
    (window as unknown as { kepler: unknown }).kepler = {};
    await act(async () => {
      root.render(<RunSheetPanel />);
    });
    await settle();
    expect(container.querySelector('[data-run-sheet-refusal]')?.textContent).toBe('this build exposes no run sheet channel');
  });

  it('reads the newest attempt when no capture names one', async () => {
    window.location.hash = '';
    const attempts = vi.fn(async () => [{ id: 'newest' }]);
    const runSheet = vi.fn(async () => sheet({ attemptId: 'newest' }));
    (window as unknown as { kepler: unknown }).kepler = { attempts, runSheet };

    await act(async () => {
      root.render(<RunSheetPanel />);
    });
    await settle();

    expect(attempts).toHaveBeenCalledWith(1);
    expect(runSheet).toHaveBeenCalledWith('newest');
  });

  it('renders nothing at all when there is no attempt in view and none in the book', async () => {
    window.location.hash = '';
    (window as unknown as { kepler: unknown }).kepler = { attempts: vi.fn(async () => []) };
    await act(async () => {
      root.render(<RunSheetPanel />);
    });
    await settle();
    expect(container.innerHTML).toBe('');
  });
});
