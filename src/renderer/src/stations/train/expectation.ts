import {
  compareExpectation,
  validateExpectation,
  type AttemptState,
  type ExpectationAnswer,
  type ExpectationComparison,
  type ObservedResult,
} from '../../../../shared/expectation';
import type { Iteration } from '../../../../shared/iteration';

/**
 * The expectation, as the surface reads it.
 *
 * Nothing here decides whether an expectation was met: `compareExpectation` and
 * `validateExpectation` in `src/shared/expectation.ts` are the only arithmetic, and the
 * panel prints the sentence they produce. What lives here is the parsing a person's
 * typing needs and the two things the surface binds to — amber for a confident miss,
 * and `acceptable` for whether an iteration may be closed.
 */

/** An entry as the box holds it, before the shared arithmetic has seen it. */
export interface EntryInput {
  readonly attemptId: string;
  /** What they changed, the box's first line: kept with the three typed columns as the row's reason. */
  readonly change: string;
  readonly expectedRate: number;
  readonly tolerancePoints: number;
  readonly episodes: readonly number[];
  readonly note?: string;
}

/**
 * The number that answered an expectation, in the row's own units.
 *
 * An iteration's rate is a fraction with an interval; the expectation is in percent, so this is the
 * one conversion between the two and it happens here rather than at each call site. A null rate is
 * not zero: nothing has scored this iteration, and the row says that instead.
 */
export function observedFor(iteration: Iteration | null): ObservedResult | null {
  if (iteration === null || iteration.rate === null) return null;
  const { value, low, high } = iteration.rate;
  return {
    attemptId: String(iteration.attemptId),
    rate: Number((value * 100).toFixed(1)),
    low: Number((low * 100).toFixed(1)),
    high: Number((high * 100).toFixed(1)),
  };
}

/** `401, 402, 588` in, episode ids out. An empty field is no episodes, not episode zero. */
export function parseEpisodes(text: string): number[] {
  return text
    .split(/[\s,]+/)
    .filter((piece) => piece.trim().length > 0)
    .map((piece) => Number(piece.trim()))
    .filter((value) => Number.isInteger(value) && value >= 0);
}

/**
 * The whole answer for one entry: the entry check, and the comparison when there is an
 * observation to compare. Both come from the shared module, so the box and the row can
 * never disagree about which interval the person meant.
 */
export function answerFor(input: {
  entry: EntryInput;
  referenceEpisodes: readonly number[];
  observed?: ObservedResult | null;
  state?: AttemptState;
  /** When the expectation was written. Defaults to the clock, so an entry is never overdue on arrival. */
  writtenAtMs?: number;
  nowMs?: number;
}): ExpectationAnswer {
  const refusal = validateExpectation(input.entry, input.referenceEpisodes);
  if (refusal !== null) {
    // A refused expectation is not compared: it never became a prediction.
    return { refusal, comparison: null, referenceEpisodes: [...input.referenceEpisodes] };
  }

  const expectation = {
    attemptId: input.entry.attemptId,
    expectedRate: input.entry.expectedRate,
    tolerancePoints: input.entry.tolerancePoints,
    episodes: input.entry.episodes,
    writtenAt: new Date(input.writtenAtMs ?? input.nowMs ?? Date.now()).toISOString(),
    ...(input.entry.note === undefined ? {} : { note: input.entry.note }),
  };

  return {
    refusal: null,
    comparison: compareExpectation(
      expectation,
      input.observed ?? null,
      input.state ?? 'running',
      input.nowMs,
    ),
    referenceEpisodes: [...input.referenceEpisodes],
  };
}

/**
 * A confident miss is the most valuable row on the screen, so it is amber: the result
 * landed outside the band the person said they would accept, and nothing about it is
 * waiting on a timer.
 */
export function isConfidentMiss(comparison: ExpectationComparison | null): boolean {
  return comparison !== null && (comparison.kind === 'above' || comparison.kind === 'below');
}

/** What the row says a person still owes, or null when they owe nothing. */
export function rowAsk(comparison: ExpectationComparison | null): string | null {
  if (comparison === null) {
    return null;
  }
  if (comparison.kind === 'unconfirmed') {
    return 'this iteration cannot be accepted until the run returns, or until you close it with a reason';
  }
  if (comparison.kind === 'abandoned') {
    return 'this expectation rests as a recorded debt: it was closed without a result';
  }
  return null;
}
