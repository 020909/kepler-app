import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rollUp, rollupLine, takeFrom, takeLine, type Take } from '../src/shared/take.ts';
import { TakesPanel } from '../src/renderer/src/stations/train/TakesPanel.tsx';
import { TAKES_FIXTURES, takesFromHash } from '../src/renderer/src/stations/train/takes-fixtures.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('a take that cannot name its attempt is refused', () => {
  it('refuses a line with no attempt, and says why in its own words', () => {
    const reading = takeFrom({ episode: 3, success: true, ms: 2100 }, { attemptId: null, at: '2026-11-25T09:00:00Z' });
    expect(reading.take).toBeNull();
    expect(reading.refusal?.code).toBe('no-attempt');
    expect(reading.refusal?.sentence).toContain('cannot be a take');
    expect(reading.refusal?.sentence).toContain('a count with no author');
  });

  it('refuses a line that names no episode', () => {
    const reading = takeFrom({ success: true }, { attemptId: 'attempt 415', at: '2026-11-25T09:00:00Z' });
    expect(reading.take).toBeNull();
    expect(reading.refusal?.code).toBe('no-episode');
  });

  it('accepts the runner\'s own shape and carries the provenance it does not state', () => {
    const reading = takeFrom(
      { kind: 'take', take: { episode: 4, success: true, reward: 1, ms: 2410 } },
      { attemptId: 'attempt 415', policy: 'act', config: 'a11f3c9', at: '2026-11-25T09:04:00Z' },
    );
    expect(reading.refusal).toBeNull();
    expect(reading.take?.attemptId).toBe('attempt 415');
    expect(reading.take?.episode).toBe(4);
    expect(reading.take?.policy).toBe('act');
    expect(reading.take?.config).toBe('a11f3c9');
    expect(reading.take?.ms).toBe(2410);
    // The runner's coverage reward is the coverage: one number, named once.
    expect(reading.take?.coverage).toBe(1);
  });
});

describe('a missing success flag is not a failure', () => {
  it('keeps it out of the measured count and out of the failure count', () => {
    const rollup = rollUp(TAKES_FIXTURES.measured.takes);
    expect(rollup.takes).toBe(10);
    expect(rollup.unrecorded).toBe(1);
    // Nine takes recorded a success flag: one crossed the threshold, eight did not.
    expect(rollup.succeeded).toBe(1);
    expect(rollup.failed).toBe(8);
    expect(rollupLine(rollup)).toContain('1 of 9 crossed the success threshold');
    expect(rollupLine(rollup)).toContain('1 unrecorded');
  });

  it('says a take recorded no outcome rather than calling it a failure', () => {
    const unrecorded = TAKES_FIXTURES.measured.takes.find((take) => take.success === null);
    expect(unrecorded).toBeDefined();
    expect(takeLine(unrecorded as Take)).toContain('success not recorded');
    expect(takeLine(unrecorded as Take)).not.toContain('failed');
  });

  it('names the take that took longest, and says nothing about durations when none were recorded', () => {
    const rollup = rollUp(TAKES_FIXTURES.measured.takes);
    expect(rollup.slowest?.ms).toBe(41200);
    expect(rollupLine(rollup)).toContain('slowest 41.2 s');

    const untimed = TAKES_FIXTURES.measured.takes.map((take) => ({ ...take, ms: null }));
    expect(rollupLine(rollUp(untimed))).not.toContain('slowest');
  });

  it('leads with coverage, because that is the number the loop compares', () => {
    const rollup = rollUp(TAKES_FIXTURES.measured.takes);
    expect(rollup.coverage?.n).toBe(10);
    expect(rollup.coverage?.mean).toBeCloseTo(0.39, 6);
    // The interval comes from the spread of the ten takes, not from a threshold.
    expect(rollup.coverage?.low).toBeLessThan(0.39);
    expect(rollup.coverage?.high).toBeGreaterThan(0.39);
    const line = rollupLine(rollup);
    expect(line.indexOf('coverage')).toBeLessThan(line.indexOf('crossed the success threshold'));
    expect(line).toContain('coverage 0.39 [0.35, 0.43]');
  });

  it('refuses to draw an interval from one take, and says which it is', () => {
    const single = rollUp(TAKES_FIXTURES.measured.takes.slice(0, 1));
    expect(single.coverage?.n).toBe(1);
    expect(rollupLine(single)).toContain('one take, so no interval');
  });

  it('says when nothing recorded coverage, rather than printing a zero', () => {
    const silent = TAKES_FIXTURES.measured.takes.map((take) => ({ ...take, coverage: null }));
    const rollup = rollUp(silent);
    expect(rollup.coverage).toBeNull();
    expect(rollupLine(rollup)).toContain('no take recorded coverage');
    expect(rollupLine(rollup)).not.toContain('coverage 0.00');
  });
});

describe('the panel', () => {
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

  it('puts the roll-up above the rows', () => {
    act(() => root.render(<TakesPanel takes={TAKES_FIXTURES.measured.takes} />));
    expect(container.querySelector('[data-rollup]')?.textContent).toContain('coverage 0.39');
    expect(container.querySelectorAll('.takes-row').length).toBe(10);
    expect(container.querySelector('.takes-row[data-outcome="unrecorded"]')).not.toBeNull();
    expect(container.querySelector('.takes-row[data-outcome="failure"]')).not.toBeNull();
  });

  it('opens the episode a take is about, and says so when it cannot', () => {
    const open = vi.fn();
    act(() => root.render(<TakesPanel takes={TAKES_FIXTURES.measured.takes} onOpenEpisode={open} />));
    act(() => (container.querySelector('.takes-open') as HTMLButtonElement).click());
    expect(open).toHaveBeenCalledWith(TAKES_FIXTURES.measured.takes[0].episode);

    act(() => root.render(<TakesPanel takes={TAKES_FIXTURES.measured.takes} />));
    expect((container.querySelector('.takes-open') as HTMLButtonElement).disabled).toBe(true);
    expect(container.querySelector('.takes-open')?.textContent).toBe('no episode to open');
  });

  it('shows a refused line rather than swallowing it', () => {
    act(() => root.render(<TakesPanel takes={[]} refusals={TAKES_FIXTURES.orphaned.refusals} />));
    expect(container.querySelector('.takes')?.getAttribute('data-takes')).toBe('empty');
    expect(container.querySelector('[data-refusal="no-attempt"]')?.textContent).toContain('without an attempt');
  });

  it('says an attempt has finished no episode rather than showing an empty list', () => {
    act(() => root.render(<TakesPanel takes={[]} />));
    expect(container.querySelector('[data-rollup]')?.textContent).toContain('no takes yet');
  });

  it('hashes to the three fixture states', () => {
    expect(takesFromHash('#takes=measured')?.takes.length).toBe(10);
    expect(takesFromHash('#takes=orphaned')?.refusals.length).toBe(10);
    expect(takesFromHash('#takes=nonsense')).toBeNull();
  });
});
