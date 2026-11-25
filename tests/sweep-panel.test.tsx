import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SweepPanel } from '../src/renderer/src/components/SweepPanel.tsx';
import { commandFor } from '../src/renderer/src/state/keys.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { SweepDefinition, SweepRecord } from '../src/shared/sweep.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AT = '2026-11-25T20:41:00.000Z';

const DEFINITION: SweepDefinition = {
  id: 'sweep-coverage-by-episodes-20261125t204100000z',
  name: 'coverage by episodes',
  base: { takes: '/lab/libero', episodes: 20, epochs: 10, slug: 'lerobot/act', gpu: true },
  knobs: [{ name: 'episodes', values: [10, 20, 40] }],
  metric: { name: 'coverage', direction: 'higher' },
  stop: { kind: 'all' },
  createdAt: AT,
};

const RECORD: SweepRecord = {
  definition: DEFINITION,
  runs: [
    { attemptId: 'fit-act-a', values: { episodes: 10 }, state: 'ended', metric: 0.421, reason: null, recordedAt: AT, gpu: true },
    { attemptId: 'fit-act-b', values: { episodes: 20 }, state: 'ended', metric: 0.577, reason: null, recordedAt: AT, gpu: true },
    {
      attemptId: 'fit-act-c',
      values: { episodes: 40 },
      state: 'failed',
      metric: null,
      reason: 'the checkpoint never appeared: the job exited 1 after six minutes',
      recordedAt: AT,
      gpu: false,
    },
  ],
  stoppedEarly: null,
};

function bridgeFor(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    sweeps: vi.fn(async () => [DEFINITION]),
    sweep: vi.fn(async () => RECORD),
    saveSweep: vi.fn(async (definition: SweepDefinition) => definition),
    runSweep: vi.fn(async () => RECORD),
    promoteSweep: vi.fn(async () => RECORD),
    onSweepProgress: vi.fn(() => () => undefined),
    ...overrides,
  };
}

