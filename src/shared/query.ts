/**
 * The discriminating query, as a person states it: a column, a comparator and a number.
 *
 * The condition used to be a phrase and a variable name with nothing behind it, so a surface could
 * *describe* a filter and no build could score one. This is the grammar that closes that: every
 * condition compiles to a comparison over a column the dataset actually holds, and the same
 * comparison is applied to every episode's own measurement — so the subset the bar counts is the
 * subset the sentence names.
 *
 * Two rules live here rather than in a surface. A column the dataset does not have is **refused by
 * name**, because a filter over a column nobody measured answers zero for a reason that is not the
 * data's. And a boolean that is unknown stays unknown: an episode whose column could not be read,
 * or whose outcome nobody recorded, is `null` and never `false`, because a failure count built from
 * absences is a claim the corpus cannot support.
 */
import type { Condition, CorpusRow } from './discriminate.ts';

export type QueryColumn = 'episode_length' | 'action.magnitude';

export type Comparator = '>' | '>=' | '<' | '<=';

export interface QueryColumnSpec {
  readonly column: QueryColumn;
  /** The field in the dataset, in the words a person reads. */
  readonly label: string;
  /** How the per-episode number is arrived at, when it is not a field the episode carries. */
  readonly measure: 'episode-length' | 'mean-abs';
  /** The parquet column a per-frame measurement reads, when `measure` is not a length. */
  readonly field?: string;
  /** The sentence fragment, with the number left to the draft. */
  readonly phrase: (comparator: Comparator, value: number) => string;
}

const SIMPLE: Record<Comparator, string> = {
  '>': 'more than',
  '>=': 'at least',
  '<': 'fewer than',
  '<=': 'no more than',
};

export const QUERY_COLUMNS: readonly QueryColumnSpec[] = [
  {
    column: 'episode_length',
    label: 'episode length, in frames',
    measure: 'episode-length',
    phrase: (comparator, value) => `the episode runs ${SIMPLE[comparator]} ${value} frames`,
  },
  {
    column: 'action.magnitude',
    label: 'mean action magnitude',
    measure: 'mean-abs',
    field: 'action',
    phrase: (comparator, value) =>
      `the mean absolute action over the episode is ${SIMPLE[comparator]} ${value}`,
  },
];

export const COMPARATORS: readonly Comparator[] = ['>', '>=', '<', '<='];

/** A draft: the fields a person types, every number still a string. */
export interface QueryDraft {
  readonly column: QueryColumn;
  readonly comparator: Comparator;
  readonly value: string;
}

export const EMPTY_QUERY: QueryDraft = { column: 'episode_length', comparator: '>', value: '' };

/** Why this draft is not a query, or null when it is. */
export function queryRefusal(draft: QueryDraft): string | null {
  const spec = QUERY_COLUMNS.find((one) => one.column === draft.column);
  if (spec === undefined) {
    return `there is no measured column called ${JSON.stringify(draft.column)}, so this filter would be evaluated against nothing`;
  }
  const value = Number(draft.value.trim());
  if (draft.value.trim() === '' || !Number.isFinite(value)) {
    return `the number says ${JSON.stringify(draft.value)}, and a condition compares a measured column against a number: without one there is nothing to compare`;
  }
  return null;
}

/** The threshold a draft names, or null when it names none. */
export function thresholdOf(draft: QueryDraft): number | null {
  const value = Number(draft.value.trim());
  return draft.value.trim() === '' || !Number.isFinite(value) ? null : value;
}

/** Whether one episode's measurement satisfies the draft. Only call it on a draft that passed. */
export function satisfies(draft: QueryDraft, value: number): boolean {
  const threshold = thresholdOf(draft);
  if (threshold === null) return false;
  switch (draft.comparator) {
    case '>':
      return value > threshold;
    case '>=':
      return value >= threshold;
    case '<':
      return value < threshold;
    case '<=':
      return value <= threshold;
  }
}

/** The condition the bar prints and compiles: the column, the comparison and what it means. */
export function conditionOf(draft: QueryDraft): Condition {
  const spec = QUERY_COLUMNS.find((one) => one.column === draft.column);
  const threshold = thresholdOf(draft);
  if (spec === undefined || threshold === null) {
    return { variable: draft.column, phrase: 'a condition this build cannot evaluate' };
  }
  return {
    variable: `${draft.column} ${draft.comparator} ${threshold}`,
    phrase: spec.phrase(draft.comparator, threshold),
  };
}

export interface Measurement {
  readonly episode: number;
  /** The column's value for this episode, or null when nothing could measure it. */
  readonly value: number | null;
}

/**
 * The corpus rows a query produces, from the measurements and the outcomes.
 *
 * `outcomes` is by episode and is `null` for an episode whose outcome nobody recorded. Both halves
 * of a row can be unknown, and neither unknown is ever written as `false`.
 */
export function rowsFor(
  measurements: readonly Measurement[],
  outcomes: ReadonlyMap<number, boolean | null>,
  draft: QueryDraft,
): CorpusRow[] {
  return measurements.map((measurement) => ({
    episode: measurement.episode,
    matched: measurement.value === null ? null : satisfies(draft, measurement.value),
    failed: outcomes.get(measurement.episode) ?? null,
  }));
}

/** `episode_length > 200`: the condition as a predicate anyone can read. */
export function queryLine(draft: QueryDraft): string {
  const threshold = thresholdOf(draft);
  return threshold === null ? `${draft.column} ${draft.comparator} ?` : `${draft.column} ${draft.comparator} ${threshold}`;
}
