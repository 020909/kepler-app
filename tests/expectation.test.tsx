import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ABANDON_REASONS, EXPECTATION_OVERDUE_DAYS } from '../src/shared/expectation.ts';
import { EXPECTATION_FIXTURES, REFERENCE_EPISODES } from '../src/renderer/src/stations/train/expectation-fixtures.ts';
import { isConfidentMiss, parseEpisodes, rowAsk } from '../src/renderer/src/stations/train/expectation.ts';
import { ExpectationBox } from '../src/renderer/src/stations/train/ExpectationBox.tsx';
import { ExpectationRow } from '../src/renderer/src/stations/train/ExpectationRow.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the expectation is the resolver\'s, read at two moments', () => {
  it('answers consistent, no action when the intervals overlap, and keeps the note', () => {
    const comparison = EXPECTATION_FIXTURES.consistent.comparison;
    expect(comparison?.kind).toBe('consistent');
    expect(comparison?.acceptable).toBe(true);
    expect(comparison?.sentence).toContain('consistent, no action');
    expect(isConfidentMiss(comparison)).toBe(false);
  });

  it('makes a confident miss amber and still acceptable, because it is a finding', () => {
    const comparison = EXPECTATION_FIXTURES['confident-miss'].comparison;
    expect(comparison?.kind).toBe('below');
    expect(isConfidentMiss(comparison)).toBe(true);
    // A miss is settled arithmetic: the person may accept it, having been told.
    expect(comparison?.acceptable).toBe(true);
    expect(comparison?.sentence).toContain('#413 expected 68 [64,72]');
  });

  it('will not let an iteration be accepted before the run returns, or after it was abandoned', () => {
    expect(EXPECTATION_FIXTURES.waiting.comparison?.kind).toBe('unconfirmed');
    expect(EXPECTATION_FIXTURES.waiting.comparison?.acceptable).toBe(false);
    expect(rowAsk(EXPECTATION_FIXTURES.waiting.comparison)).toContain('cannot be accepted');

    expect(EXPECTATION_FIXTURES.abandoned.comparison?.kind).toBe('abandoned');
    expect(EXPECTATION_FIXTURES.abandoned.comparison?.acceptable).toBe(false);
    expect(rowAsk(EXPECTATION_FIXTURES.abandoned.comparison)).toContain('recorded debt');
    expect(ABANDON_REASONS).toContain('run-never-returned');
  });

  it('calls a run overdue rather than closing it, however long it has been', () => {
    const comparison = EXPECTATION_FIXTURES.overdue.comparison;
    expect(comparison?.kind).toBe('unconfirmed');
    expect(comparison?.sentence).toContain('overdue, and Kepler will not close it for you');
    // The sentence says how long, not the threshold: the rule is E2's and is asserted
    // by their own tests; what the row owes is the days and the refusal to close it.
    expect(comparison?.sentence).toContain('has no result after 8 days');
    expect(EXPECTATION_OVERDUE_DAYS).toBe(7);
  });

  it('refuses an expectation resting on an episode the reference set does not hold', () => {
    const refused = EXPECTATION_FIXTURES.refused;
    expect(refused.comparison).toBeNull();
    expect(refused.refusal?.code).toBe('episode-not-in-reference');
    expect(refused.refusal?.sentence).toContain('9999');
    expect(refused.refusal?.sentence).toContain('a wish rather than a prediction');
  });

  it('offers the reference episodes, and parses only what a person typed', () => {
    expect(REFERENCE_EPISODES.length).toBeGreaterThan(3);
    expect(parseEpisodes('4, 5')).toEqual([4, 5]);
    expect(parseEpisodes('')).toEqual([]);
    expect(parseEpisodes('4, , x')).toEqual([4]);
  });
});

