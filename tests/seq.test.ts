// @vitest-environment node
/**
 * The sequential stop, tested where it can be wrong: the arithmetic, not the picture.
 *
 * Four claims are load bearing and each of them is a test here rather than a sentence in the spec:
 *
 * - The boundary is valid at every stopping point. Two thousand trials under the null — a true
 *   paired rate of one half, so every decision is a false positive — are stopped at the first pair
 *   count that decides, and the family wise rate has to come out under six percent. The same
 *   streams are read with a fixed horizon interval, which is the rule the sequence replaces, so the
 *   inflation that motivates the whole feature is measured in the same run.
 * - The boundary tightens as pairs accumulate, and a crossing is latched: a sweep that stopped at
 *   sixty pairs is not re-decided by pairs the person never waited for.
 * - The fixed horizon rule claims a difference before the sequence does.
 * - Every number here names its method, which is the house rule this product applies to all of them.
 */
import { describe, expect, it } from 'vitest';
import { sequence, sequenceSimulation } from '../src/main/stats/index.ts';
import {
  SEQUENCE_METHOD,
  sequenceAbsence,
  sequenceLine,
  sequenceReading,
  sequenceTies,
  type SequenceState,
} from '../src/shared/seq.ts';

const CONFIDENCE = 0.95;
const SEED = 20261125;

describe('the validation under the null', () => {
  it('decides on two thousand simulated runs of pure noise less than six percent of the time', async () => {
    const result = await sequenceSimulation({ runs: 2000, maxPairs: 400, seed: SEED, confidence: CONFIDENCE });
    console.log(
      `sequence ${result.method} · ${result.runs} runs to ${result.maxPairs} pairs · seed ${result.seed} · decided ${result.sequence.decisions} (${(result.sequence.rate * 100).toFixed(2)}%) median ${result.sequence.medianPairs} pairs`,
    );
    console.log(
      `fixed horizon · decided ${result.naive.decisions} (${(result.naive.rate * 100).toFixed(2)}%) median ${result.naive.medianPairs} pairs`,
    );
    expect(result.sequence.rate).toBeLessThan(0.06);
    expect(result.sequence.decisions).toBeLessThan(120);
  });

  it('puts the same seed through the same streams, so the validation is reproducible', async () => {
    const first = await sequenceSimulation({ runs: 200, maxPairs: 200, seed: 11 });
    const second = await sequenceSimulation({ runs: 200, maxPairs: 200, seed: 11 });
    expect(second.sequence.decisions).toBe(first.sequence.decisions);
    expect(second.naive.decisions).toBe(first.naive.decisions);
  });

  it('shows the fixed horizon rule deciding on noise more often, which is what the sequence exists for', async () => {
    const result = await sequenceSimulation({ runs: 2000, maxPairs: 400, seed: SEED, confidence: CONFIDENCE });
    expect(result.naive.rate).toBeGreaterThan(result.sequence.rate * 2);
    expect(result.naive.medianPairs).toBeLessThan(result.sequence.medianPairs);
  });
});

