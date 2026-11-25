/**
 * The expectation: what the engineer said would happen, kept as three typed columns rather
 * than a sentence.
 *
 * Spec 1.23. The feature is not the field, it is the refusal to accept an iteration before
 * the engineer has either confirmed the expectation or said what surprised them, and the
 * willingness to answer `consistent, no action` when the intervals overlap — because a product
 * that always finds an effect is not measuring one.
 *
 * Three columns, all typed, so the delta is computed rather than described:
 *
 * - `expectedRate`, in success-rate percent.
 * - `tolerancePoints`, the half-width the engineer is willing to call agreement.
 * - `episodes`, the initial states the expectation rests on, each of which must exist in the
 *   reference set at entry, because an expectation about episodes that are not there is a wish.
 *
 * Free prose exists in exactly one place in the product and this is it: `note`, the answer to
 * "what surprised you", and it is only read when the row is confirmed.
 */

export interface Expectation {
  readonly attemptId: string;
  /** The rate the engineer expects, in percent. */
  readonly expectedRate: number;
  /** Half-width of the interval they would call agreement, in points. */
  readonly tolerancePoints: number;
  /** The episodes the expectation rests on. */
  readonly episodes: readonly number[];
  readonly writtenAt: string;
  /**
   * What surprised them, when the run came back. Prose, and the only prose in the product: it
   * is stored with the expectation because that is the thing it is an answer to.
   */
  readonly note?: string;
}

/** The measurement a run returned, as the evaluation row states it. */
export interface ObservedResult {
  readonly attemptId: string;
  readonly rate: number;
  /** Percent bounds; the evaluation's own interval, not a re-derived one. */
  readonly low: number;
  readonly high: number;
}

export type ExpectationKind =
  /** The intervals overlap: the product says nothing happened. */
  | 'consistent'
  /** The result is outside the expected interval, above it. */
  | 'above'
  /** The result is outside the expected interval, below it. */
  | 'below'
  /** The attempt has no outcome yet, so there is nothing to confirm. */
  | 'unconfirmed'
  /** The attempt was abandoned: the expectation is a recorded debt, not a silent gap. */
  | 'abandoned';

export interface ExpectationComparison {
  readonly kind: ExpectationKind;
  /** The sentence the brief's top row prints. */
  readonly sentence: string;
  /** Observed minus expected, in points, or null when there is no observed result. */
  readonly deltaPoints: number | null;
  /** Whether a person may accept the iteration: everything except unconfirmed and abandoned. */
  readonly acceptable: boolean;
}

export type AttemptState = 'running' | 'finished' | 'abandoned';

/**
 * How long an attempt may sit without an outcome before the brief calls it stale.
 *
 * An expectation written before a run is only worth something if the run that returns is the
 * one that was launched. A launch that never returns leaves a row that can never be
 * confirmed — that is a debt, and the rule is that it is *shown as one* rather than closed on
 * a timer: Kepler never marks a run abandoned by itself, because a fit that looks dead here
 * may still be alive on a cluster and silently closing it would hide a result somebody paid
 * for. After this many days the row reads `overdue` in the brief; a person closes it with a
 * reason, and that closure is recorded.
 */
export const EXPECTATION_OVERDUE_DAYS = 7;

/** The reason codes a person may close an expectation with. Closed lists, like verdicts. */
export type AbandonReason = 'run-never-returned' | 'superseded' | 'launch-mistake' | 'cancelled-on-purpose';

export const ABANDON_REASONS: readonly AbandonReason[] = [
  'run-never-returned',
  'superseded',
  'launch-mistake',
  'cancelled-on-purpose',
];

export function isAbandonReason(value: unknown): value is AbandonReason {
  return typeof value === 'string' && (ABANDON_REASONS as readonly string[]).includes(value);
}

export interface ExpectationRequest {
  /** The dataset the run would read: the reference set its episodes are checked against. */
  readonly root: string;
  readonly entry: Omit<Expectation, 'writtenAt'> & { readonly writtenAt?: string };
  /** The measurement, once the run has returned. */
  readonly observed?: ObservedResult | null;
  readonly state?: AttemptState;
  /** A fixed clock for the overdue rule, so a test does not depend on today. */
  readonly nowMs?: number;
}

