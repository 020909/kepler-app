/**
 * The Evaluate surface's model: one sealed comparison, read from the document the engine wrote.
 *
 * The rule this file exists to keep is that a surface never computes the number it shows. The delta,
 * the interval and the p value arrive already computed — by the sidecar for the statistics and by
 * the fairness gate for eligibility — and this module's job is to read them, refuse a document that
 * does not hold what it claims, and sort the paired scenes into the six categories a reader scans.
 * A refusal's sentence is carried by the document for the same reason: the gate that refused it
 * wrote the words, so a person reads one account of why, not two.
 */

/** One paired scene, as the arms actually scored it. */
export interface ComparisonPair {
  readonly scene: number;
  readonly baseline: boolean | null;
  readonly candidate: boolean | null;
}

/** The identity a comparison is claim-eligible over. Every field is load-bearing. */
export interface ComparisonSuite {
  readonly id: string;
  readonly version: string;
  readonly referenceSetRoot: string | null;
  readonly predicate: string;
  readonly worldHash: string;
  readonly seeds: readonly number[];
  readonly engine: string;
  readonly engineVersion: string;
  readonly rig: string | null;
}

/** The statistics, as the engine computed them. A surface prints these and nothing else. */
export interface ComparisonStatistics {
  readonly delta: number;
  readonly low: number;
  readonly high: number;
  readonly confidence: number;
  readonly method: string;
  readonly p: number | null;
  readonly pMethod: string;
}

/** Why the gate refused, in the gate's own words. */
export interface ComparisonRefusal {
  readonly code: string;
  readonly sentence: string;
}

/** A sealed comparison, v1. */
export interface SealedComparison {
  readonly schema: 'kepler.comparison.v1';
  /** `recorded` when a runner produced the outcomes; `declared` when a fixture stated them. */
  readonly provenance: 'recorded' | 'declared';
  readonly generatedAt: string;
  readonly suite: ComparisonSuite;
  readonly arms: { readonly baseline: string; readonly candidate: string };
  readonly pairs: readonly ComparisonPair[];
  readonly minimumPairs: number;
  readonly statistics: ComparisonStatistics;
  readonly eligibility: { readonly eligible: boolean; readonly refusals: readonly ComparisonRefusal[] };
  /** Seconds one pair took, when the runner recorded it; null is `not estimated`, never a guess. */
  readonly secondsPerPair: number | null;
  /**
   * The run's own account of a stop, when one happened. The pairs that finished stay on the matrix:
   * a crash is a fact about the run and not a reason to throw away the twelve cells it completed.
   */
  readonly crash?: { readonly sentence: string } | null;
}

/** The six categories a matrix row can be in, and the one it is in when the arms did not agree. */
export type PairCategory = 'both pass' | 'both fail' | 'fixed' | 'regressed' | 'unknown';

export interface MatrixRow {
  readonly scene: number;
  readonly baseline: boolean | null;
  readonly candidate: boolean | null;
  readonly category: PairCategory;
}

/** The verdict as the strip prints it, with the state that decides whether it may be quoted. */
export interface Verdict {
  readonly status: 'refused' | 'inconclusive' | 'reported';
  readonly deltaPp: number;
  readonly interval: readonly [number, number];
  readonly confidence: number;
  readonly p: number | null;
  readonly pairs: number;
  readonly minimumPairs: number;
  readonly sentence: string;
}

const ppm = (value: number): string => `${value >= 0 ? '+' : '\u2212'}${Math.abs(value * 100).toFixed(1)} pp`;

export function categoryOf(pair: ComparisonPair): PairCategory {
  if (pair.baseline === null || pair.candidate === null) return 'unknown';
  if (pair.baseline && pair.candidate) return 'both pass';
  if (!pair.baseline && !pair.candidate) return 'both fail';
  return pair.candidate ? 'fixed' : 'regressed';
}

export function matrixRows(comparison: SealedComparison): readonly MatrixRow[] {
  return comparison.pairs.map((pair) => ({
    scene: pair.scene,
    baseline: pair.baseline,
    candidate: pair.candidate,
    category: categoryOf(pair),
  }));
}

/** The rows a person asking "what got worse" is looking for: regressions, and nothing else. */
export function regressionsOnly(rows: readonly MatrixRow[]): readonly MatrixRow[] {
  return rows.filter((row) => row.category === 'regressed');
}

/**
 * The verdict, in the state that decides whether it can be printed as a result.
 *
 * A refused comparison is not a small result; an inconclusive one is not a reversal. Both read
 * differently from a reported delta, because a reader has to be able to tell a number that may be
 * quoted from one that may not.
 */
