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
  readonly method:
    | 'wilson'
    | 'newcombe'
    | 'tango'
    | 'ppi'
    | 'mcnemar'
    | 'fisher'
    | 'power'
    | 'sampleSize'
    | 'sequence'
    | 'sequenceSimulation'
    | 'holm'
    | 'clusterWilson';
  readonly [key: string]: unknown;
}

export const WILSON_METHOD = 'wilson-score';

const Z_FOR_95 = 1.959963984540054;

/**
 * Student's t for a 95 % two sided interval, by degrees of freedom.
 *
 * A coverage mean is a bounded continuous quantity over a handful of episodes, so a proportion
 * interval is the wrong tool and a normal one is optimistic at n=5: with four degrees of freedom
 * the honest multiplier is 2.78, not 1.96. Past thirty samples the normal value is close enough
 * that interpolating further would be theatre.
 */
const T_FOR_95 = [
  12.71, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.2, 2.18, 2.16, 2.14, 2.13, 2.12, 2.11, 2.1, 2.09, 2.09,
  2.08, 2.07, 2.07, 2.06, 2.06, 2.05, 2.05, 2.05, 2.04, 2.04,
];

/** The multiplier for one mean's interval at the sample size it was measured over. */
export function tFor95(samples: number): number {
  if (samples < 2) return Number.POSITIVE_INFINITY;
  return samples - 1 <= T_FOR_95.length ? T_FOR_95[samples - 2]! : Z_FOR_95;
}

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
/**
 * A mean with its interval, for a quantity that is not a proportion.
 *
 * Coverage is the case this exists for: every episode contributes a number between zero and one,
 * and the question a person asks is whether two runs differ by more than the spread of the
 * episodes each one recorded. The sample standard deviation carries the spread and the t
 * multiplier carries the sample size, which is why the interval is wide at four episodes and
 * honest about it.
 */
export function meanEstimate(samples: readonly number[], confidence = 0.95): Estimate | null {
  const counted = samples.filter((value) => Number.isFinite(value));
  if (counted.length === 0) return null;
  const mean = counted.reduce((sum, value) => sum + value, 0) / counted.length;
  if (counted.length === 1) {
    return { value: mean, low: mean, high: mean, confidence, method: 'single-episode' };
  }
  const variance = counted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (counted.length - 1);
  const error = tFor95(counted.length) * Math.sqrt(variance / counted.length);
  return {
    value: mean,
    low: Math.max(0, mean - error),
    high: Math.min(1, mean + error),
    confidence,
    method: 't-interval',
  };
}

/**
 * The interval on the difference of two independent means.
 *
 * Comparing two intervals is not comparing a difference: two intervals that overlap can still
 * hide a real difference, and two that do not overlap can come from a difference the samples
 * cannot separate. This is Welch's form, so the runs need not have the same episode count.
 */
export function meanDifference(
  left: readonly number[],
  right: readonly number[],
  confidence = 0.95,
): DifferenceEstimate | null {
  const a = left.filter((value) => Number.isFinite(value));
  const b = right.filter((value) => Number.isFinite(value));
  if (a.length < 2 || b.length < 2) return null;
  const meanA = a.reduce((sum, value) => sum + value, 0) / a.length;
  const meanB = b.reduce((sum, value) => sum + value, 0) / b.length;
  const varA = a.reduce((sum, value) => sum + (value - meanA) ** 2, 0) / (a.length - 1);
  const varB = b.reduce((sum, value) => sum + (value - meanB) ** 2, 0) / (b.length - 1);
  const error = Math.sqrt(varA / a.length + varB / b.length);
  const difference = meanB - meanA;
  /** Welch–Satterthwaite, so a lopsided pair of runs still gets the right multiplier. */
  const spread = (varA / a.length) ** 2 / (a.length - 1) + (varB / b.length) ** 2 / (b.length - 1);
  const degrees = error === 0 ? a.length + b.length - 2 : (varA / a.length + varB / b.length) ** 2 / Math.max(spread, 1e-12);
  const t = error === 0 ? 0 : tFor95(Math.max(2, Math.round(degrees)));
  return {
    difference,
    low: difference - t * error,
    high: difference + t * error,
    confidence,
    method: 'welch-t',
  };
}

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

/**
 * Pairs needed to resolve `points`, two sided five percent alpha and eighty percent power.
 *
 * The paired form is McNemar's: what decides a paired trial is the ratio of pairs that disagree with
 * it, so at a typical discordance a small fraction of the unpaired count is enough — which is the
 * whole argument for pairing and the number the specification quotes (5 points, ~314 pairs).
 */
export function pairedSampleSize(points: number, options: { readonly discordance?: number } = {}): number {
  const psi = Math.max(0.02, Math.min(0.9, options.discordance ?? 0.1));
  const delta = points / 100;
  const numerator = Z_FOR_95 * Math.sqrt(psi) + Z_POWER_80 * Math.sqrt(psi - delta * delta);
  return Math.max(1, Math.ceil((numerator * numerator) / (delta * delta)));
}
