/**
 * The hypothesis file and the four verdicts it can come back with.
 *
 * A hypothesis is a belief written down before the data is read: a predicate over the
 * episodes, a scope, the field the verdict is about, and how large a difference counts as a
 * difference. Everything here is arithmetic over rows a caller supplies — this module reads no
 * files and knows no database, because `kepler test` and the window must be the same code path,
 * and a second implementation of a verdict is a second thing to be wrong.
 *
 * The four verdicts are deliberate. `undecidable` is not a failure to compute: it is the honest
 * answer when the corpus does not measure the field the predicate names, when one side of the
 * comparison is empty, or when the intervals still overlap. Counting any of those as `refuted`
 * would turn "we do not know" into "no", which is the mistake the product exists to avoid.
 * `stale` is about the file rather than the data: the evidence it carries was computed over a
 * corpus that has since moved.
 */
import { wilson, type Estimate } from './stats.ts';

export type Verdict = 'supported' | 'refuted' | 'undecidable' | 'stale';

/** The one comparison a predicate makes: a field, an operator, a value. */
export interface Condition {
  readonly field: string;
  readonly op: '==' | '!=' | '<' | '<=' | '>' | '>=';
  readonly value: number | string | boolean;
}

/** What the file carries, once parsed. `evidence` is what the last run recorded. */
export interface Hypothesis {
  readonly id: string;
  readonly claim: string;
  /** The folder or dataset the belief is about. Relative paths resolve against the file. */
  readonly scope: string;
  readonly condition: Condition;
  /** The field the verdict is about: usually `success`. */
  readonly discriminator: string;
  /**
   * Which way the discriminator is expected to move inside the subset.
   *
   * Without it, `supported` would quietly mean "the subset is higher", which is a claim the
   * person may not have made: "episodes under 45% coverage fail more often" is a *lower* success
   * rate, and calling that refuted because it is not higher would be the file arguing with its
   * own title.
   */
  readonly direction: 'higher' | 'lower';
  /** How much better the subset's rate must be than the complement's, as a share. */
  readonly threshold: number;
  readonly evidence: HypothesisEvidence | null;
}

export interface HypothesisEvidence {
  /** The digest of the rows this was computed over, so a moved corpus can be noticed. */
  readonly corpus: string;
  readonly testedAt: string;
  /** `18/23`, as the run recorded it. */
  readonly subset: string;
  readonly complement: string;
  /** The subset's rate and interval in percent, when the run computed one. */
  readonly interval: readonly [number, number] | null;
}

/** One episode, as a flat record a predicate can read. A field that is absent stays absent. */
export interface EpisodeRow {
  readonly fields: Readonly<Record<string, number | string | boolean>>;
}

export interface HypothesisResult {
  /** What a person reads first: `stale` when the file's evidence is about another corpus. */
  readonly verdict: Verdict;
  /** The verdict recomputed now, which is what `stale` is stale about. */
  readonly fresh: Exclude<Verdict, 'stale'>;
  /** Why, in one sentence, whichever verdict it is. */
  readonly reason: string;
  readonly subset: { readonly successes: number; readonly trials: number; readonly rate: Estimate | null };
  readonly complement: { readonly successes: number; readonly trials: number; readonly rate: Estimate | null };
  /** The subset's rate minus the complement's, or null when either side has no rows. */
  readonly difference: number | null;
}

const OPS: readonly Condition['op'][] = ['==', '!=', '<=', '>=', '<', '>'];

/**
 * A predicate, read as `field op value`.
 *
 * The grammar is one comparison and no boolean algebra on purpose: a predicate a person cannot
 * read in one breath is a predicate whose verdict nobody can check, and this build would rather
 * refuse `a and b` than quietly evaluate half of it.
 */
export function parseCondition(text: string): { condition: Condition | null; refusal: string | null } {
  const trimmed = text.trim();
  for (const op of OPS) {
    const at = trimmed.indexOf(op);
    if (at === -1) continue;
    const field = trimmed.slice(0, at).trim();
    const raw = trimmed.slice(at + op.length).trim();
    const lead = trimmed[at + op.length];
    /** `>=` must not be read as `>` on a line written `a >= 1`. */
    if ((op === '>' || op === '<') && lead === '=') continue;
    if (!/^[A-Za-z_][\w.]*$/.test(field)) {
      return { condition: null, refusal: `\`${field}\` is not a field name a predicate can read` };
    }
    if (raw === '') return { condition: null, refusal: `\`${trimmed}\` compares \`${field}\` against nothing` };
    return { condition: { field, op, value: literal(raw) }, refusal: null };
  }
  return { condition: null, refusal: `\`${trimmed}\` is not a comparison: write \`field op value\`` };
}

