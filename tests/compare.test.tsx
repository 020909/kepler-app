import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CompareStation } from '../src/renderer/src/stations/compare/CompareStation.tsx';
import { PLAYHEAD_EVENT } from '../src/renderer/src/state/keys.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { FossilIndexView } from '../src/shared/fossil.ts';
import {
  axisFor,
  barFor,
  positionOn,
  refusalFor,
  roughly,
  sampleSizeForDifference,
  sampleSizeSentence,
  stepPlayhead,
  verdictFrom,
} from '../src/renderer/src/stations/compare/compare.ts';
import type { FossilEvaluation } from '../src/shared/fossil.ts';
import type { PairingReport } from '../src/shared/pairing.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WHOLE: FossilEvaluation = {
  id: 2,
  attemptId: 2,
  file: 'outputs/eval/2025-01-21/09-12-03_pusht/eval_info.json',
  rollouts: 500,
  successes: 327,
  rate: 65.4,
  seedMin: 1000,
  seedMax: 1499,
  seedsContiguous: true,
  evalSeconds: 730.9,
  statedRate: 65.4,
};

const SLICE: FossilEvaluation = {
  ...WHOLE,
  id: 3,
  attemptId: 3,
  rollouts: 50,
  successes: 37,
  rate: 74,
  seedMax: 1049,
};

function report(overrides: Partial<PairingReport> = {}): PairingReport {
  return {
    candidateId: 3,
    baselineId: 2,
    sharedSeeds: Array.from({ length: 50 }, (_, at) => 1000 + at),
    counts: {
      candidateSeeds: 50,
      baselineSeeds: 500,
      shared: 50,
      bothPass: 30,
      bothFail: 13,
      candidateOnly: 4,
      baselineOnly: 3,
    },
    rates: { candidate: 68, baseline: 66, difference: 2, low: -6.2, high: 10.2, confidence: 0.95, method: 'newcombe' },
    mcnemar: { p: 0.21, method: 'mcnemar' },
    outcome: 'indistinguishable',
    refusals: [],
    caveats: [{ code: 'task-set-unknown', message: 'neither file names the dataset revision' }],
    ...overrides,
  };
}

describe('one axis for both intervals', () => {
  it('covers both intervals and snaps outward to a whole step', () => {
    const axis = axisFor([
      { low: 61.1, high: 69.4 },
      { low: 60.4, high: 84.1 },
    ]);
    expect(axis.low).toBe(60);
    expect(axis.high).toBe(85);
    expect(axis.ticks).toEqual([60, 65, 70, 75, 80, 85]);
  });

  it('maps a percentage to a fraction of the scale and clamps outside it', () => {
    const axis = { low: 60, high: 80, ticks: [60, 70, 80] };
    expect(positionOn(axis, 60)).toBe(0);
    expect(positionOn(axis, 70)).toBeCloseTo(0.5, 6);
    expect(positionOn(axis, 95)).toBe(1);
    expect(positionOn(axis, 10)).toBe(0);
  });

  it('makes the smaller sample the wider bar, which is the point of drawing them together', () => {
    const axis = axisFor([
      { low: 61.1, high: 69.4 },
      { low: 60.4, high: 84.1 },
    ]);
    const wide = barFor(axis, { id: 'a', label: 'fifty', rate: 74, low: 60.4, high: 84.1, n: 50, seeds: '1000-1049' });
    const narrow = barFor(axis, { id: 'b', label: 'five hundred', rate: 65.4, low: 61.1, high: 69.4, n: 500, seeds: '1000-1499' });
    expect(wide.width).toBeGreaterThan(narrow.width * 2);
  });

  it('falls back to the whole scale when there is nothing to draw', () => {
    expect(axisFor([]).ticks).toEqual([0, 25, 50, 75, 100]);
  });
});

describe('the pairs it refuses to draw', () => {
  it('accepts one prefix of the other', () => {
    expect(refusalFor(SLICE, WHOLE)).toBeNull();
  });

  it('refuses ranges that overlap without one starting where the other does', () => {
    const shifted: FossilEvaluation = { ...SLICE, seedMin: 1025, seedMax: 1074 };
    const refusal = refusalFor(shifted, WHOLE);
    expect(refusal?.code).toBe('not-a-prefix');
    expect(refusal?.message).toContain('not the opening of the longer one');
  });

  it('refuses seeds that skip', () => {
    const gappy: FossilEvaluation = { ...SLICE, seedsContiguous: false };
    expect(refusalFor(gappy, WHOLE)?.code).toBe('seeds-not-contiguous');
  });

  it('refuses a pair where one names no seeds at all', () => {
    const unnamed: FossilEvaluation = { ...SLICE, seedMin: null, seedMax: null };
    expect(refusalFor(unnamed, WHOLE)?.code).toBe('no-seeds');
  });
});