describe('the sweep surface', () => {
  let container: HTMLDivElement;
  let root: Root;

  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useKeplerStore.setState({ sweepOpen: true });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useKeplerStore.setState({ sweepOpen: false, dataset: { status: 'idle' } as never });
    delete (window as unknown as { kepler?: unknown }).kepler;
    window.location.hash = '';
  });

  it('opens on Cmd Shift S, toggling so the same key leaves it', () => {
    expect(
      commandFor({ key: 's', metaKey: true, shiftKey: true }, { station: 'train', tempo: 'fit', typing: false }),
    ).toEqual({ kind: 'sweep' });
    useKeplerStore.getState().setSweepOpen(!useKeplerStore.getState().sweepOpen);
    expect(useKeplerStore.getState().sweepOpen).toBe(false);
  });

  it('says there is no book to read rather than drawing an empty definition', async () => {
    (window as unknown as { kepler: unknown }).kepler = {};
    act(() => root.render(<SweepPanel />));
    await settle();
    expect(container.querySelector('[data-sweep]')?.getAttribute('data-sweep')).toBe('new');
    expect(container.querySelector('[data-sweep-summary]')?.textContent).toBe(
      'nothing was read: this build exposes no sweep book',
    );
    expect(container.querySelectorAll('[data-sweep-row]')).toHaveLength(0);
  });

  it('reads a saved definition and shows its runs, each with its own value or its own sentence', async () => {
    (window as unknown as { kepler: unknown }).kepler = bridgeFor();
    act(() => root.render(<SweepPanel />));
    await settle();

    expect(container.querySelectorAll('[data-sweep-definition]')).toHaveLength(1);
    const rows = [...container.querySelectorAll('[data-sweep-row]')];
    expect(rows).toHaveLength(3);
    expect(container.querySelector('[data-sweep-value="fit-act-a"]')?.textContent).toBe('coverage 0.4210');
    const failed = container.querySelector('[data-sweep-row="fit-act-c"]');
    expect(failed?.getAttribute('data-measured')).toBe('no');
    expect(container.querySelector('[data-sweep-value="fit-act-c"]')?.textContent).toBe(
      'coverage was not measured: the checkpoint never appeared: the job exited 1 after six minutes',
    );
    expect(container.querySelector('[data-sweep-row="fit-act-b"]')?.getAttribute('data-best')).toBe('yes');
    expect(container.querySelector('[data-sweep-winner]')?.textContent).toBe(
      'the best of these runs is episodes 20 at 0.5770',
    );
    expect(container.querySelector('[data-sweep-spent]')?.textContent).toBe('2 GPU sessions spent so far');
    expect(container.querySelector('[data-sweep-summary]')?.textContent).toBe(
      '3 of 3 runs · best 0.5770 at episodes 20 · 1 failed and are rows rather than gaps · 2 GPU sessions',
    );
  });

  it('keeps the stand-in book when a capture selects a second saved sweep, rather than falling through to the real one', async () => {
    window.location.hash = '#launch=ready&adopt=none&sweep=fixture';
    act(() => root.render(<SweepPanel />));
    await settle();
    expect(container.querySelectorAll('[data-sweep-row]')).toHaveLength(3);

    await act(async () => {
      (container.querySelector('[data-sweep-definition="sweep-loss-by-epochs-fixture"]') as HTMLButtonElement).click();
      await Promise.resolve();
    });
    await settle();
    expect(container.querySelectorAll('[data-sweep-row]')).toHaveLength(0);
    expect(container.querySelector('[data-sweep-noruns]')?.textContent).toBe(
      'this definition has not been run, so it has no rows',
    );
    expect((container.querySelector('[data-sweep-field="metric"]') as HTMLInputElement).value).toBe('loss');
  });

  it('states the quota the definition will spend before it is run', async () => {
    (window as unknown as { kepler: unknown }).kepler = bridgeFor();
    act(() => root.render(<SweepPanel />));
    await settle();
    expect(container.querySelector('[data-sweep-spend]')?.textContent).toBe(
      '3 runs, each a submit to lerobot/act: 3 GPU sessions of your quota, spent without being asked again',
    );
    expect(container.querySelector('[data-sweep-ask]')?.textContent).toBe(
      '3 runs: episodes 10 · episodes 20 · episodes 40',
    );
  });

  it('promotes the winner through the channel the book registers', async () => {
    const bridge = bridgeFor();
    (window as unknown as { kepler: unknown }).kepler = bridge;
    act(() => root.render(<SweepPanel />));
    await settle();

    const promote = container.querySelector('[data-sweep-promote]') as HTMLButtonElement | null;
    expect(promote?.getAttribute('data-sweep-promote')).toBe('fit-act-b');
    await act(async () => {
      promote?.click();
      await Promise.resolve();
    });
    await settle();
    expect(bridge.promoteSweep).toHaveBeenCalledWith({ id: DEFINITION.id, attemptId: 'fit-act-b' });
    expect(container.textContent).toContain('promoted in this session');
  });

  it('refuses a field that would ask nothing and names it, rather than saving a sweep that cannot run', async () => {
    const bridge = bridgeFor();
    (window as unknown as { kepler: unknown }).kepler = bridge;
    act(() => root.render(<SweepPanel />));
    await settle();

    const field = container.querySelector('[data-sweep-field="episode-knob"]') as HTMLInputElement;
    expect(field.value).toBe('10, 20, 40');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(field, '');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    await settle();

    expect(container.querySelector('[data-sweep-draft-refusal]')?.textContent).toBe(
      'this sweep moves no knob, so every run would ask the same question: give episodes or epochs a value to try',
    );
    await act(async () => {
      (container.querySelector('[data-sweep-save]') as HTMLButtonElement).click();
      await Promise.resolve();
    });
    await settle();
    expect(bridge.saveSweep).not.toHaveBeenCalled();
    expect(container.querySelector('[data-sweep-refusal]')?.textContent).toBe(
      'this sweep moves no knob, so every run would ask the same question: give episodes or epochs a value to try',
    );
  });

  it('saves the definition on screen before running it, so the rows are the rows the fields describe', async () => {
    const saved: SweepRecord = { ...RECORD, runs: [RECORD.runs[1]!] };
    const bridge = bridgeFor({ runSweep: vi.fn(async () => saved) });
    (window as unknown as { kepler: unknown }).kepler = bridge;
    act(() => root.render(<SweepPanel />));
    await settle();

    await act(async () => {
      (container.querySelector('[data-sweep-run]') as HTMLButtonElement).click();
      await Promise.resolve();
      await Promise.resolve();
    });
    await settle();

    expect(bridge.saveSweep).toHaveBeenCalledWith(expect.objectContaining({ id: DEFINITION.id }));
    expect(bridge.runSweep).toHaveBeenCalledWith(DEFINITION.id);
    expect(container.querySelectorAll('[data-sweep-row]')).toHaveLength(1);
  });

  it('refuses to run a metric with no direction, in the definition\u2019s own words', async () => {
    const directionless: SweepDefinition = {
      ...DEFINITION,
      metric: { name: 'coverage', direction: 'none' },
    };
    const bridge = bridgeFor({ sweeps: vi.fn(async () => [directionless]), sweep: vi.fn(async () => ({ ...RECORD, definition: directionless })) });
    (window as unknown as { kepler: unknown }).kepler = bridge;
    act(() => root.render(<SweepPanel />));
    await settle();

    await act(async () => {
      (container.querySelector('[data-sweep-run]') as HTMLButtonElement).click();
      await Promise.resolve();
      await Promise.resolve();
    });
    await settle();
    expect(bridge.runSweep).not.toHaveBeenCalled();
    expect(container.querySelector('[data-sweep-refusal]')?.textContent).toBe(
      'the metric coverage has no direction, so no run of this sweep can be called better than another: say whether coverage is better higher or lower',
    );
  });

  it('installs one keydown listener across several renders, so Escape cannot hear a stale surface', async () => {
    const bridge = bridgeFor();
    (window as unknown as { kepler: unknown }).kepler = bridge;
    const spy = vi.spyOn(window, 'addEventListener');
    act(() => root.render(<SweepPanel />));
    await settle();
    const field = container.querySelector('[data-sweep-field="name"]') as HTMLInputElement;
    for (const value of ['c', 'co', 'cov']) {
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(field, value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
        await Promise.resolve();
      });
    }
    await settle();
    expect(spy.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(1);

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(useKeplerStore.getState().sweepOpen).toBe(false);
    spy.mockRestore();
  });
});
