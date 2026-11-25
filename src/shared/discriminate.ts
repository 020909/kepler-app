/**
 * The discriminating query: a condition instead of a number, scored against an outcome.
 *
 * A person states what they think separates the failures from the rest — `fails when
 * gripper closes before contact` — and the corpus answers in the only form that can be
 * checked: how many episodes satisfy it, how many of those failed, the same two counts
 * outside it, the difference with its interval, and how much of the corpus is unknown on
 * that variable.
 *
 * The refusal is the feature. When the corpus cannot settle the question, the answer is
 * not a wider interval and a shrug: it is the count that would be needed, the count that
 * exists, and how many episodes were never measured. A tool that cannot say "you cannot
 * decide this" manufactures confident noise, which is how a twenty episode evaluation
 * becomes a claim.
 */
import { roughly, twoProportionSampleSize, wilson, type DifferenceEstimate } from './stats.ts';

export const NEWCOMBE_METHOD = 'newcombe-hybrid-score';

/** The smallest difference the query is asked to separate, in percentage points. */
export const TARGET_POINTS = 10;

/** A condition a person states in words, and the column the corpus is scored on. */
export interface Condition {
  /** The measured variable, as the run sheet names it. */
  readonly variable: string;
  /** The same thing in the words a person would use. */
  readonly phrase: string;
}

/** One episode, as far as this question is concerned. */
export interface CorpusRow {
  readonly episode: number;
  /** Whether the variable was measured, and its value. Null when nothing measured it. */
  readonly matched: boolean | null;
  /** Whether the episode failed. Null when no outcome was recorded. */
  readonly failed: boolean | null;
}

export interface Scored {
  readonly failed: number;
  readonly scored: number;
  readonly episodes: readonly number[];
}

export interface Tick {
  readonly state: 'fail' | 'pass' | 'unknown';
}

export interface PowerVerdict {
  readonly canSeparate: boolean;
  readonly targetPoints: number;
  /** Rollouts per arm this difference needs, from the shared two proportion form. */
  readonly needed: number;
  /** The episodes that satisfy the condition and carry an outcome. */
  readonly have: number;
  readonly unmeasured: number;
}

export interface DiscriminatingAnswer {
  readonly condition: Condition;
  readonly subset: Scored;
  readonly complement: Scored;
  /** The subset's rate minus the complement's rate, Newcombe's hybrid score interval. */
  readonly difference: DifferenceEstimate | null;
  readonly unmeasured: number;
  readonly total: number;
  readonly ticks: readonly Tick[];
  readonly power: PowerVerdict;
}

/** `fails when gripper closes before contact` */
export function conditionLine(condition: Condition): string {
  return `fails when ${condition.phrase}`;
}

/** The condition compiled to SQL a person can expand and paste into DuckDB. */
export function conditionSql(condition: Condition): string {
  return `SELECT episode, failed\n  FROM run_sheet\n WHERE ${condition.variable} IS TRUE`;
}

/**
 * Newcombe's hybrid score interval for the difference of two independent proportions.
 *
 * Method 10 of Newcombe (1998), built from the two Wilson intervals rather than from a
 * normal approximation of the difference: at the counts this product actually sees, an
 * approximation that reads zero width for a 3 of 4 subset is worse than no interval.
 */
export function newcombeDifference(
  failures1: number,
  trials1: number,
  failures2: number,
  trials2: number,
): DifferenceEstimate | null {
  const first = wilson(failures1, trials1);
  const second = wilson(failures2, trials2);
  if (first === null || second === null) {
    return null;
  }
  const p1 = first.value;
  const p2 = second.value;
  const low = p1 - p2 - Math.sqrt(Math.pow(p1 - first.low, 2) + Math.pow(second.high - p2, 2));
  const high = p1 - p2 + Math.sqrt(Math.pow(first.high - p1, 2) + Math.pow(p2 - second.low, 2));
  return {
    difference: p1 - p2,
    low: Math.max(-1, low),
    high: Math.min(1, high),
    confidence: 0.95,
    method: NEWCOMBE_METHOD,
  };
}

