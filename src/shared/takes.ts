/**
 * The take table, and the questions a person asks it (spec 2.7).
 *
 * Every session is a row; the columns are the ones a dataset can actually answer for, read
 * from its own parquet rather than from a description of it. The question is a structured
 * query — columns, filters, an order and a limit — rather than SQL, because this build has no
 * SQL engine over parquet and a query surface that accepted `SELECT` and silently ran
 * something else would be the lie the audit exists to refuse. What the smaller version keeps
 * is the part that matters: a person can ask *every take where the gripper stalled and the task
 * was stack the blocks*, get rows, and save that question for the next time.
 *
 * Two rules decide what a cell says:
 *
 * - **A column the dataset cannot answer is null, never zero.** A folder with no
 *   `observation.state` has no joint reading, and a false there would be a claim that the arm
 *   moved.
 * - **A filter that names a column this build does not have is refused with the column's
 *   name.** A query that quietly drops a clause is a different question than the one asked.
 */
import type { Estimate } from './stats.ts';

export type TakeColumnName =
  | 'take_id'
  | 'task'
  | 'frames'
  | 'seconds'
  | 'stalled'
  | 'max_joint_margin'
  | 'verdict'
  | 'worst_frame';

export type TakeColumnKind = 'number' | 'text' | 'boolean';

export interface TakeColumn {
  readonly name: TakeColumnName;
  /** What the column is called in a sentence, which is how a person builds one. */
  readonly label: string;
  readonly kind: TakeColumnKind;
  /** The definition, because a column nobody can define is a column nobody can trust. */
  readonly description: string;
}

/**
 * The table's own schema.
 *
 * `max_joint_margin` is the largest absolute joint reading in the episode, not a distance to a
 * limit: LeRobot's `meta/episodes` carries per-episode statistics for some exports and not
 * others, and a margin computed against a limit this reader does not have would be invented.
 * `stalled` is every joint frozen at once, which is the audit's own stall and the only reading
 * that means what a person means by it: on libero the gripper alone is parked for most of every
 * take, so a column over that channel alone is true of the whole folder and tells nobody
 * anything.
 */
export const TAKE_COLUMNS: readonly TakeColumn[] = [
  { name: 'take_id', label: 'take', kind: 'number', description: 'the episode index in this dataset' },
  { name: 'task', label: 'task', kind: 'text', description: 'the instruction the episode was recorded under' },
  { name: 'frames', label: 'frames', kind: 'number', description: 'how many frames the take holds' },
  { name: 'seconds', label: 'seconds', kind: 'number', description: 'frames over the dataset fps' },
  {
    name: 'stalled',
    label: 'stalled',
    kind: 'boolean',
    description: 'no joint moved for three frames or more: the arm was frozen while the take went on',
  },
  {
    name: 'max_joint_margin',
    label: 'max joint',
    kind: 'number',
    description: 'the largest absolute joint reading in the episode',
  },
  {
    name: 'verdict',
    label: 'verdict',
    kind: 'text',
    description: 'the judgement in force on the take: pass, fail, warn, unknown, or none',
  },
  {
    name: 'worst_frame',
    label: 'worst frame',
    kind: 'number',
    description: 'the first frame of the longest stall, when there is one',
  },
];

export function takeColumn(name: string): TakeColumn | null {
  return TAKE_COLUMNS.find((column) => column.name === name) ?? null;
}

/** One take, as the query reads it. Every column is present; an unanswerable one is null. */
export interface TakeRow {
  readonly take_id: number;
  readonly task: string | null;
  readonly frames: number;
  readonly seconds: number;
  readonly stalled: boolean | null;
  readonly max_joint_margin: number | null;
  readonly verdict: string;
  readonly worst_frame: number | null;
}

/**
 * The table as the main process read it, with how much of the dataset it covers.
 *
 * `complete` is not decoration: a query over 500 of 1,693 takes is a query over a sample, and
 * a surface that printed the rows without the count would let a person believe they had asked
 * the whole corpus.
 */
export interface TakeTable {
  readonly root: string;
  readonly rows: readonly TakeRow[];
  readonly read: number;
  readonly total: number;
  readonly complete: boolean;
  readonly frames: number;
  readonly elapsedMs: number;
  /** Why no table could be read, in the sentence a person reads. Null when the read succeeded. */
  readonly absence: string | null;
  /** The dataset's mean rate, when takes carry a judgement. Null when nobody judged any. */
  readonly keptRate: Estimate | null;
}

export type TakeOp = '=' | '!=' | '>' | '>=' | '<' | '<=' | 'contains';

export const TAKE_OPS: readonly TakeOp[] = ['=', '!=', '>', '>=', '<', '<=', 'contains'];

export interface TakeFilter {
  readonly column: TakeColumnName;
  readonly op: TakeOp;
  /** Kept as text so the surface can hold a half typed number without inventing one. */
  readonly value: string;
}

export interface TakeQuery {
  readonly select: readonly TakeColumnName[];
  readonly where: readonly TakeFilter[];
  readonly order: 'asc' | 'desc';
  readonly limit: number;
}

export const DEFAULT_TAKE_SELECT: readonly TakeColumnName[] = ['take_id', 'task', 'frames', 'stalled', 'max_joint_margin', 'verdict'];

export const TAKE_LIMIT = 200;

export function defaultTakeQuery(): TakeQuery {
  return { select: DEFAULT_TAKE_SELECT, where: [], order: 'asc', limit: TAKE_LIMIT };
}

/** Ops that make sense for a column, so the surface offers no comparison that cannot run. */
export function opsFor(column: TakeColumnName): readonly TakeOp[] {
  const kind = takeColumn(column)?.kind ?? 'text';
  if (kind === 'number') return ['=', '!=', '>', '>=', '<', '<='];
  if (kind === 'boolean') return ['=', '!='];
  return ['=', '!=', 'contains'];
}

