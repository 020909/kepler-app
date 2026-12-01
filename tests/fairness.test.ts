// @vitest-environment node
/**
 * The fairness gate against one honest comparison and six rigged ones.
 *
 * Each rigged case changes exactly one identity fact, so a refusal can only come from that fact.
 * The honest pair is over 30 declared seeds, all paired; the gate must accept it and reject every
 * impostor by its own code.
 */
import { describe, expect, it } from 'vitest';
import { assessFairness, type ComparisonSide } from '../src/main/evaluation/fairness.ts';
import type { PairedResult } from '../src/shared/paired.ts';

const seeds = Array.from({ length: 30 }, (_, index) => index);

function paired(): PairedResult {
  const pairs = seeds.map((scene) => ({ scene, baseline: true, trained: scene % 2 === 0 }));
  const both = pairs.filter((pair) => pair.baseline && pair.trained).length;
  const baselineOnly = pairs.filter((pair) => pair.baseline && !pair.trained).length;
  const trainedOnly = pairs.filter((pair) => !pair.baseline && pair.trained).length;
  const neither = pairs.filter((pair) => !pair.baseline && !pair.trained).length;
  return {
    scenes: pairs.length, pairs, excluded: 0, both, trainedOnly, baselineOnly, neither,
    baseline: { successes: both + baselineOnly, rate: (both + baselineOnly) / pairs.length },
    trained: { successes: both + trainedOnly, rate: (both + trainedOnly) / pairs.length },
    difference: 0, low: -0.1, high: 0.1, confidence: 0.95, method: 'newcombe', p: 1, pMethod: 'mcnemar', sentence: 'test',
  };
}

function side(overrides: Partial<ComparisonSide> = {}): ComparisonSide {
  return {
    suiteId: 'suite-a', suiteVersion: 'v1', referenceSetRoot: '/sets/a', engine: 'mujoco', engineVersion: '3.4.0',
    rig: 'bench-1', predicate: 'predicate-hash', seeds, policy: 'policy-a', paired: paired(), ...overrides,
  };
}

describe('the fairness gate', () => {
  it('accepts an honest comparison and reports its pairs', () => {
    const report = assessFairness({ baseline: side(), candidate: side({ policy: 'policy-b' }) });
    expect(report.eligible).toBe(true);
    expect(report.pairs).toBe(30);
    expect(report.sentence).toContain('claim-eligible');
  });

  it('names each rigged comparison by its own code', () => {
    const cases: readonly [string, ComparisonSide][] = [
      ['UNSEALED', side({ referenceSetRoot: null })],
      ['SUITE_DIFFERENT', side({ suiteId: 'suite-b' })],
      ['SEEDS_DIFFERENT', side({ seeds: seeds.slice(0, 20) })],
      ['ENGINE_DIFFERENT', side({ engine: 'genesis' })],
      ['RIG_DIFFERENT', side({ rig: 'bench-2' })],
      ['PREDICATE_CHANGED', side({ predicate: 'other-predicate' })],
      ['SAME_POLICY', side({ policy: 'policy-a' })],
      ['INSUFFICIENT_TRIALS', side({ paired: { ...paired(), pairs: paired().pairs.slice(0, 8), scenes: 8 } })],
    ];
    for (const [code, candidate] of cases) {
      const report = assessFairness({ baseline: side(), candidate });
      expect(report.eligible, code).toBe(false);
      expect(report.refusals.map((refusal) => refusal.code), code).toContain(code);
    }
  });
});
