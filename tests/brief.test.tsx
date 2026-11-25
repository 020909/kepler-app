import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ago,
  briefRows,
  counterLine,
  countersOf,
  design,
  estimateOf,
  evaluationLine,
  findPrefixPair,
  intervalOf,
  noPairSentence,
  overlapPoints,
  overlaps,
  prefixSentence,
  seedRange,
} from '../src/renderer/src/stations/brief/brief.ts';
import { wilson } from '../src/shared/stats.ts';
import type { FossilEvaluation, FossilIndexView } from '../src/shared/fossil.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The published `diffusion_pusht` evaluation: 500 rollouts over seeds 1000 to 1499. */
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

/** Its first fifty rollouts, which the same file carries in order. */
const SLICE: FossilEvaluation = {
  ...WHOLE,
  id: 3,
  attemptId: 3,
  file: 'outputs/eval/2025-01-22/10-04-22_pusht/eval_info.json',
  rollouts: 50,
  successes: 37,
  rate: 74,
  seedMax: 1049,
  evalSeconds: 74.2,
};

function indexOf(evaluations: readonly FossilEvaluation[]): FossilIndexView {
  return {
    root: '/lab',
    indexFile: '/lab/kepler-fossils.db',
    attempts: evaluations.map((evaluation) => ({
      id: evaluation.attemptId,
      kind: 'eval',
      job: 'pusht',
      path: evaluation.file,
      stamp: `2025-01-2${evaluation.id}`,
      startedAtMs: 1_736_000_000_000,
      clockSource: 'directory-name',
      order: evaluation.id,
      config: null,
      file: evaluation.file,
    })),
    evaluations,
    files: [
      {
        path: 'outputs/eval/2025-01-21/09-12-03_pusht/eval_info.json',
        kind: 'eval',
        size: 75_775,
        mtimeMs: 1_736_000_000_000,
        hash: 'a'.repeat(64),
        status: 'read',
        note: null,
      },
    ],
    notes: [],
    totals: {
      attempts: evaluations.length,
      evaluations: evaluations.length,
      rollouts: evaluations.reduce((sum, evaluation) => sum + evaluation.rollouts, 0),
    },
  };
}

describe('the interval a number carries', () => {
  it('matches the sidecar and the published fixture at both sample sizes', () => {
    const small = wilson(9, 10);
    expect(small?.low).toBeCloseTo(0.596, 2);
    expect(small?.high).toBeCloseTo(0.982, 2);
    expect(small?.method).toBe('wilson-score');

    const five = wilson(327, 500);
    expect(five?.low).toBeCloseTo(0.611, 2);
    expect(five?.high).toBeCloseTo(0.694, 2);

    const fifty = wilson(37, 50);
    expect(fifty?.low).toBeCloseTo(0.604, 2);
    expect(fifty?.high).toBeCloseTo(0.841, 2);
  });

  it('does not collapse at zero or at every success, and refuses no trials', () => {
    const none = wilson(0, 50);
    expect(none?.low).toBe(0);
    expect(none!.high).toBeGreaterThan(0);
    const all = wilson(50, 50);
    expect(all?.high).toBe(1);
    expect(all!.low).toBeLessThan(1);
    expect(wilson(0, 0)).toBeNull();
  });

  it('prints the percentage under its interval and the design beside it', () => {
    const line = evaluationLine(WHOLE);
    expect(line).toEqual({
      rate: '65.4%',
      interval: '[61.1, 69.4]',
      design: 'n=500 \u00b7 seeds 1000-1499',
      sentence: '65.4% [61.1, 69.4] \u00b7 wilson-score \u00b7 n=500 \u00b7 seeds 1000-1499',
    });
    expect(estimateOf(WHOLE)).toBe('65.4% [61.1, 69.4] \u00b7 wilson-score');
  });

  it('says a seed range is missing rather than printing a zero', () => {
    const unnamed: FossilEvaluation = { ...WHOLE, seedMin: null, seedMax: null };
    expect(seedRange(unnamed)).toBeNull();
    expect(design(unnamed)).toBe('n=500 \u00b7 no seeds named');
  });

  it('measures how much two intervals share, in percentage points', () => {
    const narrow = wilson(327, 500)!;
    const wide = wilson(37, 50)!;
    expect(overlaps(narrow, wide)).toBe(true);
    expect(overlapPoints(narrow, wide)).toBe(8.3);
    expect(overlaps({ ...narrow, high: 0.2 }, { ...wide, low: 0.21 })).toBe(false);
  });

  it('never renders a rate without the method that produced it', () => {
    const rows = briefRows(indexOf([WHOLE, SLICE]), findPrefixPair([WHOLE, SLICE]));
    const rates = rows.filter((row) => row.line.includes('%'));
    expect(rates.length).toBeGreaterThan(0);
    for (const row of rates) {
      expect(row.line, row.line).toContain('wilson-score');
    }
    expect(evaluationLine(SLICE).sentence).toContain('wilson-score');
  });
});

