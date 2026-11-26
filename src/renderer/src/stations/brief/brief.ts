/**
 * The brief's arithmetic and its vocabulary, with no DOM in it.
 *
 * A brief is three questions in the order a person would lose money getting them
 * wrong, and every number in it carries the design it was measured with. Two
 * things live here because nothing else may own them: the interval, computed
 * from the successes and trials the fossils carry rather than taken from any
 * file's own summary, and the sentence that relates two evaluations to one
 * another, which is the only line in the product that tells an engineer their two
 * percentages are the same measurement twice.
 */
import type { FossilEvaluation, FossilIndexView } from '../../../../shared/fossil';
import { renderEstimate, wilson as wilsonEstimate, type Estimate } from '../../../../shared/stats';

export interface Interval {
  /** Percent. */
  readonly low: number;
  readonly high: number;
}

/** `65.4% [61.1, 69.4]`, the percentage subordinate to its interval. */
export function percent(evaluation: FossilEvaluation): string {
  return `${evaluation.rate.toFixed(1)}%`;
}

/**
 * The interval, computed in the shared statistics module rather than here, so the
 * brief cannot drift from the number the rest of the product prints.
 */
export function intervalOf(evaluation: FossilEvaluation): Estimate | null {
  return wilsonEstimate(evaluation.successes, evaluation.rollouts);
}

/** The evaluation as the shared formatter prints it, method name included. */
export function estimateOf(evaluation: FossilEvaluation): string | null {
  const estimate = intervalOf(evaluation);
  return estimate === null ? null : renderEstimate(estimate);
}

export function seedRange(evaluation: FossilEvaluation): string | null {
  if (evaluation.seedMin === null || evaluation.seedMax === null) {
    return null;
  }
  return evaluation.seedMin === evaluation.seedMax
    ? String(evaluation.seedMin)
    : `${evaluation.seedMin}-${evaluation.seedMax}`;
}

/**
 * The design a number was measured under, in the order it stops being usable:
 * the interval first, then how many rollouts, then which seeds, then whether the
 * seeds are contiguous.
 */
export function design(evaluation: FossilEvaluation): string {
  const parts = [`n=${evaluation.rollouts}`];
  const seeds = seedRange(evaluation);
  parts.push(seeds === null ? 'no seeds named' : `seeds ${seeds}`);
  if (!evaluation.seedsContiguous && evaluation.rollouts > 1) {
    parts.push('seeds not contiguous');
  }
  return parts.join(' \u00b7 ');
}

export interface EvaluationLine {
  readonly rate: string;
  readonly interval: string | null;
  readonly design: string;
  readonly sentence: string;
}

/**
 * A rate, its interval, the method that produced the interval, and the design it
 * was measured under, in that order and on one line.
 *
 * The method is not optional: a number that leaves this surface without the name
 * of what computed it can be pasted into a message where nobody can check it, and
 * the shared formatter exists to refuse exactly that.
 */
export function evaluationLine(evaluation: FossilEvaluation): EvaluationLine {
  const estimate = intervalOf(evaluation);
  const range =
    estimate === null ? null : `[${(estimate.low * 100).toFixed(1)}, ${(estimate.high * 100).toFixed(1)}]`;
  return {
    rate: percent(evaluation),
    interval: range,
    design: design(evaluation),
    sentence:
      estimate === null
        ? `${percent(evaluation)} over ${design(evaluation)}`
        : `${renderEstimate(estimate)} \u00b7 ${design(evaluation)}`,
  };
}

/** Two intervals overlap when neither ends before the other starts. */
export function overlaps(a: Estimate, b: Estimate): boolean {
  return a.low <= b.high && b.low <= a.high;
}

/** How many percentage points two intervals share, which is what makes a difference undecidable. */
export function overlapPoints(a: Estimate, b: Estimate): number {
  const low = Math.max(a.low, b.low);
  const high = Math.min(a.high, b.high);
  return Number((Math.max(0, high - low) * 100).toFixed(1));
}

export interface PrefixPair {
  /** The evaluation that covers the whole range. */
  readonly whole: FossilEvaluation;
  /** The evaluation that is the first slice of it. */
  readonly slice: FossilEvaluation;
}

/**
 * Two evaluations of one seed range where one is the opening slice of the other,
 * which is the case that makes two published percentages the same measurement.
 *
 * Found rather than assumed: the slice must start where the whole starts, its
 * seed range must be a contiguous prefix, and its count must be the number of
 * seeds it claims. Two files that merely overlap are not a prefix and do not
 * qualify.
 */