export interface TakeQueryResult {
  readonly rows: readonly TakeRow[];
  /** How many rows the filters matched, before the limit. */
  readonly matched: number;
  /** Why the query could not run, naming the field that failed. Null when it ran. */
  readonly refusal: string | null;
}

function cell(row: TakeRow, column: TakeColumnName): string | number | boolean | null {
  return row[column];
}

function matchOne(row: TakeRow, filter: TakeFilter): boolean {
  const column = takeColumn(filter.column);
  if (column === null) return false;
  const value = cell(row, filter.column);
  if (value === null) return false;
  if (column.kind === 'boolean') {
    const wanted = filter.value.trim().toLowerCase();
    if (wanted !== 'true' && wanted !== 'false') return false;
    const equal = value === (wanted === 'true');
    return filter.op === '!=' ? !equal : equal;
  }
  if (column.kind === 'number') {
    const wanted = Number(filter.value);
    if (!Number.isFinite(wanted)) return false;
    const actual = Number(value);
    switch (filter.op) {
      case '=':
        return actual === wanted;
      case '!=':
        return actual !== wanted;
      case '>':
        return actual > wanted;
      case '>=':
        return actual >= wanted;
      case '<':
        return actual < wanted;
      case '<=':
        return actual <= wanted;
      default:
        return false;
    }
  }
  const text = String(value);
  const wanted = filter.value;
  if (filter.op === 'contains') return text.toLowerCase().includes(wanted.toLowerCase());
  if (filter.op === '!=') return text !== wanted;
  return text === wanted;
}

/**
 * Runs the query over a table that was read.
 *
 * The refusal names the field rather than the row: a filter on a column this build does not
 * carry, an operator its kind cannot take, or a value that is not of its kind. A query with a
 * broken clause runs nothing at all, because the answer to a different question is worse than
 * no answer.
 */
export function runTakeQuery(rows: readonly TakeRow[], query: TakeQuery): TakeQueryResult {
  for (const filter of query.where) {
    const column = takeColumn(filter.column);
    if (column === null) {
      return { rows: [], matched: 0, refusal: `there is no column called "${String(filter.column)}" in the take table` };
    }
    if (!opsFor(filter.column).includes(filter.op)) {
      return {
        rows: [],
        matched: 0,
        refusal: `"${filter.op}" cannot be asked of ${column.label}, which is ${column.kind}`,
      };
    }
    if (column.kind === 'number' && !Number.isFinite(Number(filter.value))) {
      return { rows: [], matched: 0, refusal: `${column.label} is a number, and "${filter.value}" is not one` };
    }
    if (column.kind === 'boolean' && !['true', 'false'].includes(filter.value.trim().toLowerCase())) {
      return { rows: [], matched: 0, refusal: `${column.label} is true or false, and "${filter.value}" is neither` };
    }
  }

  const matched = rows.filter((row) => query.where.every((filter) => matchOne(row, filter)));
  const ordered =
    query.order === 'asc' ? matched : [...matched].reverse();
  return { rows: ordered.slice(0, Math.max(0, query.limit)), matched: matched.length, refusal: null };
}

/** The question in words: `stalled is true · task contains "stack"`. */
export function querySentence(query: TakeQuery): string {
  if (query.where.length === 0) return 'every take';
  return query.where
    .map((filter) => {
      const column = takeColumn(filter.column);
      const label = column?.label ?? String(filter.column);
      if (filter.op === 'contains') return `${label} contains "${filter.value}"`;
      if (column?.kind === 'boolean') return `${label} is ${filter.value.trim().toLowerCase()}`;
      return `${label} ${filter.op} ${filter.value}`;
    })
    .join(' and ');
}

/**
 * The question as a name, for the chip a person saves.
 *
 * A name is the question written short, so two chips are distinguishable without opening
 * either. Nothing is truncated into ambiguity: a long question keeps its own words and the
 * chip carries the whole one as its title.
 */
export function chipName(query: TakeQuery): string {
  if (query.where.length === 0) return 'every take';
  const parts = query.where.map((filter) => {
    const column = takeColumn(filter.column);
    const label = column?.label ?? String(filter.column);
    if (column?.kind === 'boolean') return `${label} ${filter.value.trim().toLowerCase() === 'true' ? '' : 'not '}`.trim();
    if (filter.op === 'contains') return `${label} ${filter.value}`;
    return `${label} ${filter.op} ${filter.value}`;
  });
  return parts.join(' · ');
}

/** A saved question. The id is stable for the chip, not for the question. */
export interface TakeChip {
  readonly id: string;
  readonly name: string;
  readonly query: TakeQuery;
  readonly savedAt: string;
}

/** The chip a person asked to save: a name, and the question as it stood. */
export interface TakeChipRequest {
  readonly name: string;
  readonly query: TakeQuery;
}

/**
 * One query, as the panel holds it: the whole query plus the row it is editing, and the way
 * back to the default. Kept here so both the panel and its test build a filter the same way.
 */
export function addFilter(query: TakeQuery, column: TakeColumnName): TakeQuery {
  if (query.where.some((filter) => filter.column === column)) return query;
  const ops = opsFor(column);
  return { ...query, where: [...query.where, { column, op: ops[0] ?? '=', value: '' }] };
}

export function setFilter(query: TakeQuery, at: number, next: Partial<TakeFilter>): TakeQuery {
  return { ...query, where: query.where.map((filter, index) => (index === at ? { ...filter, ...next } : filter)) };
}

export function removeFilter(query: TakeQuery, at: number): TakeQuery {
  return { ...query, where: query.where.filter((_, index) => index !== at) };
}
