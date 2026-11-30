// @vitest-environment node
/**
 * The verdict's five words, and the two rules that decide which one wins.
 *
 * The specification fixes the vocabulary: `better`, `worse`, `inside the noise`, `underpowered`,
 * `sample broken`. What is worth testing is not that five strings exist but the order they are decided
 * in, because that order is the honesty:
 *
 * - a broken sample is a **verdict**, not an exception, and it names what broke;
 * - a difference the test actually separated stays decided, so `underpowered` is never used to deny
 *   evidence a run really has;
 * - `underpowered` is only reachable when somebody named an effect, because "too few pairs" is
 *   meaningless without one, and inventing it would be this module deciding what a person wanted.
 */
import { describe, expect, it } from 'vitest';
import { specVerdict, VERDICT_WORDS } from '../src/shared/verdict-words.ts';
import { pairedSampleSize } from '../src/shared/stats.ts';
import type { PairingReport } from '../src/shared/pairing.ts';
import type { FamilyCorrection } from '../src/shared/family.ts';
import type { ClusterAnswer } from '../src/shared/cluster.ts';

function report(overrides: Partial<PairingReport> = {}): PairingReport {
  return {
    candidateId: 1,
    baselineId: 2,
    sharedSeeds: [1, 2, 3, 4],
    counts: { candidateSeeds: 4, baselineSeeds: 4, shared: 4, bothPass: 1, bothFail: 2, candidateOnly: 0, baselineOnly: 1 },
    rates: { candidate: 0.25, baseline: 0.5, difference: -25, low: -44.8, high: -0.6, confidence: 0.95, method: 'newcombe' },
    mcnemar: { p: 0.0455, method: 'mcnemar-exact' },
    outcome: 'baseline-better',
    refusals: [],
    caveats: [],
    ...overrides,
  };
}

describe('the five words', () => {
  it('are exactly the specification’s', () => {
    expect([...VERDICT_WORDS]).toEqual(['better', 'worse', 'inside the noise', 'underpowered', 'sample broken']);
  });
});

describe('which word wins', () => {
  it('calls a decided difference, with the numbers behind it in one line', () => {
    const worse = specVerdict(report());
    expect(worse.word).toBe('worse');
    expect(worse.decided).toBe(true);
    expect(worse.line).toContain('\u221225.0 pp [\u221244.8, \u22120.6]');
    expect(worse.line).toContain('1 discordant of 4');
    expect(worse.line).toContain('p 0.045');

    const better = specVerdict(report({ outcome: 'candidate-better' }));
    expect(better.word).toBe('better');
    expect(better.decided).toBe(true);
  });

  it('calls a refusal a sample broken verdict rather than an error', () => {
    const broken = specVerdict(
      report({
        refusals: [{ code: 'task-set-changed', message: 'the task set moved between the two runs, so the pairs are not pairs' }],
        outcome: null,
        mcnemar: null,
      }),
    );
    expect(broken.word).toBe('sample broken');
    expect(broken.decided).toBe(false);
    expect(broken.detail).toContain('the task set moved');
  });

  it('calls a run with no shared seeds sample broken rather than noise', () => {
    const none = specVerdict(
      report({
        counts: { candidateSeeds: 4, baselineSeeds: 4, shared: 0, bothPass: 0, bothFail: 0, candidateOnly: 0, baselineOnly: 0 },
        outcome: null,
        mcnemar: null,
      }),
    );
    expect(none.word).toBe('sample broken');
    expect(none.detail).toContain('share no scored seeds');
  });

  it('separates inside the noise from underpowered by whether an effect was named', () => {
    const unresolved = report({
      outcome: 'indistinguishable',
      mcnemar: { p: 0.62, method: 'mcnemar-exact' },
      rates: { candidate: 0.5, baseline: 0.44, difference: 6, low: -8.1, high: 19.8, confidence: 0.95, method: 'newcombe' },
      counts: { candidateSeeds: 40, baselineSeeds: 40, shared: 40, bothPass: 10, bothFail: 12, candidateOnly: 9, baselineOnly: 9 },
    });

    /** Nothing named: there is nothing to be underpowered for, so the interval says what it hides. */
    const noise = specVerdict(unresolved);
    expect(noise.word).toBe('inside the noise');
    expect(noise.detail).toContain('interval still admits');

    /** A five point effect at forty pairs is out of reach, and the line says by how much. */
    const weak = specVerdict(unresolved, { effectPoints: 5 });
    expect(weak.word).toBe('underpowered');
    expect(weak.line).toContain(`need ${String(pairedSampleSize(5))} pairs, have 40`);
    expect(weak.detail).toContain('could not have separated a 5.0 point effect');
  });

  it('keeps a decided difference decided even when the run is thin', () => {
    /** Four pairs with a clean split decides something real; calling it underpowered would deny it. */
    const thin = specVerdict(report(), { effectPoints: 5 });
    expect(thin.word).toBe('worse');
    expect(thin.decided).toBe(true);
  });
});

describe('the arithmetic the words rest on', () => {
  it('pins the paired count the specification quotes', () => {
    /** 5 points: the specification's "about 314", at the two significant figures it is quoted to. */
    expect(pairedSampleSize(5)).toBe(312);
    expect(Math.round(pairedSampleSize(5) / 10) * 10).toBe(310);
    expect(pairedSampleSize(10)).toBeLessThan(pairedSampleSize(5));
  });
});

const CORRECTED: FamilyCorrection = {
  family: 'LIBERO-4 suites \u00d7 4 policies',
  alpha: 0.05,
  count: 12,
  applicable: true,
  refusal: null,
  survivors: 3,
  label: 'object / candidate',
  raw: 0.003,
  adjusted: 0.036,
  rank: 1,
  rejected: true,
};

const CLUSTERED: ClusterAnswer = {
  method: 'cluster-robust-wilson',
  confidence: 0.95,
  unit: 'episode',
  nesting: 'scene',
  clusters: 8,
  episodes: 96,
  point: 0.5,
  low: 0.2,
  high: 0.8,
  effective: 7,
  designEffect: 13.7,
  icc: 1,
  refusal: null,
  needed: null,
};

describe('the p beside the verdict says what it was corrected within', () => {
  it('prints the adjusted value, the raw one, the family size and the family name', () => {
    const line = specVerdict(report({ correction: CORRECTED })).line;
    expect(line).toContain('p 0.036');
    expect(line).toContain('raw 0.003');
    expect(line).toContain('Holm\u2013Bonferroni over 12');
    expect(line).toContain('LIBERO-4 suites \u00d7 4 policies');
  });

  it('says no correction applies for a family of one rather than printing a p of 1', () => {
    const line = specVerdict(
      report({
        correction: {
          ...CORRECTED,
          count: 1,
          applicable: false,
          adjusted: null,
          survivors: null,
          refusal: 'a family of one comparison has nothing to correct',
        },
      }),
    ).line;
    expect(line).toContain('p 0.045');
    expect(line).toContain('no correction');
    expect(line).toContain('one comparison');
    expect(line).not.toMatch(/\bp 1\b/);
  });

  it('says no family was declared when nobody declared one', () => {
    expect(specVerdict(report()).line).toContain('no comparison family declared, so no correction applies');
  });

  it('prints the cluster-robust interval with the unit it used, under the verdict', () => {
    const detail = specVerdict(report({ clustered: CLUSTERED })).detail;
    expect(detail).toContain('96 episodes nested in 8 scenes');
    expect(detail).toContain('design effect 13.7');
  });
});