describe('the verdict', () => {
  it('never calls a winner when the paired test cannot separate them', () => {
    const verdict = verdictFrom(report());
    expect(verdict.decided).toBe(false);
    /** The specification's own word, not a surface's invention. */
    expect(verdict.headline).toContain('inside the noise');
    expect(verdict.headline).toContain('7 discordant of 50');
    expect(verdict.detail).toContain('dataset revision');
  });

  it('says underpowered when the effect somebody named is beyond this many pairs', () => {
    const verdict = verdictFrom(report(), { effectPoints: 5 });
    expect(verdict.decided).toBe(false);
    expect(verdict.headline).toContain('underpowered');
    expect(verdict.headline).toContain('need 312 pairs, have 50');
  });

  it('carries the audit refusal instead of a verdict', () => {
    const verdict = verdictFrom(
      report({ refusals: [{ code: 'task-set-changed', message: 'the two arms were scored on different tasks' }] }),
    );
    expect(verdict.headline).toContain('sample broken');
    expect(verdict.detail).toBe('the two arms were scored on different tasks');
    expect(verdict.decided).toBe(false);
  });

  it('says so when no pair disagreed rather than reporting a null p', () => {
    const verdict = verdictFrom(
      report({
        mcnemar: null,
        counts: { candidateSeeds: 50, baselineSeeds: 500, shared: 50, bothPass: 30, bothFail: 20, candidateOnly: 0, baselineOnly: 0 },
      }),
    );
    expect(verdict.headline).toContain('no paired test');
    expect(verdict.decided).toBe(false);
  });

  it('names the winner only when the audit decided one', () => {
    const verdict = verdictFrom(report({ outcome: 'candidate-better', mcnemar: { p: 0.01, method: 'mcnemar' } }));
    expect(verdict.decided).toBe(true);
    expect(verdict.headline).toContain('better');
  });
});

describe('what it takes to resolve five points', () => {
  it('matches the specification at two significant figures', () => {
    const { unpaired, paired } = sampleSizeForDifference(5);
    expect(roughly(unpaired)).toBe(1400);
    expect(roughly(paired)).toBe(310);
    expect(sampleSizeSentence(5)).toBe(
      'at 5 points you need about 1,400 rollouts per arm, or 310 if you keep them paired',
    );
  });

  it('asks for fewer rollouts as the difference it must resolve widens', () => {
    expect(sampleSizeForDifference(10).unpaired).toBeLessThan(sampleSizeForDifference(5).unpaired);
  });
});

describe('the transport', () => {
  it('keeps one playhead inside the axis', () => {
    expect(stepPlayhead(0.5, 0.02)).toBe(0.52);
    expect(stepPlayhead(0.99, 0.02)).toBe(1);
    expect(stepPlayhead(0.01, -0.02)).toBe(0);
  });
});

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
});

describe('the comparison on screen', () => {
  it('says what it needs rather than drawing two bars over nothing', async () => {
    const { CompareStation } = await import('../src/renderer/src/stations/compare/CompareStation.tsx');
    act(() => root.render(<CompareStation />));
    expect(container.querySelector('[data-compare="empty"]')).not.toBeNull();
    expect(container.textContent).toContain('Nothing read yet');
    expect(container.querySelector('.compare-bar')).toBeNull();
  });

  it('steps its playhead from the keymap and never takes the key itself', () => {
    const spy = vi.spyOn(window, 'addEventListener');
    act(() => {
      useKeplerStore.setState({
        fossils: {
          status: 'ready',
          root: '/lab',
          index: {
            root: '/lab',
            indexFile: '/lab/index.json',
            files: [],
            notes: [],
            attempts: [],
            evaluations: [WHOLE, SLICE],
            totals: { attempts: 0, evaluations: 2, rollouts: 550 },
            ms: 1,
          } as FossilIndexView,
        },
      });
    });
    act(() => root.render(<CompareStation />));

    const handle = (): number =>
      Number.parseFloat(
        (container.querySelector('.compare-playhead') as HTMLElement | null)?.style.left ?? 'NaN',
      );
    expect(handle()).toBeCloseTo(50, 5);

    // The count is the proof, not a keystroke: a listener on the key itself would also hear
    // it at Fit tempo, where the same press belongs to the iteration, and one press would
    // then move the playhead and the selection at once.
    expect(spy.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(0);

    act(() => {
      window.dispatchEvent(new CustomEvent(PLAYHEAD_EVENT, { detail: { direction: 1 } }));
    });
    expect(handle()).toBeCloseTo(52, 5);
    act(() => {
      window.dispatchEvent(new CustomEvent(PLAYHEAD_EVENT, { detail: { direction: -1 } }));
    });
    expect(handle()).toBeCloseTo(50, 5);
    spy.mockRestore();
  });
});
