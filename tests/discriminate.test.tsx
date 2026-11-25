import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NEWCOMBE_METHOD,
  TARGET_POINTS,
  conditionLine,
  conditionSql,
  discriminate,
  newcombeDifference,
  numbersLine,
  powerLine,
  ticksOf,
  unmeasuredLine,
  type CorpusRow,
} from '../src/shared/discriminate.ts';
import { roughly, twoProportionSampleSize } from '../src/shared/stats.ts';
import { DEMO_CONDITION, DEMO_CORPUS, SHORT_CORPUS, corpusFromHash } from '../src/renderer/src/stations/episode/query-fixtures.ts';
import { DiscriminateBar } from '../src/renderer/src/stations/episode/DiscriminateBar.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the interval is Newcombe\'s, not an approximation of it', () => {
  it('matches the published method 10 example', () => {
    // Newcombe (1998), the worked example with 56/70 against 48/80: a 0.2 difference
    // bounded by the two Wilson intervals rather than by a normal approximation.
    const difference = newcombeDifference(56, 70, 48, 80)!;
    expect(difference.method).toBe(NEWCOMBE_METHOD);
    expect(difference.difference).toBeCloseTo(0.2, 6);
    expect(difference.low).toBeCloseTo(0.0524, 2);
    expect(difference.high).toBeCloseTo(0.3339, 2);
  });

  it('refuses an arm with nothing scored rather than printing a degenerate interval', () => {
    expect(newcombeDifference(3, 0, 4, 27)).toBeNull();
    expect(newcombeDifference(0, 4, 0, 9)?.difference).toBe(0);
  });
});

describe('the query answers in counts, not in a number', () => {
  const answer = discriminate(DEMO_CORPUS, DEMO_CONDITION, TARGET_POINTS);

  it('counts the subset, its complement and what nobody measured', () => {
    expect(answer.subset.failed).toBe(18);
    expect(answer.subset.scored).toBe(23);
    expect(answer.complement.failed).toBe(4);
    expect(answer.complement.scored).toBe(27);
    expect(answer.unmeasured).toBe(6);
    expect(answer.total).toBe(56);
  });

  it('prints the three numbers with the difference and its interval', () => {
    expect(numbersLine(answer)).toBe('18 of 23 \u00b7 4 of 27 \u00b7 +63 points [37, 78]');
  });

  it('refuses to call this settled, and names the count it would take', () => {
    // 4 of 27 is a 14.8 percent baseline; separating ten points from it needs 140.
    expect(answer.power.needed).toBe(140);
    expect(answer.power.have).toBe(23);
    expect(answer.power.canSeparate).toBe(false);
    expect(powerLine(answer)).toBe('needs 140 to separate 10 points \u00b7 you have 23 \u00b7 6 unmeasured');
    expect(unmeasuredLine(answer)).toBe('6 unmeasured');
  });

  it('says yes when the corpus can actually separate the difference', () => {
    const enough = discriminate(
      [
        ...Array.from({ length: 200 }, (_, at) => ({ episode: at, matched: true, failed: at < 160 })),
        ...Array.from({ length: 200 }, (_, at) => ({ episode: 200 + at, matched: false, failed: at < 30 })),
      ],
      DEMO_CONDITION,
    );
    expect(enough.power.canSeparate).toBe(true);
    expect(powerLine(enough)).toContain('enough: 200 of the');
  });

  it('says there is nothing to compare against when the complement is empty', () => {
    const oneSided = discriminate(SHORT_CORPUS.filter((row) => row.matched === true), DEMO_CONDITION);
    expect(oneSided.power.needed).toBe(0);
    expect(powerLine(oneSided)).toContain('no rate to compare against');
  });

  it('compiles the condition to SQL a person can read', () => {
    expect(conditionLine(DEMO_CONDITION)).toBe('fails when gripper closes before contact');
    expect(conditionSql(DEMO_CONDITION)).toBe(
      'SELECT episode, failed\n  FROM run_sheet\n WHERE gripper_closes_before_contact IS TRUE',
    );
  });

  it('draws fifty ticks at most, and marks a bucket by what is in it', () => {
    expect(ticksOf([])).toEqual([]);
    expect(ticksOf(DEMO_CORPUS).length).toBeLessThanOrEqual(50);
    const mixed: CorpusRow[] = [
      { episode: 0, matched: true, failed: true },
      { episode: 1, matched: true, failed: false },
      { episode: 2, matched: null, failed: null },
    ];
    expect(ticksOf(mixed).map((tick) => tick.state)).toEqual(['fail', 'pass', 'unknown']);
  });

  it('keeps the two proportion arithmetic in one place', () => {
    // The station's sentence and the query's refusal are the same form read twice.
    expect(twoProportionSampleSize(0.7, 0.65)).toBe(1377);
    expect(roughly(twoProportionSampleSize(0.7, 0.65))).toBe(1400);
  });
});

describe('the bar', () => {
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

  it('prints the condition, the numbers and the refusal', () => {
    act(() => root.render(<DiscriminateBar corpus={DEMO_CORPUS} condition={DEMO_CONDITION} />));
    expect(container.querySelector('[data-condition]')?.textContent).toBe('fails when gripper closes before contact');
    expect(container.querySelector('[data-numbers]')?.textContent).toContain('18 of 23');
    expect(container.querySelector('.discriminate')?.getAttribute('data-discriminate')).toBe('refused');
    expect(container.querySelector('[data-power="short"]')?.textContent).toContain('needs 140 to separate 10 points');
    expect(container.querySelector('[data-unmeasured]')?.textContent).toBe('6 unmeasured');
    expect(container.querySelectorAll('.discriminate-tick').length).toBeLessThanOrEqual(50);
  });

  it('opens the compiled SQL only when asked', () => {
    act(() => root.render(<DiscriminateBar corpus={DEMO_CORPUS} condition={DEMO_CONDITION} />));
    expect(container.querySelector('[data-sql]')).toBeNull();
    act(() => (container.querySelector('.discriminate-sql-toggle') as HTMLButtonElement).click());
    expect(container.querySelector('[data-sql]')?.textContent).toContain('FROM run_sheet');
    expect((container.querySelector('.discriminate-sql-toggle') as HTMLButtonElement).getAttribute('aria-expanded')).toBe('true');
  });

  it('says what it cannot do when nothing has been scored', () => {
    act(() => root.render(<DiscriminateBar corpus={null} condition={DEMO_CONDITION} />));
    expect(container.querySelector('.discriminate')?.getAttribute('data-discriminate')).toBe('unscored');
    expect(container.querySelector('[data-absent]')?.textContent).toContain('no run sheet is open');
    // No empty strip and no zero: an unscored corpus draws no ticks at all.
    expect(container.querySelectorAll('.discriminate-tick').length).toBe(0);
    expect(container.querySelector('[data-numbers]')).toBeNull();
  });

  it('hashes to the demo and short corpora, and to nothing else', () => {
    expect(corpusFromHash('#query=demo')?.length).toBe(56);
    expect(corpusFromHash('#query=short')?.length).toBe(26);
    expect(corpusFromHash('#query=nonsense')).toBeNull();
  });
});
