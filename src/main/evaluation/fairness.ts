/**
 * The fairness gate: is this comparison claim-eligible before anyone reads its number?
 *
 * A paired result can be arithmetically correct and still not be a comparison: different suites,
 * different seeds, a moved predicate, an unpinned environment, both arms the same checkpoint. The
 * gate names every reason it finds rather than stopping at the first, because a person fixing one
 * problem should see the others in the same pass. The statistics are the evaluation's own; this
 * file decides whether they may be quoted.
 */
import type { PairedResult } from '../../shared/paired.ts';
import type { ClaimComparison, EmbodimentPin } from '../../shared/claim.ts';

export type FairnessRefusalCode =
  | 'SUITE_DIFFERENT'
  | 'SEEDS_DIFFERENT'
  | 'ENGINE_DIFFERENT'
  | 'RIG_DIFFERENT'
  | 'PREDICATE_CHANGED'
  | 'UNSEALED'
  | 'INSUFFICIENT_TRIALS'
  | 'SAME_POLICY';

export interface ComparisonSide {
  readonly suiteId: string;
  readonly suiteVersion: string;
  readonly referenceSetRoot: string | null;
  readonly engine: string;
  readonly engineVersion: string;
  readonly rig: string | null;
  readonly predicate: string;
  readonly seeds: readonly number[];
  readonly policy: string;
  readonly paired: PairedResult;
}

export interface FairnessRefusal {
  readonly code: FairnessRefusalCode;
  readonly sentence: string;
}

export interface FairnessReport {
  readonly eligible: boolean;
  readonly refusals: readonly FairnessRefusal[];
  readonly pairs: number;
  readonly minimumPairs: number;
  readonly sentence: string;
}

export interface FairnessInput {
  readonly baseline: ComparisonSide;
  readonly candidate: ComparisonSide;
  readonly minimumPairs?: number;
}

function sameSeeds(left: readonly number[], right: readonly number[]): boolean {
  if (left.length !== right.length) return false;
  const a = [...left].sort((x, y) => x - y);
  const b = [...right].sort((x, y) => x - y);
  return a.every((value, index) => value === b[index]);
}

export function assessFairness(input: FairnessInput): FairnessReport {
  const { baseline, candidate } = input;
  const minimumPairs = input.minimumPairs ?? 30;
  const refusals: FairnessRefusal[] = [];
  const add = (code: FairnessRefusalCode, sentence: string): void => {
    refusals.push({ code, sentence });
  };

  if (baseline.referenceSetRoot === null || candidate.referenceSetRoot === null || baseline.suiteVersion === '' || candidate.suiteVersion === '') {
    add('UNSEALED', 'this comparison is not over a sealed suite: the reference set root or the suite version is missing');
  }
  if (baseline.suiteId !== candidate.suiteId || baseline.suiteVersion !== candidate.suiteVersion) {
    add('SUITE_DIFFERENT', `the arms used suite ${baseline.suiteId}@${baseline.suiteVersion} and ${candidate.suiteId}@${candidate.suiteVersion}`);
  }
  if (!sameSeeds(baseline.seeds, candidate.seeds)) {
    add('SEEDS_DIFFERENT', `the arms used different seed lists (${baseline.seeds.length} and ${candidate.seeds.length})`);
  }
  if (baseline.engine !== candidate.engine || baseline.engineVersion !== candidate.engineVersion) {
    add('ENGINE_DIFFERENT', `the arms ran on ${baseline.engine} ${baseline.engineVersion} and ${candidate.engine} ${candidate.engineVersion}`);
  }
  if (baseline.rig !== candidate.rig) {
    add('RIG_DIFFERENT', `the arms ran on ${baseline.rig ?? 'no recorded rig'} and ${candidate.rig ?? 'no recorded rig'}`);
  }
  if (baseline.predicate !== candidate.predicate) {
    add('PREDICATE_CHANGED', 'the success predicate changed between the arms, so the number is not the same question');
  }
  if (baseline.policy === candidate.policy) {
    add('SAME_POLICY', `both arms are ${baseline.policy}, so there is nothing to compare`);
  }
  const pairs = Math.min(baseline.paired.pairs.length, candidate.paired.pairs.length);
  if (baseline.paired.pairs.length !== candidate.paired.pairs.length) {
    add('SEEDS_DIFFERENT', `the arms paired ${baseline.paired.pairs.length} and ${candidate.paired.pairs.length} scenes`);
  }
  if (pairs < minimumPairs) {
    add('INSUFFICIENT_TRIALS', `${pairs} paired scenes is below the ${minimumPairs}-scene policy`);
  }
  const seedSet = new Set(baseline.seeds);
  const outside = baseline.paired.pairs.filter((pair) => !seedSet.has(pair.scene));
  if (outside.length > 0) {
    add('SEEDS_DIFFERENT', `${outside.length} paired scene(s) are not in the declared seed list`);
  }

  const eligible = refusals.length === 0;
  const sentence = eligible
    ? `claim-eligible · ${pairs} paired scenes · ${baseline.policy} against ${candidate.policy}`
    : `not claim-eligible · ${refusals.map((refusal) => refusal.code).join(', ')}`;
  return { eligible, refusals, pairs, minimumPairs, sentence };
}

/**
 * The comparison as the claim carries it: both arms' identity, every paired episode, and the proof
 * the gate beside it produced.
 *
 * One function rather than a literal at each call site, because the shape has two ways to lie that a
 * caller would not notice: an episode list taken from one arm's result while the rate came from the
 * other, and an eligibility block written by hand as `{ eligible: true }`. Here both come from the
 * same two sides and the same report, so a claim that says it was eligible carries the codes the gate
 * actually returned.
 */
export function comparisonOf(input: {
  readonly baseline: ComparisonSide;
  readonly candidate: ComparisonSide;
  readonly report: FairnessReport;
  readonly embodiment?: EmbodimentPin | null;
}): ClaimComparison {
  const { baseline, candidate, report } = input;
  return {
    suiteId: candidate.suiteId,
    suiteVersion: candidate.suiteVersion,
    referenceSetRoot: candidate.referenceSetRoot,
    engine: candidate.engine,
    engineVersion: candidate.engineVersion,
    rig: candidate.rig,
    predicate: candidate.predicate,
    seeds: candidate.seeds,
    baseline: baseline.policy,
    candidate: candidate.policy,
    episodes: baseline.paired.pairs.map((pair) => ({ scene: pair.scene, baseline: pair.baseline, candidate: pair.trained })),
    difference: candidate.paired.difference,
    low: candidate.paired.low,
    high: candidate.paired.high,
    p: candidate.paired.p,
    eligibility: {
      gate: 'fairness',
      eligible: report.eligible,
      refusals: report.refusals.map((refusal) => refusal.code),
      pairs: report.pairs,
      minimumPairs: report.minimumPairs,
    },
    embodiment: input.embodiment ?? null,
  };
}
