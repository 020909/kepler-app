// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { selectionOf, scopeLine } from '../src/renderer/src/state/selection.ts';
import { pairFor } from '../src/renderer/src/stations/brief/brief.ts';
import type { FossilEvaluation, FossilIndexView } from '../src/shared/fossil.ts';

const ROOT = '/lab/kepler-lab';

function evaluation(id: number, startSeed: number, rollouts: number, attemptId: number): FossilEvaluation {
  return {
    id,
    attemptId,
    file: `outputs/eval/${id}.json`,
    rollouts,
    successes: Math.round(rollouts / 2),
    rate: 50,
    seedMin: startSeed,
    seedMax: startSeed + rollouts - 1,
    seedsContiguous: true,
    checkpointId: null,
    evalSeconds: 10,
    statedRate: null,
  };
}

/** Only the parts the selection rule reads. */
function indexWith(evaluations: readonly FossilEvaluation[]): FossilIndexView {
  return {
    root: ROOT,
    indexFile: `${ROOT}/.kepler/index.json`,
    attempts: evaluations.map((one) => ({
      id: one.attemptId,
      kind: 'train' as const,
      job: `job-${one.attemptId}`,
      path: `outputs/train/${one.attemptId}`,
      stamp: null,
      startedAtMs: null,
      clockSource: 'file-time' as const,
      order: one.attemptId,
      config: null,
      file: `outputs/train/${one.attemptId}/train_config.json`,
    })),
    evaluations,
    files: [],
    notes: [],
    totals: { attempts: evaluations.length, evaluations: evaluations.length, rollouts: 0 },
  };
}

describe('what the window is viewing', () => {
  const A = evaluation(1, 1000, 80, 7);
  const B = evaluation(2, 1000, 20, 8);
  const state = (iterationId: string | null) => ({
    fossils: { status: 'ready' as const, root: ROOT, index: indexWith([A, B]) },
    claims: [],
    runs: [],
    iterationId,
  });

  it('views the newest iteration before anybody clicks, so a folder of evaluations has a view', () => {
    const one = selectionOf(state(null) as never);
    expect(one.iterations).toHaveLength(2);
    expect(one.selected?.id).toBe(one.iterations[0]!.id);
  });

  it('views the stored iteration when the record still names one', () => {
    const all = selectionOf(state(null) as never).iterations;
    const older = all[1]!;
    expect(selectionOf(state(older.id) as never).selected?.id).toBe(older.id);
  });

  it('falls back to the newest rather than to nothing when the id is stale', () => {
    const one = selectionOf(state('#999/1') as never);
    expect(one.selected?.id).toBe(one.iterations[0]!.id);
  });

  it('says nothing is in view, rather than the last thing it had, when the folder holds no iteration', () => {
    const one = selectionOf({
      fossils: { status: 'ready', root: ROOT, index: indexWith([]) },
      claims: [],
      runs: [],
      iterationId: null,
    } as never);
    expect(one.selected).toBeNull();
    expect(scopeLine(one.selected)).toBe('no iteration is in view');
  });

  it('prints the same three facts the strip does', () => {
    const one = selectionOf(state(null) as never).selected!;
    expect(scopeLine(one)).toBe(`${one.id} \u00b7 ${one.rollouts} rollouts \u00b7 50%`);
  });
});

describe('the pair the comparison is about', () => {
  const whole = evaluation(10, 1000, 80, 1);
  const olderSlice = evaluation(11, 1000, 20, 1);
  const newerSlice = evaluation(12, 1000, 20, 2);
  const evaluations = [whole, olderSlice, newerSlice];

  it('takes the slice from the iteration in view when it forms a prefix pair', () => {
    const anchored = pairFor(evaluations, { evaluations: [12] });
    expect(anchored.scoped).toBe(true);
    expect(anchored.pair?.slice.id).toBe(12);
    expect(anchored.pair?.whole.id).toBe(10);
  });

  it('takes the other iteration’s own slice, so two selections compare different runs', () => {
    const anchored = pairFor(evaluations, { evaluations: [11] });
    expect(anchored.scoped).toBe(true);
    expect(anchored.pair?.slice.id).toBe(11);
  });

  it('falls back to the folder’s pair, unsaid, when the iteration has no second evaluation', () => {
    const anchored = pairFor(evaluations, { evaluations: [10] });
    expect(anchored.scoped).toBe(false);
    expect(anchored.pair?.slice.id).toBeGreaterThan(0);
  });

  it('finds the folder’s pair when nothing is selected at all', () => {
    const anchored = pairFor(evaluations, null);
    expect(anchored.pair?.whole.id).toBe(10);
    expect(anchored.scoped).toBe(false);
  });
});
