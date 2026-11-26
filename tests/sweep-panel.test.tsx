import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SweepPanel } from '../src/renderer/src/components/SweepPanel.tsx';
import { commandFor } from '../src/renderer/src/state/keys.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { SweepDefinition, SweepRecord } from '../src/shared/sweep.ts';
import { sequence, type SequenceState } from '../src/main/stats/index.ts';
import { pairBudget } from '../src/shared/sweep.ts';
import { sequenceLine } from '../src/shared/seq.ts';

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
    {
      attemptId: 'fit-act-a',
      values: { episodes: 10 },
      state: 'ended',
      metric: 0.421,
      reason: null,
      recordedAt: AT,
      gpu: true,
      probes: null,
      paired: { wins: 7, losses: 2, ties: 1 },
    },
    {
      attemptId: 'fit-act-b',
      values: { episodes: 20 },
      state: 'ended',
      metric: 0.577,
      reason: null,
      recordedAt: AT,
      gpu: true,
      probes: null,
      paired: { wins: 12, losses: 5, ties: 3 },
    },
    {
      attemptId: 'fit-act-c',
      values: { episodes: 40 },
      state: 'failed',
      metric: null,
      reason: 'the checkpoint never appeared: the job exited 1 after six minutes',
      recordedAt: AT,
      gpu: false,
      probes: null,
    },
  ],
  stoppedEarly: null,
};

const POLISH: SweepDefinition = {
  id: 'sweep-loss-polish',
  name: 'loss over episodes and epochs',
  base: { takes: '/lab/libero', episodes: 20, epochs: 10, slug: 'lerobot/act', gpu: false },
  knobs: [
    { name: 'episodes', values: [10, 20, 40] },
    { name: 'epochs', values: [5, 10] },
  ],
  metric: { name: 'loss', direction: 'lower' },
  stop: { kind: 'max-runs', runs: 4 },
  prune: { kind: 'below-incumbent', at: 2 },
  createdAt: AT,
};

const POLISH_RECORD: SweepRecord = {
  definition: POLISH,
  runs: [
    {
      attemptId: 'polish-a',
      values: { episodes: 10, epochs: 5 },
      state: 'exited',
      metric: 0.0712,
      reason: null,
      recordedAt: AT,
      gpu: false,
      probes: [
        { step: 1, value: 0.0982 },
        { step: 2, value: 0.0811 },
        { step: 5, value: 0.0712 },
      ],
    },
    {
      attemptId: 'polish-b',
      values: { episodes: 20, epochs: 5 },
      state: 'exited',
      metric: 0.0604,
      reason: null,
      recordedAt: AT,
      gpu: false,
      probes: [
        { step: 1, value: 0.0801 },
        { step: 2, value: 0.0699 },
        { step: 5, value: 0.0604 },
      ],
    },
    {
      attemptId: 'polish-c',
      values: { episodes: 40, epochs: 5 },
      state: 'exited',
      metric: 0.0665,
      reason: null,
      recordedAt: AT,
      gpu: false,
      probes: [
        { step: 1, value: 0.0905 },
        { step: 2, value: 0.07 },
        { step: 5, value: 0.0665 },
      ],
    },
    {
      attemptId: 'polish-d',
      values: { episodes: 10, epochs: 10 },
      state: 'failed',
      metric: null,
      reason: 'the checkpoint never appeared: the job exited 1 after six minutes',
      recordedAt: AT,
      gpu: false,
      probes: null,
      paired: null,
    },
  ],
  stoppedEarly: null,
  sequence: null,
  sequenceAbsence: null,
};