export function findPrefixPair(evaluations: readonly FossilEvaluation[]): PrefixPair | null {
  const usable = evaluations.filter(
    (evaluation) =>
      evaluation.seedMin !== null &&
      evaluation.seedMax !== null &&
      evaluation.seedsContiguous &&
      evaluation.rollouts > 1,
  );
  let best: PrefixPair | null = null;
  for (const whole of usable) {
    for (const slice of usable) {
      if (whole.id === slice.id) continue;
      if (whole.rollouts <= slice.rollouts) continue;
      if (slice.seedMin === null || whole.seedMin === null || slice.seedMin !== whole.seedMin) continue;
      if (slice.seedMax === null || whole.seedMax === null || slice.seedMax > whole.seedMax) continue;
      if (slice.seedMax - slice.seedMin + 1 !== slice.rollouts) continue;
      if (best === null || slice.rollouts > best.slice.rollouts) {
        best = { whole, slice };
      }
    }
  }
  return best;
}

/**
 * The pair the window is comparing, anchored on the iteration in view.
 *
 * The question the brief and the comparison both answer is "did this get worse", and "this" is
 * the selected iteration: a person who picks `#412` and reads a sentence about two other runs has
 * been shown arithmetic about an experiment they were not looking at. So the slice is taken from
 * the selected iteration's own evaluations when one of them forms a prefix pair, and the folder's
 * pair is used only when it does not, with `scoped` saying which happened so the surface can print
 * the difference rather than implying the pair is about the iteration.
 */
export function pairFor(
  evaluations: readonly FossilEvaluation[],
  iteration: { readonly evaluations: readonly number[] } | null,
): { readonly pair: PrefixPair | null; readonly scoped: boolean } {
  if (iteration !== null) {
    const own = new Set(iteration.evaluations);
    const pairs: PrefixPair[] = [];
    for (const whole of evaluations) {
      for (const slice of evaluations) {
        if (own.has(slice.id) && isPrefixOf(whole, slice)) pairs.push({ whole, slice });
      }
    }
    const best = pairs.sort((left, right) => right.slice.rollouts - left.slice.rollouts)[0];
    if (best !== undefined) return { pair: best, scoped: true };
  }
  return { pair: findPrefixPair(evaluations), scoped: false };
}

/** Whether `slice` is the opening prefix of `whole`, by the same rule `findPrefixPair` applies. */
function isPrefixOf(whole: FossilEvaluation, slice: FossilEvaluation): boolean {
  if (whole.rollouts <= slice.rollouts) return false;
  if (slice.seedMin === null || whole.seedMin === null || slice.seedMin !== whole.seedMin) return false;
  if (slice.seedMax === null || whole.seedMax === null || slice.seedMax > whole.seedMax) return false;
  return slice.seedMax - slice.seedMin + 1 === slice.rollouts;
}

/**
 * The line that carries the brief, computed from the two evaluations and never
 * templated. It names both prefixes and the count that relates them, and it says
 * what the files do not carry: an evaluation row holds counts and a seed range,
 * so the prefix is a fact about the seeds and the checkpoint is not a fact these
 * files state.
 */
export function prefixSentence(pair: PrefixPair): string {
  const wholeSeeds = seedRange(pair.whole) ?? 'an unnamed range';
  const sliceSeeds = seedRange(pair.slice) ?? 'an unnamed range';
  return [
    `these are the same ${pair.whole.rollouts} seeds, ${wholeSeeds} and ${sliceSeeds}`,
    `the second is the first ${pair.slice.rollouts} of them`,
    'nothing in either file names the checkpoint, so this is a prefix claim and not a checkpoint claim',
  ].join(' \u00b7 ');
}

/** What the brief says when the two evaluations it has do not relate at all. */
export function noPairSentence(evaluations: readonly FossilEvaluation[]): string {
  if (evaluations.length === 0) {
    return 'nothing has been evaluated in this folder';
  }
  if (evaluations.length === 1) {
    return 'one evaluation so far, so there is nothing to compare it with';
  }
  const unnamed = evaluations.filter((evaluation) => seedRange(evaluation) === null).length;
  if (unnamed > 0) {
    return `${unnamed} of ${evaluations.length} evaluations name no seed range, so nothing can be said about whether they share one`;
  }
  return 'no two evaluations share a starting seed, so no pair of them is one prefix of the other';
}

export type BriefRowKind = 'finished' | 'changed' | 'verdict';

export interface BriefRow {
  readonly kind: BriefRowKind;
  /** What the row is about, in the engineer's words. */
  readonly subject: string;
  /** The number, or what stands in for it when there is none. */
  readonly line: string;
  /** The design the number was measured under. */
  readonly design: string;
  /** Where Enter goes, when there is somewhere for it to go. */
  readonly opens: string | null;
  /** Higher is more expensive to get wrong. Drives the order within a section. */
  readonly cost: number;
}