function literal(raw: string): number | string | boolean {
  const unquoted = /^(['"])(.*)\1$/.exec(raw)?.[2] ?? raw;
  if (unquoted === 'true') return true;
  if (unquoted === 'false') return false;
  const number = Number(unquoted);
  return Number.isFinite(number) && unquoted.trim() !== '' ? number : unquoted;
}

/** Whether a value satisfies the condition. A missing field never satisfies anything. */
export function satisfies(fields: Readonly<Record<string, unknown>>, condition: Condition): boolean {
  const value = fields[condition.field];
  if (value === undefined) return false;
  if (typeof condition.value === 'number') {
    const left = typeof value === 'boolean' ? (value ? 1 : 0) : Number(value);
    if (!Number.isFinite(left)) return false;
    switch (condition.op) {
      case '==':
        return left === condition.value;
      case '!=':
        return left !== condition.value;
      case '<':
        return left < condition.value;
      case '<=':
        return left <= condition.value;
      case '>':
        return left > condition.value;
      case '>=':
        return left >= condition.value;
    }
  }
  if (typeof condition.value === 'boolean') {
    if (typeof value === 'boolean') return condition.op === '!=' ? value !== condition.value : value === condition.value;
    return false;
  }
  const text = String(value);
  if (condition.op === '==') return text === condition.value;
  if (condition.op === '!=') return text !== condition.value;
  return compare(text, condition.value, condition.op);
}

function compare(left: string, right: string, op: Condition['op']): boolean {
  switch (op) {
    case '<':
      return left < right;
    case '<=':
      return left <= right;
    case '>':
      return left > right;
    case '>=':
      return left >= right;
    default:
      return false;
  }
}

/** A discriminator's success: `true` counts, `false` counts, and anything else is not a success. */
function succeeded(fields: Readonly<Record<string, unknown>>, name: string): boolean {
  const value = fields[name];
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  return value === 'true' || value === 'pass' || value === 'success';
}

function tally(rows: readonly EpisodeRow[], discriminator: string): { successes: number; trials: number; rate: Estimate | null } {
  let successes = 0;
  for (const row of rows) if (succeeded(row.fields, discriminator)) successes += 1;
  return { successes, trials: rows.length, rate: wilson(successes, rows.length) };
}

const percent = (share: number): number => Math.round(share * 100);

/**
 * The verdict, computed now.
 *
 * `supported` needs two things at once: the subset's rate is better than the complement's by at
 * least the threshold the file names, and their intervals do not overlap. Either alone is not
 * evidence — a 0.4 difference on four takes is noise with a decimal point.
 */
export function evaluateFresh(
  hypothesis: Hypothesis,
  rows: readonly EpisodeRow[],
): HypothesisResult {
  const measured = rows.some((row) => row.fields[hypothesis.condition.field] !== undefined);
  if (!measured) {
    return undecidable(
      hypothesis,
      `the corpus measures no \`${hypothesis.condition.field}\`, so \`${hypothesis.claim}\` cannot be decided on it`,
      tally([], hypothesis.discriminator),
      tally([], hypothesis.discriminator),
    );
  }

  const subset = rows.filter((row) => satisfies(row.fields, hypothesis.condition));
  const complement = rows.filter((row) => row.fields[hypothesis.condition.field] !== undefined && !satisfies(row.fields, hypothesis.condition));
  const inside = tally(subset, hypothesis.discriminator);
  const outside = tally(complement, hypothesis.discriminator);

  if (inside.trials === 0) {
    return undecidable(hypothesis, `no episode satisfies \`${describe(hypothesis.condition)}\`, so there is nothing to compare`, inside, outside);
  }
  if (outside.trials === 0) {
    return undecidable(hypothesis, `every episode satisfies \`${describe(hypothesis.condition)}\`, so there is no complement to compare against`, inside, outside);
  }
  if (inside.rate === null || outside.rate === null) {
    return undecidable(hypothesis, 'one side of the comparison has no rate to read', inside, outside);
  }

  const difference = inside.rate.value - outside.rate.value;
  const apart = inside.rate.low > outside.rate.high || outside.rate.low > inside.rate.high;
  const towards = hypothesis.direction === 'higher' ? difference : -difference;
  const better = towards >= hypothesis.threshold;
  const worse = -towards >= hypothesis.threshold;
  const why = `the subsets differ by ${percent(Math.abs(difference))} points and the intervals ${
    apart ? 'do not overlap' : 'still overlap'
  }`;

  if (better && apart) {
    return {
      verdict: 'supported',
      fresh: 'supported',
      reason: `${describe(hypothesis.condition)} predicts ${hypothesis.direction === 'higher' ? 'more' : 'less'} ${hypothesis.discriminator}: ${why}`,
      subset: inside,
      complement: outside,
      difference,
    };
  }
  if (worse && apart) {
    return {
      verdict: 'refuted',
      fresh: 'refuted',
      reason: `${describe(hypothesis.condition)} predicts ${hypothesis.direction === 'higher' ? 'more' : 'less'} ${hypothesis.discriminator}, and the corpus says the opposite: ${why}`,
      subset: inside,
      complement: outside,
      difference,
    };
  }
  return {
    verdict: 'undecidable',
    fresh: 'undecidable',
    reason: `${why}, which does not settle \`${hypothesis.claim}\``,
    subset: inside,
    complement: outside,
    difference,
  };
}

function undecidable(
  hypothesis: Hypothesis,
  reason: string,
  subset: { successes: number; trials: number; rate: Estimate | null },
  complement: { successes: number; trials: number; rate: Estimate | null },
): HypothesisResult {
  return { verdict: 'undecidable', fresh: 'undecidable', reason, subset, complement, difference: null };
}

/** The predicate as the sentence a person reads. */
export function describe(condition: Condition): string {
  return `${condition.field} ${condition.op} ${String(condition.value)}`;
}

/**
 * The verdict a run reports: `stale` when the file's evidence is about another corpus.
 *
 * Stale is checked before anything else is printed and never replaces the number it is stale
 * about: a person gets both, because "the corpus moved" and "here is what it says now" are two
 * facts and hiding either one is how a belief outlives its evidence.
 */
export function evaluate(
  hypothesis: Hypothesis,
  rows: readonly EpisodeRow[],
  corpusDigest: string,
): HypothesisResult {
  const fresh = evaluateFresh(hypothesis, rows);
  if (hypothesis.evidence === null || hypothesis.evidence.corpus === corpusDigest) return fresh;
  return {
    ...fresh,
    verdict: 'stale',
    reason: `the corpus moved since this was last tested, so the recorded evidence describes other data; as it stands now: ${fresh.reason}`,
  };
}

/** `18/23` — the shape the spec's row prints. */
export function ratio(side: { successes: number; trials: number }): string {
  return `${side.successes}/${side.trials}`;
}

/** `H-14 · lamp off predicts failure · supported 18/23 v 4/27 · [41,79] · 2h20m` */
export function verdictLine(hypothesis: Hypothesis, result: HypothesisResult, nowMs: number = Date.now()): string {
  const interval =
    result.subset.rate === null
      ? 'no interval'
      : `[${percent(result.subset.rate.low)},${percent(result.subset.rate.high)}]`;
  const age = hypothesis.evidence === null ? 'never tested' : ago(hypothesis.evidence.testedAt, nowMs);
  return `${hypothesis.id} · ${hypothesis.claim} · ${result.verdict} ${ratio(result.subset)} v ${ratio(result.complement)} · ${interval} · ${age}`;
}

/** Coarse, and formatted from the interval rather than the locale. */
export function ago(testedAt: string, nowMs: number): string {
  const at = Date.parse(testedAt);
  if (Number.isNaN(at)) return 'time unknown';
  const minutes = Math.max(0, Math.floor((nowMs - at) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h${minutes % 60 === 0 ? '' : `${minutes % 60}m`}`;
  const days = Math.floor(hours / 24);
  return `${days}d${hours % 24 === 0 ? '' : `${hours % 24}h`}`;
}
