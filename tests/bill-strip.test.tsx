import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BILL_MIN_ATTEMPTS } from '../src/shared/bill.ts';
import { BILL_FIXTURES } from '../src/renderer/src/stations/code/bill-fixtures.ts';
import { BILL_CELLS, BillStrip } from '../src/renderer/src/stations/code/BillStrip.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the bill for knowing', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  function render(props: Parameters<typeof BillStrip>[0]): void {
    act(() => root.render(<BillStrip {...props} />));
  }

  const cell = (id: string): HTMLElement | null =>
    container.querySelector(`.bill-cell[data-cell="${id}"]`) as HTMLElement | null;

  it('prints five cells, each in the words its own arithmetic produced', () => {
    render({ bill: BILL_FIXTURES.priced });
    expect([...container.querySelectorAll('.bill-cell')].map((row) => row.getAttribute('data-cell'))).toEqual(
      BILL_CELLS.map((entry) => entry.id),
    );
    // The device count is named rather than left to agree silently.
    expect(cell('gpu')?.textContent).toContain('gpu h (one device)');
    expect(cell('robot')?.textContent).toContain('robot h');
    expect(cell('rerecord')?.textContent).toContain('rerecord');
    expect(cell('referenceSet')?.textContent).toContain('set of');
  });

  it('blanks a cell whose inputs the record does not carry, and says so instead of zero', () => {
    render({ bill: BILL_FIXTURES['no-durations'] });
    expect(cell('wall')?.getAttribute('data-empty')).toBe('yes');
    expect(cell('gpu')?.getAttribute('data-empty')).toBe('yes');
    expect(cell('wall')?.textContent).toContain('no recorded duration');
    expect(cell('gpu')?.textContent).toContain('no recorded duration');
    // The blank is not a zero and not a dash.
    expect(cell('wall')?.textContent).not.toMatch(/\b0\b/);
    // The cells the record can support are still priced.
    expect(cell('robot')?.getAttribute('data-empty')).toBe('no');
  });

  it('says not enough history at full ink, and prices nothing at all', () => {
    render({ bill: BILL_FIXTURES.short });
    expect(container.querySelector('.bill')?.getAttribute('data-bill')).toBe('unpriced');
    const cells = [...container.querySelectorAll('.bill-cell')];
    expect(cells).toHaveLength(BILL_CELLS.length);
    for (const row of cells) {
      expect(row.textContent).toContain('not enough history');
      expect(row.getAttribute('data-empty')).toBe('yes');
    }
    expect(container.querySelector('.bill-sentence')?.textContent).toContain(
      `a figure needs ${BILL_MIN_ATTEMPTS}`,
    );
    // Full opacity: the sentence is the product talking, not a disabled control.
    expect(container.querySelector('.bill')?.getAttribute('data-bill')).not.toBe('disabled');
  });

  it('emphasises the reference set when it is the largest number, and offers the cheaper route', () => {
    const onUnblock = vi.fn();
    render({ bill: BILL_FIXTURES.priced, onUnblock });
    const reference = cell('referenceSet');
    const rerecord = cell('rerecord');
    expect(reference?.getAttribute('data-emphasis')).toBe('largest');
    expect(reference?.getAttribute('data-amber')).toBe('yes');
    expect(container.querySelector('.bill-sentence')?.textContent).toMatch(/paired, not \d+ unpaired/);

    const action = reference?.querySelector('button.is-action') as HTMLButtonElement;
    expect(action).not.toBeNull();
    act(() => action.click());
    expect(onUnblock).toHaveBeenCalledTimes(1);
    // The amber affordance belongs to the cell that changes behaviour, not to rerecord.
    expect(rerecord?.querySelector('button')).toBeNull();
  });

  it('offers no route when the arithmetic produced no paired alternative', () => {
    render({ bill: BILL_FIXTURES['no-baseline'], onUnblock: vi.fn() });
    expect(cell('referenceSet')?.textContent).toContain('no baseline rate to price');
    expect(container.querySelector('button.is-action')).toBeNull();
  });
});
