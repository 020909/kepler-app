/**
 * The comparison's arithmetic and its vocabulary, with no DOM in it.
 *
 * Two percentages are an observation. A comparison is two intervals on one axis,
 * both drawn at the same scale, over the seeds the two arms actually shared, and
 * with a verdict that is allowed to be "cannot decide". Everything here exists so
 * that the surface cannot show two intervals side by side and let a reader assume
 * they share a sample: the pairs it will draw are the pairs it can prove.
 */
import type { PairingReport } from '../../../../shared/pairing';
import type { FossilEvaluation } from '../../../../shared/fossil';

export interface Axis {
  /** Percent, the left edge of the scale. */
  readonly low: number;
  /** Percent, the right edge. */
  readonly high: number;
  readonly ticks: readonly number[];
}

const TICK_STEPS = [1, 2, 5, 10, 20, 25, 50];

/**
 * One scale for every interval on screen.
 *
 * The axis covers both intervals and is snapped outward to a whole tick step, so
 * the two bars are read against the same ruler and the narrower sample is visibly
 * the wider bar. Padded by half a step so a handle never sits on the frame.
 */
export function axisFor(intervals: readonly { low: number; high: number }[]): Axis {
  if (intervals.length === 0) {
    return { low: 0, high: 100, ticks: [0, 25, 50, 75, 100] };
  }
  const lowest = Math.min(...intervals.map((interval) => interval.low));
  const highest = Math.max(...intervals.map((interval) => interval.high));
  const span = Math.max(1, highest - lowest);
  const step = TICK_STEPS.find((candidate) => span / candidate <= 6) ?? 50;
  const low = Math.max(0, Math.floor(lowest / step) * step);
  const high = Math.min(100, Math.ceil(highest / step) * step);
  const ticks: number[] = [];
  for (let tick = low; tick <= high; tick += step) {
    ticks.push(tick);
  }
  return { low, high, ticks };
}

/** Where a percentage sits across the axis, as a fraction from zero to one. */
export function positionOn(axis: Axis, value: number): number {
  const span = axis.high - axis.low;
  if (span <= 0) return 0;
  return Math.min(1, Math.max(0, (value - axis.low) / span));
}

export interface Bar {
  readonly id: string;
  readonly label: string;
  readonly rate: number;
  readonly low: number;
  readonly high: number;
  /** Width in axis fractions, which is the whole point of drawing them together. */
  readonly width: number;
  readonly left: number;
  readonly n: number;
  readonly seeds: string | null;
}

export function barFor(
  axis: Axis,
  arm: { id: string; label: string; rate: number; low: number; high: number; n: number; seeds: string | null },
): Bar {
  const left = positionOn(axis, arm.low);
  const right = positionOn(axis, arm.high);
  return { ...arm, left, width: Math.max(0, right - left) };
}

/**
 * Why a pair cannot be compared, in the words the surface prints instead of
 * drawing two bars.
 *
 * A refusal is not an error state: it is the answer. Two shapes of the same seed
 * range that are not one prefix of the other, or seeds that skip, or two task
 * sets, all mean the reader would be comparing samples that are not the same
 * sample.
 */
export interface PairRefusal {
  readonly code: 'not-a-prefix' | 'seeds-not-contiguous' | 'different-task-set' | 'no-seeds';
  readonly message: string;
}

export function refusalFor(candidate: FossilEvaluation, baseline: FossilEvaluation): PairRefusal | null {
  if (candidate.seedMin === null || candidate.seedMax === null || baseline.seedMin === null || baseline.seedMax === null) {
    return {
      code: 'no-seeds',
      message: 'one of these evaluations names no seed range, so nothing can be said about what they share',
    };
  }
  if (!candidate.seedsContiguous || !baseline.seedsContiguous) {
    return {
      code: 'seeds-not-contiguous',
      message: 'the seeds are not one contiguous range, so the shared set is not the run either arm claims',
    };
  }
  const slice = candidate.rollouts <= baseline.rollouts ? candidate : baseline;
  const whole = candidate.rollouts <= baseline.rollouts ? baseline : candidate;
  const sliceMin = slice.seedMin as number;
  const sliceMax = slice.seedMax as number;
  const wholeMin = whole.seedMin as number;
  const wholeMax = whole.seedMax as number;
  const sharesStart = sliceMin === wholeMin;
  const inside = sliceMax <= wholeMax;
  if (!sharesStart || !inside) {
    return {
      code: 'not-a-prefix',
      message:
        sliceMin > wholeMin && sliceMax <= wholeMax
          ? 'these ranges overlap without one starting where the other does, so the shorter run is not the opening of the longer one'
          : 'these two evaluations do not share their starting seed, so they are not two prefixes of one run',
    };
  }
  return null;
}