function scoredOf(rows: readonly CorpusRow[], matched: boolean): Scored {
  const kept = rows.filter((row) => row.matched === matched && row.failed !== null);
  return {
    failed: kept.filter((row) => row.failed === true).length,
    scored: kept.length,
    episodes: kept.map((row) => row.episode),
  };
}

const TICKS = 50;

/**
 * The corpus as fifty ticks, each one a bucket of episodes in corpus order. The strip is
 * a shape rather than a chart: a person reads it to see whether the failures are
 * together or scattered, and an episode it cannot score is neither.
 */
export function ticksOf(rows: readonly CorpusRow[]): readonly Tick[] {
  if (rows.length === 0) {
    return [];
  }
  const width = Math.ceil(rows.length / TICKS);
  const ticks: Tick[] = [];
  for (let at = 0; at < rows.length; at += width) {
    const bucket = rows.slice(at, at + width);
    if (bucket.some((row) => row.matched === true && row.failed === true)) {
      ticks.push({ state: 'fail' });
    } else if (bucket.some((row) => row.matched !== null && row.failed !== null)) {
      ticks.push({ state: 'pass' });
    } else {
      ticks.push({ state: 'unknown' });
    }
  }
  return ticks;
}

export function discriminate(
  rows: readonly CorpusRow[],
  condition: Condition,
  targetPoints: number = TARGET_POINTS,
): DiscriminatingAnswer {
  const subset = scoredOf(rows, true);
  const complement = scoredOf(rows, false);
  const difference = newcombeDifference(subset.failed, subset.scored, complement.failed, complement.scored);
  const unmeasured = rows.filter((row) => row.matched === null || row.failed === null).length;

  // The baseline is the complement's own failure rate, because that is the rate the
  // condition is being asked to beat. Without it there is nothing to compare against,
  // and the needed count is undefined rather than infinite.
  const baseline = complement.scored > 0 ? complement.failed / complement.scored : null;
  const needed =
    baseline === null
      ? 0
      : roughly(twoProportionSampleSize(Math.min(0.999, baseline), Math.max(0.001, baseline - targetPoints / 100)));

  return {
    condition,
    subset,
    complement,
    difference,
    unmeasured,
    total: rows.length,
    ticks: ticksOf(rows),
    power: {
      canSeparate: baseline !== null && subset.scored >= needed,
      targetPoints,
      needed,
      have: subset.scored,
      unmeasured,
    },
  };
}

/** `18 of 23 · 4 of 27 · +64 points [41, 79]` */
export function numbersLine(answer: DiscriminatingAnswer): string {
  const inSubset = `${answer.subset.failed} of ${answer.subset.scored}`;
  const outside = `${answer.complement.failed} of ${answer.complement.scored}`;
  const difference = answer.difference;
  if (difference === null) {
    return `${inSubset} \u00b7 ${outside} \u00b7 no interval: one arm has no scored episodes`;
  }
  const point = Math.round(difference.difference * 100);
  const signed = point > 0 ? `+${point}` : `${point}`;
  const low = Math.round(difference.low * 100);
  const high = Math.round(difference.high * 100);
  return `${inSubset} \u00b7 ${outside} \u00b7 ${signed} points [${low}, ${high}]`;
}

/**
 * The refusal, in the words the surface prints. It names the count the question needs,
 * the count that exists, and how much of the corpus was never measured — because the
 * honest answer to "can this corpus settle it" is usually "not with these numbers".
 */
export function powerLine(answer: DiscriminatingAnswer): string {
  const { canSeparate, needed, have, unmeasured, targetPoints } = answer.power;
  if (needed === 0) {
    return 'nothing outside this condition was scored, so there is no rate to compare against';
  }
  if (canSeparate) {
    return `enough: ${have} of the ${needed} this needs, and ${unmeasured} unmeasured`;
  }
  return `needs ${needed} to separate ${targetPoints} points \u00b7 you have ${have} \u00b7 ${unmeasured} unmeasured`;
}

/** `6 unmeasured`, for the slot that says how much of the corpus knows nothing here. */
export function unmeasuredLine(answer: DiscriminatingAnswer): string {
  return `${answer.unmeasured} unmeasured`;
}