export interface BriefCounters {
  readonly attempts: number;
  readonly evaluations: number;
  readonly rollouts: number;
  readonly claims: number;
  readonly flagged: number;
  readonly lastIngest: string | null;
}

const MINUTE = 60_000;

/** `4m ago`, or nothing when the index carries no readable file time. */
export function ago(ms: number | null, nowMs: number): string | null {
  if (ms === null || !Number.isFinite(ms)) {
    return null;
  }
  const delta = Math.max(0, nowMs - ms);
  if (delta < MINUTE) return 'just now';
  if (delta < 60 * MINUTE) return `${Math.round(delta / MINUTE)}m ago`;
  if (delta < 24 * 60 * MINUTE) return `${Math.round(delta / (60 * MINUTE))}h ago`;
  return `${Math.round(delta / (24 * 60 * MINUTE))}d ago`;
}

export function countersOf(index: FossilIndexView, nowMs: number): BriefCounters {
  const times = index.files
    .filter((file) => file.status !== 'unreadable')
    .map((file) => file.mtimeMs)
    .filter((ms) => Number.isFinite(ms));
  const newest = times.length === 0 ? null : Math.max(...times);
  return {
    attempts: index.totals.attempts,
    evaluations: index.totals.evaluations,
    rollouts: index.totals.rollouts,
    claims: 0,
    flagged: 0,
    lastIngest: ago(newest, nowMs),
  };
}

/** `1,204 episodes · 6 attempts · 11 evals · 0 claims · last ingest 4m ago` */
export function counterLine(counters: BriefCounters, episodes: number | null): string {
  const format = new Intl.NumberFormat('en-US');
  const parts: string[] = [];
  if (episodes !== null) parts.push(`${format.format(episodes)} episodes`);
  if (counters.flagged > 0) parts.push(`${counters.flagged} flagged`);
  parts.push(`${counters.attempts} ${counters.attempts === 1 ? 'attempt' : 'attempts'}`);
  parts.push(`${counters.evaluations} ${counters.evaluations === 1 ? 'eval' : 'evals'}`);
  parts.push(`${counters.claims} claims`);
  if (counters.lastIngest !== null) parts.push(`last ingest ${counters.lastIngest}`);
  return parts.join(' \u00b7 ');
}

function stampOf(index: FossilIndexView, evaluation: FossilEvaluation): string {
  const attempt = index.attempts.find((candidate) => candidate.id === evaluation.attemptId);
  return attempt?.stamp ?? attempt?.job ?? evaluation.file;
}

/**
 * The three questions, in the order a person would lose money getting them
 * wrong, and within each the row whose answer costs the most to get wrong first.
 *
 * A pair of evaluations that cannot be told apart is the most expensive thing in
 * the folder, because acting on the difference costs a day. An evaluation whose
 * seed range is missing is next, because nothing downstream can be paired. A
 * single number is the cheapest, because it is not yet a decision.
 */
export function briefRows(index: FossilIndexView, prefix: PrefixPair | null): BriefRow[] {
  const evaluations = [...index.evaluations].sort((a, b) => b.rate * b.rollouts - a.rate * a.rollouts);
  const rows: BriefRow[] = [];

  for (const evaluation of index.evaluations) {
    rows.push({
      kind: 'finished',
      subject: `eval ${stampOf(index, evaluation)}`,
      line: evaluationLine(evaluation).sentence,
      design: 'read',
      opens: 'the comparison',
      cost: 10,
    });
  }

  if (prefix !== null) {
    const whole = intervalOf(prefix.whole);
    const slice = intervalOf(prefix.slice);
    const shared = whole !== null && slice !== null ? overlapPoints(whole, slice) : 0;
    rows.push({
      kind: 'changed',
      subject: `eval ${stampOf(index, prefix.slice)} against eval ${stampOf(index, prefix.whole)}`,
      // Both rates are Wilson estimates, so the method is named once on the line
      // that puts them against each other.
      line: `${prefix.slice.rate.toFixed(1)}% against ${prefix.whole.rate.toFixed(1)}% \u00b7 wilson-score \u00b7 ${shared.toFixed(1)} points shared`,
      design: prefixSentence(prefix),
      opens: 'the comparison',
      cost: 100,
    });
  } else {
    rows.push({
      kind: 'changed',
      subject: 'what changed',
      line: noPairSentence(index.evaluations),
      design: 'no comparison to make',
      opens: null,
      cost: 60,
    });
  }

  for (const evaluation of evaluations) {
    if (seedRange(evaluation) === null) {
      rows.push({
        kind: 'verdict',
        subject: `eval ${stampOf(index, evaluation)}`,
        line: 'names no seed range, so nothing it found can be paired',
        design: 'needs a human verdict',
        opens: null,
        cost: 80,
      });
    }
  }

  return rows;
}