/** The record the channel returns once the boundary has been read, computed rather than typed. */
async function recordWithBoundary(): Promise<SweepRecord> {
  const pairs = RECORD.runs.reduce(
    (total, run) => ({
      wins: total.wins + (run.paired?.wins ?? 0),
      losses: total.losses + (run.paired?.losses ?? 0),
      ties: total.ties + (run.paired?.ties ?? 0),
    }),
    { wins: 0, losses: 0, ties: 0 },
  );
  const state = await sequence({ ...pairs, budget: pairBudget(DEFINITION) });
  return { ...RECORD, sequence: state };
}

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

  it('repairs a saved metric with no direction to the direction that metric has, and says so before the run', async () => {
    const directionless: SweepDefinition = {
      ...DEFINITION,
      metric: { name: 'coverage', direction: 'none' },
    };
    const bridge = bridgeFor({ sweeps: vi.fn(async () => [directionless]), sweep: vi.fn(async () => ({ ...RECORD, definition: directionless })) });
    (window as unknown as { kepler: unknown }).kepler = bridge;
    act(() => root.render(<SweepPanel />));
    await settle();

    expect(container.querySelector('[data-sweep-metric-line]')?.textContent).toContain(
      'ranked by coverage, higher is better',
    );
    await act(async () => {
      (container.querySelector('[data-sweep-run]') as HTMLButtonElement).click();
      await Promise.resolve();
      await Promise.resolve();
    });
    await settle();
    expect(bridge.saveSweep).toHaveBeenCalledWith(
      expect.objectContaining({ metric: { name: 'coverage', direction: 'higher' } }),
    );
    expect(bridge.runSweep).toHaveBeenCalledWith(DEFINITION.id);
  });

  it('draws the swept knobs as parallel axes, colours each trial by the metric and names the absent one', async () => {
    const bridge = bridgeFor({ sweeps: vi.fn(async () => [POLISH]), sweep: vi.fn(async () => POLISH_RECORD) });
    (window as unknown as { kepler: unknown }).kepler = bridge;
    act(() => root.render(<SweepPanel />));
    await settle();

    expect(bridge.sweep).toHaveBeenCalledWith(POLISH.id);
    const strip = container.querySelector('[data-sweep-coordinates]');
    expect(strip?.getAttribute('data-trials')).toBe('4');
    const axes = [...container.querySelectorAll('[data-sweep-axis]')].map((axis) =>
      axis.getAttribute('data-sweep-axis'),
    );
    expect(axes).toEqual(['episodes', 'epochs']);
    expect(container.querySelectorAll('[data-sweep-trial]')).toHaveLength(4);
    expect(container.querySelector('[data-sweep-coordinates-key]')?.textContent).toContain(
      'ranked by loss, lower is better',
    );
    expect(container.querySelector('[data-sweep-coordinates-absent-trials]')?.textContent).toBe(
      'no colour for polish-d: it measured no loss, so the line is dashed rather than placed on the scale',
    );
    expect(container.querySelector('[data-sweep-metric-line]')?.textContent).toContain('ranked by loss');
    expect(container.querySelector('[data-sweep-prune-line]')?.textContent).toBe(
      'prunes a trial at step 2 when its loss there already sits below the incumbent',
    );
  });

  it('draws a pruned trial as a cut bar with the step and the incumbent it lost to, never as a zero', async () => {
    (window as unknown as { kepler: unknown }).kepler = bridgeFor({
      sweeps: vi.fn(async () => [POLISH]),
      sweep: vi.fn(async () => POLISH_RECORD),
    });
    act(() => root.render(<SweepPanel />));
    await settle();

    const pruned = container.querySelector('[data-sweep-pruned]');
    expect(pruned?.getAttribute('data-sweep-pruned')).toBe('polish-c');
    expect(container.querySelector('[data-sweep-value="polish-c"]')?.textContent).toBe(
      'pruned at step 2: loss 0.0700 against 0.0604 at polish-b',
    );
    expect(container.querySelector('[data-sweep-row="polish-c"]')?.getAttribute('data-best')).toBe('no');
    expect(container.querySelector('[data-sweep-row="polish-b"]')?.getAttribute('data-best')).toBe('yes');
    expect(container.querySelector('[data-sweep-winner]')?.textContent).toBe(
      'the best of these runs is episodes 20, epochs 5 at 0.0604',
    );
  });

  it('draws the boundary from the record the live channel returned, with three ticks and its verdict', async () => {
    const record = await recordWithBoundary();
    const bridge = bridgeFor({ sweep: vi.fn(async () => record) });
    (window as unknown as { kepler: unknown }).kepler = bridge;
    act(() => root.render(<SweepPanel />));
    await settle();

    expect(bridge.sweep).toHaveBeenCalledWith(DEFINITION.id);
    expect(bridge.sweeps).toHaveBeenCalled();
    const strip = container.querySelector('[data-sweep-sequence]');
    expect(strip?.getAttribute('data-decided')).toBe('no');
    expect(strip?.getAttribute('data-pairs')).toBe('26');
    expect(strip?.getAttribute('data-budget')).toBe('70');
    expect(container.querySelectorAll('[data-sweep-seq-tick]')).toHaveLength(3);
    expect(container.querySelector('[data-sweep-seq-verdict]')?.textContent).toBe(sequenceLine(record.sequence!));
    expect(container.querySelector('[data-sweep-seq-verdict]')?.textContent).toContain('continue, undecided');
    expect(container.querySelector('[data-sweep-seq-reading]')?.textContent).toContain('hedged-capital-betting-sequence');
    expect(container.querySelector('[data-sweep-seq-band]')?.getAttribute('style')).toContain('left');
    expect(container.querySelector('[data-sweep-seq-ties]')?.textContent).toBe(
      '4 ties were dropped: both arms finished those episodes at the same score',
    );
  });

  it('carries the pair count a stopped sweep stopped at, and says which rule stopped it', async () => {
    const stopped: SequenceState = {
      method: 'hedged-capital-betting-sequence',
      confidence: 0.95,
      budget: 90,
      pairs: 30,
      wins: 24,
      losses: 6,
      ties: 0,
      rate: 0.8,
      low: 0.528,
      high: 1,
      decided: true,
      side: 'ahead',
      crossedAt: 30,
      resolvesAt: null,
    };
    const record: SweepRecord = {
      ...RECORD,
      stoppedEarly: 'the betting confidence sequence crossed at 30 of 90 pairs with the rate above one half',
      sequence: stopped,
    };
    (window as unknown as { kepler: unknown }).kepler = bridgeFor({ sweep: vi.fn(async () => record) });
    act(() => root.render(<SweepPanel />));
    await settle();

    expect(container.querySelector('[data-sweep-sequence]')?.getAttribute('data-decided')).toBe('yes');
    expect(container.querySelector('[data-sweep-seq-verdict]')?.textContent).toBe(
      'stop, decided · stopped at 30 of 90 · boundary crossed above one half',
    );
    expect(container.querySelector('[data-sweep-seq-stop]')?.textContent).toBe(
      'stopped by: the betting confidence sequence crossed at 30 of 90 pairs with the rate above one half',
    );
  });

  it('gives the absence of a boundary a sentence rather than an empty track', async () => {
    (window as unknown as { kepler: unknown }).kepler = bridgeFor();
    act(() => root.render(<SweepPanel />));
    await settle();

    expect(container.querySelector('[data-sweep-sequence]')?.getAttribute('data-decided')).toBe('none');
    expect(container.querySelectorAll('[data-sweep-seq-tick]')).toHaveLength(0);
    expect(container.querySelector('[data-sweep-seq-verdict]')?.textContent).toContain('no boundary yet: a pair is one episode');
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