describe('the line that relates two evaluations', () => {
  it('finds the prefix and names both ranges, the count, and what the files do not say', () => {
    const pair = findPrefixPair([WHOLE, SLICE]);
    expect(pair?.whole.id).toBe(WHOLE.id);
    expect(pair?.slice.id).toBe(SLICE.id);
    const sentence = prefixSentence(pair!);
    expect(sentence).toContain('these are the same 500 seeds, 1000-1499 and 1000-1049');
    expect(sentence).toContain('the second is the first 50 of them');
    expect(sentence).toContain('nothing in either file names the checkpoint');
  });

  it('refuses to call overlapping ranges a prefix', () => {
    const overlapping: FossilEvaluation = { ...SLICE, seedMin: 1050, seedMax: 1099 };
    expect(findPrefixPair([WHOLE, overlapping])).toBeNull();
    expect(noPairSentence([WHOLE, overlapping])).toContain('no two evaluations share a starting seed');
  });

  it('will not build a prefix from seeds it cannot trust to be contiguous', () => {
    const gappy: FossilEvaluation = { ...SLICE, seedsContiguous: false };
    expect(findPrefixPair([WHOLE, gappy])).toBeNull();
  });

  it('says why there is no comparison instead of inventing one', () => {
    expect(noPairSentence([])).toBe('nothing has been evaluated in this folder');
    expect(noPairSentence([WHOLE])).toBe('one evaluation so far, so there is nothing to compare it with');
    const unnamed: FossilEvaluation = { ...WHOLE, seedMin: null, seedMax: null };
    expect(noPairSentence([WHOLE, unnamed])).toContain('name no seed range');
  });
});

describe('the brief rows', () => {
  it('puts the pair that cannot be told apart first, because it costs the most', () => {
    const rows = briefRows(indexOf([WHOLE, SLICE]), findPrefixPair([WHOLE, SLICE]));
    const changed = rows.filter((row) => row.kind === 'changed');
    expect(changed).toHaveLength(1);
    expect(changed[0]?.cost).toBe(100);
    expect(changed[0]?.line).toContain('74.0% against 65.4%');
    expect(changed[0]?.line).toContain('wilson-score');
    expect(changed[0]?.line).toContain('8.3 points shared');
    expect(changed[0]?.design).toContain('the second is the first 50 of them');
  });

  it('answers all three questions even when the folder holds one evaluation', () => {
    const rows = briefRows(indexOf([WHOLE]), null);
    expect(new Set(rows.map((row) => row.kind))).toEqual(new Set(['finished', 'changed']));
    const changed = rows.find((row) => row.kind === 'changed');
    expect(changed?.line).toBe('one evaluation so far, so there is nothing to compare it with');
    expect(changed?.opens).toBeNull();
  });

  it('raises an evaluation with no seed range to a row that needs a person', () => {
    const unnamed: FossilEvaluation = { ...WHOLE, id: 9, attemptId: 9, seedMin: null, seedMax: null };
    const rows = briefRows(indexOf([WHOLE, unnamed]), null);
    const verdict = rows.filter((row) => row.kind === 'verdict');
    expect(verdict).toHaveLength(1);
    expect(verdict[0]?.line).toContain('names no seed range');
    expect(verdict[0]?.cost).toBe(80);
  });
});

describe('the counters', () => {
  it('reads the counts the index carries and the age of the newest file', () => {
    const counters = countersOf(indexOf([WHOLE, SLICE]), 1_736_000_000_000 + 4 * 60_000);
    expect(counters.attempts).toBe(2);
    expect(counters.evaluations).toBe(2);
    expect(counters.rollouts).toBe(550);
    expect(counters.claims).toBe(0);
    expect(counters.lastIngest).toBe('4m ago');
    expect(counterLine(counters, 1204)).toBe(
      '1,204 episodes \u00b7 2 attempts \u00b7 2 evals \u00b7 0 claims \u00b7 last ingest 4m ago',
    );
  });

  it('says nothing about an ingest time it does not have', () => {
    expect(ago(null, Date.now())).toBeNull();
    const counters = { ...countersOf(indexOf([]), Date.now()), lastIngest: null };
    expect(counterLine(counters, null)).toBe('0 attempts \u00b7 0 evals \u00b7 0 claims');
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

describe('the brief on screen', () => {
  it('is honest with nothing to read rather than showing an empty brief', async () => {
    const { BriefStation } = await import(
      '../src/renderer/src/stations/brief/BriefStation.tsx'
    );
    act(() => root.render(<BriefStation />));
    expect(container.querySelector('[data-brief="idle"]')).not.toBeNull();
    expect(container.textContent).toContain('Nothing read yet');
  });
});