export interface ExpectationAnswer {
  /** Non-null when the expectation cannot be written: an episode it names does not exist. */
  readonly refusal: ExpectationRefusal | null;
  /** Null when the entry was refused, because a refused expectation is not compared. */
  readonly comparison: ExpectationComparison | null;
  /** The episodes the dataset actually holds, so a panel can offer them instead of a text box. */
  readonly referenceEpisodes: readonly number[];
}

export interface ExpectationRefusal {
  readonly code: 'episode-not-in-reference' | 'rate-out-of-range' | 'tolerance-not-positive';
  readonly sentence: string;
}

const round1 = (value: number): number => Number(value.toFixed(1));

/**
 * The entry check, before the run starts. Every named episode must be in the reference set the
 * run will use, so an expectation can never rest on initial states that do not exist.
 */
export function validateExpectation(
  entry: Pick<Expectation, 'expectedRate' | 'tolerancePoints' | 'episodes'>,
  referenceEpisodes: readonly number[],
): ExpectationRefusal | null {
  if (!(entry.expectedRate > 0 && entry.expectedRate < 100)) {
    return {
      code: 'rate-out-of-range',
      sentence: `an expected rate of ${entry.expectedRate}% is not a success rate; it must be above 0 and below 100`,
    };
  }
  if (!(entry.tolerancePoints > 0)) {
    return {
      code: 'tolerance-not-positive',
      sentence: 'the interval around an expectation must have a width: zero points would make agreement impossible to hit',
    };
  }
  const present = new Set(referenceEpisodes);
  const missing = entry.episodes.filter((episode) => !present.has(episode));
  if (missing.length > 0) {
    return {
      code: 'episode-not-in-reference',
      sentence: `episode ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not in the reference set, so an expectation resting on ${missing.length === 1 ? 'it' : 'them'} is a wish rather than a prediction`,
    };
  }
  return null;
}

function overlaps(observed: ObservedResult, expectedLow: number, expectedHigh: number): boolean {
  return observed.low <= expectedHigh && observed.high >= expectedLow;
}

/**
 * The comparison the brief prints. Overlap is `consistent, no action` — the product must be
 * willing to say that nothing happened, and a confident miss is the most valuable row on the
 * screen rather than the one to hide.
 */
export function compareExpectation(
  expectation: Expectation,
  observed: ObservedResult | null,
  state: AttemptState,
  nowMs: number = Date.now(),
): ExpectationComparison {
  if (state === 'abandoned') {
    return {
      kind: 'abandoned',
      sentence: `#${expectation.attemptId} was closed without a result, and the expectation rests as a recorded debt`,
      deltaPoints: null,
      acceptable: false,
    };
  }
  if (observed === null || state !== 'finished') {
    const written = Date.parse(expectation.writtenAt);
    const days = Number.isFinite(written) ? Math.floor((nowMs - written) / 86_400_000) : 0;
    const overdue = days >= EXPECTATION_OVERDUE_DAYS;
    return {
      kind: 'unconfirmed',
      sentence: overdue
        ? `#${expectation.attemptId} has no result after ${days} days · overdue, and Kepler will not close it for you`
        : `#${expectation.attemptId} has not returned yet · unconfirmed`,
      deltaPoints: null,
      acceptable: false,
    };
  }

  const expected = round1(expectation.expectedRate);
  const delta = round1(observed.rate - expectation.expectedRate);
  const expectedLow = round1(expectation.expectedRate - expectation.tolerancePoints);
  const expectedHigh = round1(expectation.expectedRate + expectation.tolerancePoints);
  const head = `#${expectation.attemptId} expected ${expected} [${expectedLow},${expectedHigh}], got ${round1(
    observed.rate,
  )} [${round1(observed.low)},${round1(observed.high)}]`;
  const episodes = expectation.episodes.length === 0 ? 'no episodes named' : `episodes ${expectation.episodes.join(', ')}`;
  const note = expectation.note === undefined || expectation.note.trim() === '' ? '' : `, ${expectation.note.trim()}`;

  if (overlaps(observed, expectedLow, expectedHigh)) {
    return {
      kind: 'consistent',
      sentence: `${head}, ${episodes} · consistent, no action${note}`,
      deltaPoints: delta,
      acceptable: true,
    };
  }
  return {
    kind: delta > 0 ? 'above' : 'below',
    sentence: `${head}, ${episodes} · ${delta > 0 ? '+' : ''}${delta} points, ${delta > 0 ? 'above' : 'below'} what was expected${note}`,
    deltaPoints: delta,
    acceptable: true,
  };
}