describe('the two surfaces', () => {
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

  it('prints the row verbatim, and offers accept only beside a record that can carry it', () => {
    // A comparison with no record behind it is a number with no prediction: the row prints the
    // sentence and offers no accept, because there is nothing to accept *against*.
    act(() => root.render(<ExpectationRow answer={EXPECTATION_FIXTURES.consistent} />));
    expect(container.querySelector('.expectation-row-sentence')?.textContent).toBe(
      EXPECTATION_FIXTURES.consistent.comparison?.sentence,
    );
    expect(container.querySelector('.expectation-row-confirm')).toBeNull();

    const record = {
      attemptId: '413',
      change: 'retargeted the wrist camera',
      expectedRate: 68,
      tolerancePoints: 4,
      episodes: [4, 5],
      writtenAt: '2026-11-26T09:00:00.000Z',
      confirmedAt: null,
      surprise: null,
    };
    act(() =>
      root.render(
        <ExpectationRow
          answer={EXPECTATION_FIXTURES.waiting}
          record={record}
          gate={{ open: false, confirmed: false, line: 'waiting for the run to return' }}
        />,
      ),
    );
    expect((container.querySelector('.expectation-row-confirm') as HTMLButtonElement).disabled).toBe(true);
    expect(container.querySelector('[data-expectation-gate="closed"]')?.textContent).toBe('waiting for the run to return');

    const onAccept = vi.fn();
    act(() =>
      root.render(
        <ExpectationRow
          answer={EXPECTATION_FIXTURES.consistent}
          record={record}
          gate={{ open: true, confirmed: false, line: 'accepting records that you expected this' }}
          onAccept={onAccept}
        />,
      ),
    );
    const button = container.querySelector('.expectation-row-confirm') as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    act(() => button.click());
    expect(onAccept).toHaveBeenCalledTimes(1);
  });

  it('asks for the sentence a confident miss requires before it will accept', () => {
    const record = {
      attemptId: '413',
      change: 'retargeted the wrist camera',
      expectedRate: 68,
      tolerancePoints: 4,
      episodes: [4, 5],
      writtenAt: '2026-11-26T09:00:00.000Z',
      confirmedAt: null,
      surprise: null,
    };
    act(() =>
      root.render(
        <ExpectationRow
          answer={EXPECTATION_FIXTURES['confident-miss']}
          record={record}
          gate={{ open: false, confirmed: false, line: 'say what surprised you first' }}
          surprise=""
        />,
      ),
    );
    expect(container.querySelector('[data-expectation-surprise]')).not.toBeNull();
    expect((container.querySelector('.expectation-row-confirm') as HTMLButtonElement).disabled).toBe(true);
  });

  it('marks only a confident miss amber', () => {
    act(() => root.render(<ExpectationRow answer={EXPECTATION_FIXTURES['confident-miss']} />));
    expect(container.querySelector('.expectation-row')?.getAttribute('data-amber')).toBe('yes');

    act(() => root.render(<ExpectationRow answer={EXPECTATION_FIXTURES.consistent} />));
    expect(container.querySelector('.expectation-row')?.getAttribute('data-amber')).toBeNull();
  });

  it('hands the entry over as typed, change line and three columns, for the record to keep', () => {
    const onEntry = vi.fn();
    act(() =>
      root.render(<ExpectationBox attemptId="413" referenceEpisodes={REFERENCE_EPISODES} onEntry={onEntry} />),
    );
    const change = container.querySelector('#expectation-change') as HTMLInputElement;
    const rate = container.querySelector('[aria-label="expected success rate, in points"]') as HTMLInputElement;
    const band = container.querySelector('[aria-label="the band you would call consistent, in points"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    act(() => {
      for (const [input, value] of [
        [change, 'retargeted the wrist camera'],
        [rate, '68'],
        [band, '4'],
      ] as const) {
        setter?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    const last = onEntry.mock.calls[onEntry.mock.calls.length - 1]?.[0];
    expect(last.change).toBe('retargeted the wrist camera');
    expect(last.expectedRate).toBe(68);
    expect(last.tolerancePoints).toBe(4);
    expect(last.attemptId).toBe('413');
  });

  it('offers the dataset\'s episodes as chips instead of a typed id', () => {
    const onAnswer = vi.fn();
    act(() =>
      root.render(<ExpectationBox attemptId="413" referenceEpisodes={REFERENCE_EPISODES} onAnswer={onAnswer} />),
    );
    const chips = [...container.querySelectorAll('.expectation-chip')];
    expect(chips).toHaveLength(REFERENCE_EPISODES.length);

    act(() => (chips[0] as HTMLButtonElement).click());
    expect(container.querySelector('.expectation-chip[data-picked="yes"]')?.textContent).toBe('0');
  });

  it('refuses a bad rate in the resolver\'s words, before anything is launched', () => {
    act(() =>
      root.render(<ExpectationBox attemptId="413" referenceEpisodes={REFERENCE_EPISODES} />),
    );
    // An empty box has no rate; the refusal is the box's own sentence rather than a launch.
    expect(container.querySelector('.expectation')?.getAttribute('data-expectation')).toBe('refused');
    expect(container.querySelector('.expectation-refusal')?.textContent).toContain('must be above 0 and below 100');
  });
});