describe('the boundary at a pair count', () => {
  const at = (wins: number, losses: number, budget = 400): Promise<SequenceState> =>
    sequence({ wins, losses, ties: 0, budget, confidence: CONFIDENCE });

  it('is the whole of zero to one before a single pair, and says so instead of drawing a zero', async () => {
    const state = await at(0, 0);
    expect(state.low).toBe(0);
    expect(state.high).toBe(1);
    expect(state.decided).toBe(false);
    expect(state.resolvesAt).toBeNull();
    expect(state.method).toBe(SEQUENCE_METHOD);
  });

  it('never widens as pairs accumulate at one rate', async () => {
    const counts: [number, number][] = [
      [6, 4],
      [12, 8],
      [18, 12],
      [30, 20],
      [45, 30],
      [60, 40],
    ];
    let previous = Number.POSITIVE_INFINITY;
    let previousLow = 0;
    let previousHigh = 1;
    for (const [wins, losses] of counts) {
      const state = await at(wins, losses);
      const width = state.high - state.low;
      expect(width).toBeLessThanOrEqual(previous + 1e-6);
      expect(state.low).toBeGreaterThanOrEqual(previousLow - 1e-6);
      expect(state.high).toBeLessThanOrEqual(previousHigh + 1e-6);
      previous = width;
      previousLow = state.low;
      previousHigh = state.high;
    }
  });

  it('keeps a crossed boundary crossed, because a stopped sweep is not re-decided', async () => {
    const crossed = await at(24, 6);
    expect(crossed.decided).toBe(true);
    expect(crossed.side).toBe('ahead');
    expect(crossed.crossedAt).toBe(30);

    const later = await sequence({ wins: 26, losses: 24, ties: 0, budget: 400, confidence: CONFIDENCE, crossedAt: crossed.crossedAt });
    expect(later.decided).toBe(true);
    expect(later.crossedAt).toBe(30);
    expect(later.side).toBeNull();
  });

  it('names the pairs a resolution would take, and that pair count does resolve', async () => {
    const state = await at(18, 7);
    expect(state.decided).toBe(false);
    const resolvesAt = state.resolvesAt;
    expect(resolvesAt).not.toBeNull();
    const extra = resolvesAt! - state.pairs;
    expect(extra).toBeGreaterThan(0);
    const projected = await at(18 + Math.round(extra * (18 / 25)), 7 + Math.round(extra * (7 / 25)));
    expect(projected.decided).toBe(true);
  });

  it('says which way a decided boundary points rather than only that it decided', async () => {
    const behind = await at(6, 24);
    expect(behind.decided).toBe(true);
    expect(behind.side).toBe('behind');
    expect(behind.low).toBeLessThan(0.5);
  });
});

describe('the sentences a person reads', () => {
  const continuing: SequenceState = {
    method: SEQUENCE_METHOD,
    confidence: 0.95,
    budget: 155,
    pairs: 53,
    wins: 32,
    losses: 21,
    ties: 4,
    rate: 32 / 53,
    low: 0.42,
    high: 0.74,
    decided: false,
    side: null,
    crossedAt: null,
    resolvesAt: 62,
  };

  it('reads the verdict the boundary code computed, with the pairs still to go', () => {
    expect(sequenceLine(continuing)).toBe('continue, undecided · 9 more pairs and this resolves');
  });

  it('carries the pair count a stopped sweep stopped at, so the rule is part of the card', () => {
    const stopped: SequenceState = { ...continuing, pairs: 62, decided: true, side: 'ahead', crossedAt: 62, resolvesAt: null };
    expect(sequenceLine(stopped)).toBe('stop, decided · stopped at 62 of 155 · boundary crossed above one half');
  });

  it('names the method and the pair count beside the rate', () => {
    expect(sequenceReading(continuing)).toBe('60.4% [42.0, 74.0] over 53 pairs · hedged-capital-betting-sequence');
  });

  it('says a resolution at this rate would take more pairs than the sweep has left', () => {
    const none: SequenceState = { ...continuing, resolvesAt: null, budget: 60 };
    expect(sequenceLine(none)).toBe('continue, undecided · a rate of 60.4% does not resolve within the 7 pairs left at this rate');
  });

  it('names ties as dropped rather than folding them into the rate', () => {
    expect(sequenceTies(continuing)).toBe(
      '4 ties were dropped: both arms finished those episodes at the same score',
    );
    expect(sequenceTies({ ...continuing, ties: 0 })).toBeNull();
  });

  it('gives an absence a sentence and never a zero', () => {
    expect(sequenceAbsence(null)).toContain('no boundary yet: a pair is one episode');
    expect(sequenceAbsence('the boundary could not be read: no sidecar')).toBe('the boundary could not be read: no sidecar');
  });
});
