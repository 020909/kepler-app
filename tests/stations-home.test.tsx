// @vitest-environment jsdom
/**
 * Home's two states: what you ran last, and what you would run next.
 *
 * A person who has run the loop before should not have to open Evaluate to remember their own work,
 * and a person who has never run it should meet the field rather than an empty band. So the same
 * surface has to be useful both ways, and the assertion that matters is the negative one: with no
 * record at all, Home draws no recent work — it does not draw an empty band that reads as a failure.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LoopStation } from '../src/renderer/src/stations/loop/LoopStation.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { FossilIndexView } from '../src/shared/fossil.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const RECORD: FossilIndexView = {
  root: '/lab/fossils',
  indexFile: '/lab/fossils/index.json',
  attempts: [
    {
      id: 412,
      kind: 'train',
      job: 'so101-pick',
      path: '/lab/fossils/412',
      stamp: '2026-11-30/13-04-11',
      startedAtMs: Date.UTC(2026, 10, 30, 13, 4, 11),
      clockSource: 'directory',
      order: 0,
      config: null,
      file: '/lab/fossils/412/config.json',
    },
  ],
  evaluations: [
    {
      id: 7,
      attemptId: 412,
      file: '/lab/fossils/412/eval.json',
      rollouts: 40,
      successes: 28,
      rate: 70,
      seedMin: 1,
      seedMax: 40,
      seedsContiguous: true,
      checkpointId: null,
      evalSeconds: 12,
      statedRate: 70,
    },
  ],
  files: [],
  notes: [],
  totals: { attempts: 1, evaluations: 1, rollouts: 40 },
};

describe('home', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useKeplerStore.setState({ station: 'loop', dataset: { status: 'idle' }, selection: null, iterationId: null } as never);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useKeplerStore.setState({ fossils: { status: 'idle' }, claims: [], runs: [], iterationId: null } as never);
  });

  it('offers the composer and no recent work when nothing has run', async () => {
    useKeplerStore.setState({ fossils: { status: 'idle' }, claims: [], runs: [] } as never);
    await act(async () => root.render(<LoopStation />));
    expect(container.querySelector('.loop-input'), 'the field is the way in').not.toBeNull();
    expect(container.querySelector('[data-recent-work]'), 'no empty band for a record that holds nothing').toBeNull();
  });

  it('is its own empty state: the mark, the question, one line, and examples under the composer', async () => {
    useKeplerStore.setState({ fossils: { status: 'idle' }, claims: [], runs: [] } as never);
    await act(async () => root.render(<LoopStation />));
    expect(container.querySelector('[data-loop-empty-frame] [data-kepler-mark]'), 'the mark over the question').not.toBeNull();
    expect(container.querySelector('#loop-title')?.textContent).toBe('What should the robot learn?');
    expect((container.querySelector('.loop-lede')?.textContent ?? '').length).toBeGreaterThan(20);
    expect(container.querySelectorAll('[data-loop-chip]').length, 'examples are the one press').toBeGreaterThan(0);
    // No second empty card under the composer: the hero already says what a run leaves behind.
    expect(container.querySelector('[data-empty-state]')).toBeNull();
  });

  it('shows what ran last when the record holds a run', async () => {
    useKeplerStore.setState({ fossils: { status: 'ready', index: RECORD }, claims: [], runs: [] } as never);
    await act(async () => root.render(<LoopStation />));
    const band = container.querySelector('[data-recent-work]');
    expect(band, 'recent work is on Home').not.toBeNull();
    expect(band?.getAttribute('data-recent-work')).toBe('1');
    expect(container.querySelector('[data-recent-iteration]')?.getAttribute('data-recent-iteration')).toBe('#412/7');
    // The composer stays: recent work sits under the field rather than replacing it.
    expect(container.querySelector('.loop-input')).not.toBeNull();
  });
});