export function verdictOf(comparison: SealedComparison): Verdict {
  const pairs = comparison.pairs.filter((pair) => pair.baseline !== null && pair.candidate !== null).length;
  const { delta, low, high, confidence, p } = comparison.statistics;
  const base = { deltaPp: delta * 100, interval: [low, high] as const, confidence, p, pairs, minimumPairs: comparison.minimumPairs };
  if (!comparison.eligibility.eligible) {
    return { ...base, status: 'refused', sentence: comparison.eligibility.refusals[0]?.sentence ?? 'this comparison is not claim-eligible' };
  }
  if (pairs < comparison.minimumPairs) {
    return { ...base, status: 'inconclusive', sentence: `${pairs} pairs is below the policy's ${comparison.minimumPairs}, so this is not a result yet` };
  }
  if (p === null) {
    return { ...base, status: 'inconclusive', sentence: 'no state had both arms scored, so there is no pair to test' };
  }
  const direction = low > 0 ? 'the candidate is ahead' : high < 0 ? 'the baseline is ahead' : 'the interval spans no difference';
  return { ...base, status: 'reported', sentence: `${ppm(delta)} [${ppm(low)}, ${ppm(high)}] at ${Math.round(confidence * 100)}%, ${direction}` };
}

/** What the preflight says before a run: the identity it will run under, and the pairs it needs. */
export interface Preflight {
  readonly ok: boolean;
  readonly lines: readonly string[];
  readonly refusal: string | null;
  readonly minutes: number | null;
}

export function preflightOf(comparison: SealedComparison, ran: number): Preflight {
  const suite = comparison.suite;
  const lines = [
    `${suite.id}@${suite.version}`,
    `${suite.engine} ${suite.engineVersion}`,
    suite.rig === null ? 'no rig recorded' : `rig ${suite.rig}`,
    `${ran} of ${comparison.minimumPairs} pairs`,
  ];
  if (suite.engine.trim() === '' || suite.engineVersion.trim() === '') {
    return { ok: false, lines, refusal: 'the suite names no engine, so there is nothing to run the pair in', minutes: null };
  }
  if (suite.referenceSetRoot === null) {
    return { ok: false, lines, refusal: 'the suite pins no reference set, so its initial states are not sealed', minutes: null };
  }
  const minutes = comparison.secondsPerPair === null ? null : (comparison.secondsPerPair * Math.max(comparison.minimumPairs, ran) * 2) / 60;
  return { ok: true, lines, refusal: null, minutes };
}

/** Why the export is disabled, or null when it may run. */
export function exportRefusal(comparison: SealedComparison): string | null {
  const verdict = verdictOf(comparison);
  if (verdict.status === 'refused') return verdict.sentence;
  if (verdict.status === 'inconclusive') return verdict.sentence;
  return null;
}

/** The bundle an export writes: the comparison plus the identity a verifier needs to check it. */
export function bundleOf(comparison: SealedComparison): string {
  return `${JSON.stringify({ ...comparison, exportedAt: new Date().toISOString() }, null, 2)}\n`;
}

interface ReadResult {
  readonly comparison: SealedComparison | null;
  readonly sentence: string | null;
}

const REQUIRED_SUITE = ['id', 'version', 'predicate', 'worldHash', 'engine', 'engineVersion'] as const;

/** Read a document, or say which field is missing rather than rendering a comparison with holes. */
export function readComparison(text: string): ReadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { comparison: null, sentence: 'this file is not JSON, so there is no comparison in it' };
  }
  if (parsed === null || typeof parsed !== 'object') return { comparison: null, sentence: 'this file holds no comparison' };
  const document = parsed as Partial<SealedComparison>;
  if (document.schema !== 'kepler.comparison.v1') return { comparison: null, sentence: 'this file is not a comparison document at version 1' };
  const suite = document.suite as Partial<ComparisonSuite> | undefined;
  if (suite === undefined || suite === null) return { comparison: null, sentence: 'the comparison names no suite' };
  for (const field of REQUIRED_SUITE) {
    const value = suite[field];
    if (typeof value !== 'string' || value.trim() === '') return { comparison: null, sentence: `the suite names no ${field}` };
  }
  if (!Array.isArray(document.pairs) || document.pairs.length === 0) return { comparison: null, sentence: 'the comparison carries no paired scenes' };
  if (document.statistics === undefined || typeof document.statistics !== 'object') return { comparison: null, sentence: 'the comparison carries no statistics' };
  if (document.eligibility === undefined || typeof document.eligibility.eligible !== 'boolean') return { comparison: null, sentence: 'the comparison carries no eligibility verdict' };
  return { comparison: document as SealedComparison, sentence: null };
}
