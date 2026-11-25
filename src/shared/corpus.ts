/**
 * The corpus: every attempt this machine has recorded, as rows that can be asked questions.
 *
 * An engineer's memory of a project is an index they keep in their head and lose when the laptop
 * changes. This is that index written down: one row per attempt, from the book this application
 * launched and from the lab folders it read, with the four fields people actually search by —
 * dataset, config, checkpoint, outcome — and the takes behind each one, so a row leads somewhere
 * rather than being a line that ends.
 *
 * Two rules decide what a row says when it cannot say something:
 *
 * - **An attempt with no outcome says so in words.** A row that never ended is `unknown` with the
 *   reason, never `exited` because the folder looks quiet.
 * - **A count that cannot be computed states its absence.** A row whose takes folder is gone
 *   carries the sentence, not a zero; a zero is a claim that the run produced nothing and a
 *   missing folder is a fact about a disk.
 *
 * Nothing here ranks by similarity yet. The spec's ranking is over a normalised change vector and
 * an FTS index; this slice is the table those will read, and the filter is a substring match it
 * says out loud.
 */
import type { RigRecord } from './rig.ts';
import type { Estimate } from './stats.ts';

export type CorpusSource = 'book' | 'fossil';

/** One attempt, whichever record it came from. */
export interface CorpusRow {
  /** `413` for an attempt this application launched, `#412` for a lab folder. */
  readonly id: string;
  readonly source: CorpusSource;
  /** `this machine`, a service's name, or `lab` for a folder read from disk. */
  readonly service: string;
  /** An attempt state, or `evaluated` / `unevaluated` for a lab attempt. */
  readonly state: string;
  readonly dataset: string | null;
  /** The policy or the config file's name, whatever the record names: what a person reads. */
  readonly config: string | null;
  /** The same file by full path, so two attempts can be composed and compared. */
  readonly configFile: string | null;
  readonly checkpoint: string | null;
  /** When the record says it happened, in ISO form, or null when the record cannot say. */
  readonly recordedAt: string | null;
  /** What the record says about the outcome, in words, when the state is not the whole story. */
  readonly note: string | null;
  /** How many takes are behind it, or null when there is no folder to read. */
  readonly takes: number | null;
  /** Why there is no take count, in the sentence a person reads. */
  readonly takesAbsence: string | null;
  /** How many evaluations scored this attempt, which is zero for most. */
  readonly evaluations: number;
  /** The machine the attempt ran on, when a rig file exists for it. */
  readonly rig: RigRecord | null;
  /** Why there is no rig, in the sentence a person reads. */
  readonly rigAbsence: string | null;
  /** The rate over those evaluations, with its interval, or null when nothing scored. */
  readonly rate: Estimate | null;
}

export interface CorpusQuery {
  /** Free text over the id, the config, the dataset, the checkpoint and the note. */
  readonly text?: string;
  readonly dataset?: string;
  readonly config?: string;
  readonly checkpoint?: string;
  readonly outcome?: string;
}

const matches = (value: string | null, wanted: string | undefined): boolean => {
  if (wanted === undefined || wanted.trim() === '') return true;
  return value !== null && value.toLowerCase().includes(wanted.trim().toLowerCase());
};

/**
 * The rows that answer a query, in the order they were read.
 *
 * A filter on a field the row does not have excludes it: an attempt whose checkpoint is unknown
 * is not an answer to "which attempts used this checkpoint", because a null is not a match.
 */
export function filterCorpus(rows: readonly CorpusRow[], query: CorpusQuery): readonly CorpusRow[] {
  const text = (query.text ?? '').trim().toLowerCase();
  return rows.filter((row) => {
    if (!matches(row.dataset, query.dataset)) return false;
    if (!matches(row.config, query.config)) return false;
    if (!matches(row.checkpoint, query.checkpoint)) return false;
    if (query.outcome !== undefined && query.outcome.trim() !== '' && row.state !== query.outcome) return false;
    if (text === '') return true;
    return [row.id, row.dataset, row.config, row.checkpoint, row.state, row.note, row.service]
      .filter((value): value is string => value !== null)
      .some((value) => value.toLowerCase().includes(text));
  });
}

/** The distinct values of a field, for a filter a person picks from rather than types. */
export function valuesOf(rows: readonly CorpusRow[], field: 'dataset' | 'config' | 'checkpoint' | 'state'): readonly string[] {
  const seen = new Set<string>();
  for (const row of rows) {
    const value = row[field];
    if (value !== null) seen.add(value);
  }
  return [...seen].sort((left, right) => left.localeCompare(right));
}

export interface CorpusSummary {
  /** Rows read, before any filter. */
  readonly total: number;
  /** Rows the query answered with. */
  readonly shown: number;
  /** How many rows fall into each state, over the rows that were read. */
  readonly byState: Readonly<Record<string, number>>;
  /** How many rows could not say how many takes they have. */
  readonly withoutTakes: number;
  /** One line: what the corpus holds, and what it cannot say. */
  readonly sentence: string;
}

/**
 * The line above the list.
 *
 * It leads with the count that was read rather than the count that was filtered, because a person
 * reading `2 attempts` after a filter needs to know whether the folder holds two or two hundred.
 * The rows that cannot say how many takes they have are counted separately and printed: an absence
 * folded into a total is the same class of lie as a zero.
 */
export function corpusSummary(rows: readonly CorpusRow[], query: CorpusQuery = {}): CorpusSummary {
  const shown = filterCorpus(rows, query).length;
  const byState: Record<string, number> = {};
  for (const row of rows) byState[row.state] = (byState[row.state] ?? 0) + 1;
  const withoutTakes = rows.filter((row) => row.takes === null).length;

  const states = Object.entries(byState)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([state, count]) => `${count} ${state}`)
    .join(' \u00b7 ');

  // A corpus with nothing in it is a fact, and "0 attempts" is a number where a sentence is
  // clearer: nothing has been recorded yet.
  if (rows.length === 0) {
    return { total: 0, shown: 0, byState: {}, withoutTakes: 0, sentence: 'nothing is recorded yet' };
  }

  const parts = [`${rows.length} ${rows.length === 1 ? 'attempt' : 'attempts'}`];
  if (states !== '') parts.push(states);
  if (rows.length !== shown) parts.push(`${shown} shown`);
  if (withoutTakes > 0) parts.push(`${withoutTakes} ${withoutTakes === 1 ? 'row does' : 'rows do'} not say how many takes`);
  return { total: rows.length, shown, byState, withoutTakes, sentence: parts.join(' \u00b7 ') };
}

/**
 * What a row says when the query matches nothing.
 *
 * The specification's own example, kept because the count in it is what makes the sentence worth
 * reading: an empty result that names how much was searched is a fact, and one that says "no
 * results" is a shrug.
 */
export function emptyCorpusSentence(rows: readonly CorpusRow[], query: CorpusQuery): string {
  const what = (query.text ?? '').trim();
  const field = query.checkpoint ?? query.dataset ?? query.config ?? query.outcome ?? '';
  const asked = what !== '' ? what : field;
  return asked === ''
    ? `nothing is recorded yet`
    : `nothing in ${rows.length} ${rows.length === 1 ? 'attempt' : 'attempts'} mentions ${JSON.stringify(asked)}`;
}
