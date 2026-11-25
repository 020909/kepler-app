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
