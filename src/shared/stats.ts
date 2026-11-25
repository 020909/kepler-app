/**
 * Statistics, and the rule that governs them: a number never travels without the
 * name of the method that produced it. Every type below carries `method`, and the
 * formatter refuses to print one without it.
 */

export interface Estimate {
  /** The point estimate, as a fraction between zero and one. */
  readonly value: number;
  readonly low: number;
  readonly high: number;
  readonly confidence: number;
  /** The method's own name, such as `wilson-score`. */
  readonly method: string;
}

export interface DifferenceEstimate {
  /** p1 - p2, as a fraction. */
  readonly difference: number;
  readonly low: number;
  readonly high: number;
  readonly confidence: number;
  readonly method: string;
}

export interface PValue {
  readonly p: number;
  readonly method: string;
  readonly only1?: number;
  readonly only2?: number;
}

export type Design = 'unpaired' | 'paired';

export interface SampleSizeAnswer {
  readonly perArm: number | null;
  /** False when no plausible sample resolves the effect, and then `reason` says why. */
  readonly resolvable: boolean;
  readonly reason: string | null;
  readonly method: string;
  readonly design: Design;
  readonly power: number;
  readonly confidence: number;
}

export interface PowerAnswer {
  readonly power: number;
  readonly method: string;
}

export interface StatsRequest {
  readonly method: 'wilson' | 'newcombe' | 'mcnemar' | 'fisher' | 'power' | 'sampleSize';
  readonly [key: string]: unknown;
}

export const WILSON_METHOD = 'wilson-score';

const Z_FOR_95 = 1.959963984540054;

/**
 * The Wilson score interval, as an `Estimate`.
 *
 * A station that shows a rate has to be able to re-derive it from the counts it
 * was given, so the arithmetic lives here rather than in each surface: one
 * implementation, the same method name the sidecar returns, and a line printed
 * from either reads identically. When `wilson` is on the bridge this module
 * becomes a caller of it instead of a second copy.
 */
export function wilson(successes: number, trials: number, z: number = Z_FOR_95): Estimate | null {
  if (!Number.isFinite(successes) || !Number.isFinite(trials) || trials <= 0) {
    return null;
  }
  const p = Math.min(1, Math.max(0, successes / trials));
  const denominator = 1 + (z * z) / trials;
  const centre = (p + (z * z) / (2 * trials)) / denominator;
  const spread = (z / denominator) * Math.sqrt((p * (1 - p)) / trials + (z * z) / (4 * trials * trials));
  return {
    value: p,
    low: Math.max(0, centre - spread),
    high: Math.min(1, centre + spread),
    confidence: 0.95,
    method: WILSON_METHOD,
  };
}

/** `65.4% [61.1, 69.4] · wilson-score`, which is how every estimate is printed. */
export function renderEstimate(estimate: Estimate): string {
  const point = (estimate.value * 100).toFixed(1);
  const low = (estimate.low * 100).toFixed(1);
  const high = (estimate.high * 100).toFixed(1);
  return `${point}% [${low}, ${high}] \u00b7 ${estimate.method}`;
}

/** `+5.0 pp [1.2, 8.8] · newcombe-hybrid-score`. */
export function renderDifference(estimate: DifferenceEstimate): string {
  const point = signed(estimate.difference * 100);
  const low = signed(estimate.low * 100);
  const high = signed(estimate.high * 100);
  return `${point} pp [${low}, ${high}] \u00b7 ${estimate.method}`;
}

export function renderP(value: PValue): string {
  return `p ${value.p.toFixed(3)} \u00b7 ${value.method}`;
}

function signed(value: number): string {
  const rounded = value.toFixed(1);
  return value > 0 ? `+${rounded}` : rounded;
}

const Z_POWER_80 = 0.8416212335729143;

/**
 * Two significant figures, because a sample size computed from an assumed discordance
 * or a target effect is an order and not a measurement, and printing 1,377 would claim a
 * precision the assumption does not have.
 */
export function roughly(n: number): number {
  if (n < 100) return n;
  const magnitude = Math.pow(10, Math.floor(Math.log10(n)) - 1);
  return Math.round(n / magnitude) * magnitude;
}

/**
 * Rollouts per arm to separate two independent proportions at 80 percent power and a
 * two sided five percent alpha. The standard form, and the one place it lives: the
 * station's sentence and the query's refusal are the same arithmetic read twice.
 */
export function twoProportionSampleSize(rate1: number, rate2: number): number {
  const a = Math.min(0.999, Math.max(0.001, rate1));
  const b = Math.min(0.999, Math.max(0.001, rate2));
  const pooled = (a + b) / 2;
  const numerator =
    Z_FOR_95 * Math.sqrt(2 * pooled * (1 - pooled)) + Z_POWER_80 * Math.sqrt(a * (1 - a) + b * (1 - b));
  return Math.ceil((numerator * numerator) / Math.pow(a - b, 2));
}