/**
 * The verdict for a pair, given the audit the main process ran.
 *
 * The audit owns the arithmetic: which seeds were shared, the two by two, and the
 * exact test on the pairs that disagree. This decides only what the surface says,
 * which is never "better" when the test cannot separate them.
 */
export interface Verdict {
  readonly headline: string;
  readonly detail: string;
  /** True when the surface is allowed to call a winner. */
  readonly decided: boolean;
}

export function verdictFrom(report: PairingReport): Verdict {
  const refusal = report.refusals[0];
  if (refusal !== undefined) {
    return { headline: 'cannot compare', detail: refusal.message, decided: false };
  }
  const shared = report.counts.shared;
  const p = report.mcnemar?.p ?? null;
  const discordant = report.counts.candidateOnly + report.counts.baselineOnly;
  const paired = `paired \u00b7 ${shared} shared seeds`;
  if (p === null) {
    return {
      headline: `${paired} \u00b7 no pairs disagree`,
      detail:
        discordant === 0
          ? 'every shared seed came out the same way in both runs, so there is nothing for a paired test to work on'
          : 'the paired test did not run',
      decided: false,
    };
  }
  const line = `${paired} \u00b7 McNemar p=${p.toFixed(2)}`;
  if (report.outcome === 'indistinguishable') {
    const caveat = report.caveats[0];
    return {
      headline: `${line} \u00b7 cannot decide`,
      detail: caveat?.message ?? 'the difference is inside what these two arms could resolve',
      decided: false,
    };
  }
  const winner = report.outcome === 'candidate-better' ? 'the candidate' : 'the baseline';
  return {
    headline: `${line} \u00b7 ${winner} is ahead`,
    detail: `${report.rates.difference.toFixed(1)} points on the shared seeds, ${discordant} of ${shared} disagreeing`,
    decided: true,
  };
}

/**
 * Rollouts needed per arm to resolve a difference of `points` at 95 percent and
 * 80 percent power, unpaired, and then paired.
 *
 * The paired figure is the same test on the discordant pairs: at a typical
 * discordance rate that is a small fraction of the unpaired count, which is the
 * whole argument for pairing. Both are the standard two proportion and McNemar
 * sample size forms rather than anything invented here, and both are pinned in
 * the tests to the numbers the specification quotes: five points, about 1,400
 * per arm unpaired and 314 paired.
 */
export function sampleSizeForDifference(points: number, rate = 0.7, discordance = 0.1): {
  readonly unpaired: number;
  readonly paired: number;
} {
  const zAlpha = 1.959963984540054;
  const zBeta = 0.8416212335729143;
  const p1 = Math.min(0.999, Math.max(0.001, rate));
  const p2 = Math.min(0.999, Math.max(0.001, p1 - points / 100));
  const pooled = (p1 + p2) / 2;
  const numerator = zAlpha * Math.sqrt(2 * pooled * (1 - pooled)) + zBeta * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2));
  const unpaired = Math.ceil((numerator * numerator) / Math.pow(points / 100, 2));
  const psi = Math.max(0.02, Math.min(0.9, discordance));
  const numeratorPaired = zAlpha * Math.sqrt(psi) + zBeta * Math.sqrt(psi - (points / 100) * (points / 100));
  const paired = Math.ceil((numeratorPaired * numeratorPaired) / Math.pow(points / 100, 2));
  return { unpaired, paired: Math.max(paired, 1) };
}

/**
 * Two significant figures, because a sample size computed from an assumed
 * discordance is an order and not a measurement, and printing 1,377 would claim
 * a precision the assumption does not have.
 */
export function roughly(n: number): number {
  if (n < 100) return n;
  const magnitude = Math.pow(10, Math.floor(Math.log10(n)) - 1);
  return Math.round(n / magnitude) * magnitude;
}

/** `at 5 points you need about 1,400 rollouts per arm, or 310 if you keep them paired` */
export function sampleSizeSentence(points = 5): string {
  const { unpaired, paired } = sampleSizeForDifference(points);
  const format = new Intl.NumberFormat('en-US');
  return `at ${points} points you need about ${format.format(roughly(unpaired))} rollouts per arm, or ${format.format(roughly(paired))} if you keep them paired`;
}

/** The playhead is one position across the shared axis, in both bars at once. */
export function stepPlayhead(at: number, delta: number): number {
  return Math.min(1, Math.max(0, Number((at + delta).toFixed(3))));
}
