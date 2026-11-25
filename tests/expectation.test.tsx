import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  episodesInReference,
  expectationLine,
  expectationSentence,
  expectationVerdict,
  expectedInterval,
  overlaps,
  type ExpectationResult,
} from '../src/renderer/src/stations/train/expectation.ts';
import { EXPECTATION_FIXTURES, EXPECTATION_REFERENCE } from '../src/renderer/src/stations/train/expectation-fixtures.ts';
import { ExpectationBox, parseEpisodes } from '../src/renderer/src/stations/train/ExpectationBox.tsx';
import { ExpectationRow } from '../src/renderer/src/stations/train/ExpectationRow.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the expectation is computed, never described', () => {
  it('turns ± a tolerance into an interval and reads overlap both ways', () => {
    const expected = expectedInterval(EXPECTATION_FIXTURES.consistent.expectation);
    expect(expected).toEqual({ low: 64, high: 72 });
    expect(overlaps(expected, { low: 68, high: 74 })).toBe(true);
    expect(overlaps(expected, { low: 55, high: 61 })).toBe(false);
    // A shared endpoint is agreement, not a miss.
    expect(overlaps({ low: 64, high: 72 }, { low: 72, high: 80 })).toBe(true);
  });

  it('says consistent, no action when the intervals overlap, even with a surprise written', () => {
    expect(expectationVerdict(EXPECTATION_FIXTURES.consistent)).toBe('consistent');
    expect(expectationSentence(EXPECTATION_FIXTURES.consistent)).toBe(
      '#413 expected 68 [64,72], got 71 [68,74], episodes right, consistent, no action, wrong about the wrist camera',
    );
  });

  it('marks a confident miss amber until somebody has said what surprised them', () => {
    expect(expectationVerdict(EXPECTATION_FIXTURES['confident-miss'])).toBe('confident-miss');
    expect(expectationVerdict(EXPECTATION_FIXTURES.confirmed)).toBe('confirmed');
    expect(expectationSentence(EXPECTATION_FIXTURES['confident-miss'])).toContain(
      'a confident miss, unacknowledged',
    );
    expect(expectationSentence(EXPECTATION_FIXTURES.unchecked)).toContain('episodes wrong');
  });

  it('prints the box line from the typed fields', () => {
    expect(expectationLine(EXPECTATION_FIXTURES.consistent.expectation)).toBe(
      'expect · 68% ± 4 · episodes 401, 402, 588',
    );
  });

  it('refuses an episode the reference set does not hold', () => {
    const named = { ...EXPECTATION_FIXTURES.consistent.expectation, episodes: [401, 9999] };
    expect(episodesInReference(named, EXPECTATION_REFERENCE)).toEqual({ ok: false, missing: [9999] });
    expect(episodesInReference(EXPECTATION_FIXTURES.consistent.expectation, EXPECTATION_REFERENCE).ok).toBe(true);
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

  it('parses episode ids out of whatever a person types', () => {
    expect(parseEpisodes('401, 402, 588')).toEqual([401, 402, 588]);
    expect(parseEpisodes('401 402,588')).toEqual([401, 402, 588]);
    expect(parseEpisodes('401, , x')).toEqual([401]);
  });

  it('does not offer a launch while the box is incomplete, and offers one when it is', () => {
    const onReady = vi.fn();
    act(() => root.render(<ExpectationBox value={null} reference={EXPECTATION_REFERENCE} onReady={onReady} />));
    expect(container.querySelector('.expectation')?.getAttribute('data-expectation')).toBe('incomplete');

    const change = container.querySelector('#expectation-change') as HTMLInputElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(change, 'retargeted the wrist camera');
      change.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(onReady).not.toHaveBeenCalled();

    const numbers = [...container.querySelectorAll('.expectation-number')] as HTMLInputElement[];
    const episodes = container.querySelector('.expectation-episodes') as HTMLInputElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(numbers[0] as HTMLInputElement, '68');
      numbers[0]?.dispatchEvent(new Event('input', { bubbles: true }));
      setter?.call(numbers[1] as HTMLInputElement, '4');
      numbers[1]?.dispatchEvent(new Event('input', { bubbles: true }));
      setter?.call(episodes, '401, 402');
      episodes.dispatchEvent(new Event('input', { bubbles: true }));
    });

    expect(container.querySelector('.expectation')?.getAttribute('data-expectation')).toBe('ready');
    expect(container.querySelector('[data-expectation-line]')?.textContent).toContain('episodes 401, 402');
  });

  it('shows an unknown episode as a refusal in place', () => {
    act(() =>
      root.render(
        <ExpectationBox value={{ ...EXPECTATION_FIXTURES.consistent.expectation, episodes: [401, 9999] }} reference={EXPECTATION_REFERENCE} />,
      ),
    );
    expect(container.querySelector('.expectation-refusal')?.textContent).toContain('9999');
  });

  it('renders the returned row, amber only for an unacknowledged miss', () => {
    act(() => root.render(<ExpectationRow result={EXPECTATION_FIXTURES['confident-miss']} />));
    const section = container.querySelector('.expectation-row');
    expect(section?.getAttribute('data-amber')).toBe('yes');
    expect(container.querySelector('.expectation-row-ask')?.textContent).toContain(
      'cannot be accepted until you confirm the expectation',
    );

    act(() => root.render(<ExpectationRow result={EXPECTATION_FIXTURES.consistent} />));
    expect(container.querySelector('.expectation-row')?.getAttribute('data-amber')).toBeNull();
    expect(container.querySelector('.expectation-row-ask')).toBeNull();
    expect(container.querySelector('.expectation-row-sentence')?.textContent).toContain(
      'consistent, no action',
    );
  });

  it('confirms the expectation, and stops asking once it is confirmed', () => {
    const onAcknowledge = vi.fn();
    act(() => root.render(<ExpectationRow result={EXPECTATION_FIXTURES['confident-miss']} onAcknowledge={onAcknowledge} />));
    const button = container.querySelector('.expectation-row-confirm') as HTMLButtonElement;
    act(() => button.click());
    expect(onAcknowledge).toHaveBeenCalledTimes(1);

    act(() => root.render(<ExpectationRow result={EXPECTATION_FIXTURES.confirmed} onAcknowledge={onAcknowledge} />));
    expect((container.querySelector('.expectation-row-confirm') as HTMLButtonElement).disabled).toBe(true);
  });
});
