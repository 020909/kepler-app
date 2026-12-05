/**
 * The gate on the brief: four readings, from a record and a number rather than from a hash.
 *
 * Every case here stubs the expectation channel and hands the row a real interval, because the
 * feature is that the row cannot be reached without one: the four states are a consistent result,
 * a confident miss, a run that has not returned, and no expectation on the record at all. The test
 * asserts the reading, the accessibility of the accept, and the prose a miss demands — from the DOM,
 * because a screenshot on this machine is not evidence.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { ExpectationGate } from '../src/renderer/src/stations/train/ExpectationGate.tsx';
import type { ExpectationRead, ExpectationRecord, ObservedResult } from '../src/shared/expectation.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const RECORD: ExpectationRecord = {
  attemptId: '413',
  change: 'retargeted the wrist camera to the recipe view',
  expectedRate: 68,
  tolerancePoints: 4,
  episodes: [401, 402, 588],
  writtenAt: '2026-11-26T09:00:00.000Z',
  confirmedAt: null,
  surprise: null,
};

const observed = (rate: number, low: number, high: number): ObservedResult => ({ attemptId: '413', rate, low, high });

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
  delete (globalThis as unknown as { kepler?: unknown }).kepler;
  vi.restoreAllMocks();
});

function stub(record: ExpectationRecord | null): { confirm: ReturnType<typeof vi.fn> } {
  const confirm = vi.fn(async () => ({ record: { ...RECORD, confirmedAt: '2026-11-26T09:30:00.000Z' } }));
  const read = async (): Promise<ExpectationRead> => ({ record: record === null ? null : { ...record } });
  (globalThis as unknown as { kepler: unknown }).kepler = {
    expectationRead: read,
    expectationConfirm: confirm,
  };
  return { confirm };
}

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
  await act(async () => {
    await Promise.resolve();
  });
}

describe('the expectation on the brief', () => {
  it('reads consistent, no action from a record and an overlapping interval, and offers accept', async () => {
    stub(RECORD);
    await act(async () =>
      root.render(<ExpectationGate attemptId="413" observed={observed(71, 68, 74)} state="finished" />),
    );
    await settle();
    expect(container.querySelector('[data-expectation-verdict]')?.getAttribute('data-expectation-verdict')).toBe('consistent');
    expect(container.querySelector('.expectation-row-sentence')?.textContent).toContain('expected 68 [64,72], got 71');
    expect(container.querySelector('.expectation-row-sentence')?.textContent).toContain('consistent, no action');
    expect(container.querySelector('[data-expectation-verdict]')?.getAttribute('data-amber')).toBeNull();
    expect((container.querySelector('[data-expectation-accept]') as HTMLButtonElement).disabled).toBe(false);
    expect(container.querySelector('[data-expectation-record-line]')?.textContent).toContain('68% ± 4');
  });

  it('makes a confident miss amber, refuses the accept until the prose exists, and records it', async () => {
    const { confirm } = stub(RECORD);
    await act(async () =>
      root.render(<ExpectationGate attemptId="413" observed={observed(58, 55, 61)} state="finished" />),
    );
    await settle();
    expect(container.querySelector('[data-expectation-verdict]')?.getAttribute('data-expectation-verdict')).toBe('below');
    expect(container.querySelector('[data-expectation-verdict]')?.getAttribute('data-amber')).toBe('yes');
    const button = container.querySelector('[data-expectation-accept]') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(container.querySelector('[data-expectation-gate]')?.textContent).toContain('say what surprised you first');

    const input = container.querySelector('[data-expectation-surprise]') as HTMLInputElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, 'the grip closed on air');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle();
    expect((container.querySelector('[data-expectation-accept]') as HTMLButtonElement).disabled).toBe(false);

    act(() => (container.querySelector('[data-expectation-accept]') as HTMLButtonElement).click());
    await settle();
    expect(confirm).toHaveBeenCalledWith({ attemptId: '413', surprise: 'the grip closed on air' });
    expect(container.querySelector('[data-expectation-verdict]')?.getAttribute('data-confirmed')).toBe('yes');
    expect(container.querySelector('[data-expectation-gate]')?.textContent).toContain('accepted and recorded at');
  });

  it('waits for a run that has not returned, and cannot be accepted', async () => {
    // Pinned to the day after the record was written: "not returned yet" is the first week's
    // sentence, and past seven days the same row is (correctly) overdue. Without the pin this test
    // turned red on 3 December 2026 by the calendar alone.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-27T09:00:00.000Z'));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    stub(RECORD);
    await act(async () => root.render(<ExpectationGate attemptId="413" observed={null} state="running" />));
    await settle();
    expect(container.querySelector('.expectation-row-sentence')?.textContent).toContain('has not returned yet · unconfirmed');
    expect((container.querySelector('[data-expectation-accept]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('says there is no expectation at all, rather than drawing an empty row', async () => {
    stub(null);
    await act(async () =>
      root.render(<ExpectationGate attemptId="413" observed={observed(71, 68, 74)} state="finished" />),
    );
    await settle();
    // K31: one short line on screen, the full sentence on hover.
    expect(container.querySelector('[data-expectation-absent="413"]')?.textContent).toBe('No prediction for #413');
    expect(container.querySelector('[data-expectation-absent="413"]')?.getAttribute('title')).toBe(
      'No expectation is recorded for #413, so this number stands beside no prediction',
    );
    expect(container.querySelector('[data-expectation-accept]')).toBeNull();
  });
});
