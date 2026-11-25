/**
 * The iteration: the one object every station is a view of.
 *
 * An iteration joins what a lab keeps apart. A reference set, a checkpoint, the evaluations
 * scored over that set, the claim written from them, and now a run with its takes: those are
 * one thing, and changing the iteration changes all six surfaces at once. Everywhere else
 * the engineer carries this join in their head, because their tools keep a run table and a
 * viewer that never share a scroll position.
 *
 * The two fields that key it are the reference set's root and the checkpoint's digest,
 * because those are what make two evaluations the same experiment. Everything else here is
 * a projection of those two, which is why the object can be built from the fossil index
 * without asking a person to name it.
 *
 * A field the index cannot supply is printed as what it is — `policy unknown`, `date
 * unknown` — never guessed from a folder name that happens to look like one.
 */
import type { FossilIndexView } from './fossil.ts';
import { wilson, type Estimate } from './stats.ts';

export interface Iteration {
  /**
   * `#412`, the attempt whose evaluation this iteration's number came from.
   *
   * Unique, and `#412/7` when the evaluation names no checkpoint, because one attempt with
   * two undigested evaluations is two iterations rather than one measured twice. Two rows
   * sharing an id would make the selection ambiguous, and every station is a view of it.
   */
  readonly id: string;
  readonly attemptId: number;
  readonly referenceSetRoot: string | null;
  /**
   * The weights this iteration measured, or null when the record does not say.
   *
   * The fossil reader writes this as null for every evaluation, and that is a fact about
   * LeRobot rather than a gap in the reader: an evaluation's `eval_info.json` carries
   * episodes, rewards and seeds, and names no checkpoint at all. So an iteration's identity
   * cannot rest on a digest that is never there — the key falls back to the evaluation
   * itself, and the id says which one (`#412/7`). When a lab starts writing the digest, the
   * key tightens on its own and the ids go back to the attempt alone.
   */
  readonly checkpointId: string | null;
  readonly policy: string | null;
  /** How many rollouts the evaluations over this iteration scored. */
  readonly rollouts: number;
  /** The rate over those rollouts, with its interval. Null when nothing scored. */
  readonly rate: Estimate | null;
  /** When the evaluation was written, in ISO form, or null when the index cannot say. */
  readonly at: string | null;
  /** The evaluations that belong to this iteration. */
  readonly evaluations: readonly number[];
  /** The claim written from it, when one was. */
  readonly claimId: string | null;
  /** The run whose takes produced the evidence, when the iteration has one. */
  readonly runAttemptId: string | null;
  readonly takes: number;
}

/**
 * One iteration per `{ checkpoint, reference set }` pair, newest first.
 *
 * Evaluations that name no checkpoint are kept apart rather than merged into each other:
 * two evaluations with no digest are two evaluations, not one experiment measured twice, and
 * silently joining them would invent the very pairing this object exists to state.
 */
export function buildIterations(index: FossilIndexView): readonly Iteration[] {
  const groups = new Map<string, { attemptId: number; rollouts: number; successes: number; evaluations: number[]; checkpointId: string | null; at: string | null }>();

  for (const evaluation of index.evaluations) {
    const key =
      evaluation.checkpointId === null
        ? `none/${evaluation.id}`
        : `${evaluation.checkpointId}/${evaluation.attemptId}`;
    const at = dateOf(index, evaluation.attemptId);
    const existing = groups.get(key);
    if (existing === undefined) {
      groups.set(key, {
        attemptId: evaluation.attemptId,
        rollouts: evaluation.rollouts,
        successes: evaluation.successes,
        evaluations: [evaluation.id],
        checkpointId: evaluation.checkpointId,
        at,
      });
      continue;
    }
    existing.rollouts += evaluation.rollouts;
    existing.successes += evaluation.successes;
    existing.evaluations.push(evaluation.id);
    if (existing.at === null) existing.at = at;
  }

  const iterations: Iteration[] = [...groups.values()].map((group) => {
    const attempt = index.attempts.find((candidate) => candidate.id === group.attemptId) ?? null;
    return {
      id: group.checkpointId === null ? `#${group.attemptId}/${group.evaluations[0]}` : `#${group.attemptId}`,
      attemptId: group.attemptId,
      referenceSetRoot: attempt?.config?.datasetRepo ?? null,
      checkpointId: group.checkpointId,
      policy: attempt?.config?.policyType ?? null,
      rollouts: group.rollouts,
      rate: wilson(group.successes, group.rollouts),
      at: group.at,
      evaluations: group.evaluations,
      claimId: null,
      runAttemptId: null,
      takes: 0,
    };
  });

  return iterations.sort((left, right) => {
    if (left.at !== null && right.at !== null && left.at !== right.at) return right.at.localeCompare(left.at);
    return right.attemptId - left.attemptId;
  });
}

function dateOf(index: FossilIndexView, attemptId: number): string | null {
  const attempt = index.attempts.find((candidate) => candidate.id === attemptId) ?? null;
  if (attempt === null) return null;
  // The attempt's own directory stamp when the index has one, because that is the time the
  // lab named; the file's mtime only when the directory name carried nothing.
  if (attempt.startedAtMs !== null) return new Date(attempt.startedAtMs).toISOString();
  const file = index.files.find((candidate) => candidate.path === attempt.file) ?? null;
  return file === null ? null : new Date(file.mtimeMs).toISOString();
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/**
 * `12 Nov`, the date a person reads, or `date unknown`.
 *
 * Built from UTC parts rather than from `toLocaleDateString`, because a locale and a
 * timezone are properties of the machine that renders it: the same index read on a laptop in
 * New York and on a CI runner in UTC produced 11 Nov and 12 Nov from one timestamp, which is
 * indistinguishable from a bug in the row. A date derived from parts is the same date
 * everywhere, and the surface says which day the record claims rather than which day it is
 * where you happen to be reading it.
 */
export function shortDate(at: string | null): string {
  if (at === null) return 'date unknown';
  const parsed = new Date(at);
  if (Number.isNaN(parsed.getTime())) return 'date unknown';
  const month = MONTHS[parsed.getUTCMonth()] ?? 'unknown';
  return `${parsed.getUTCDate()} ${month}`;
}

/**
 * `68% [64, 72]`, or `no rollouts scored`.
 *
 * The number is printed with its interval whenever one exists, and as `no rollouts scored`
 * when none does, because a rate with no denominator is not a smaller rate, it is a missing
 * one. Written once because the strip and the inspector print the same number, and two
 * spellings of one statistic is how a reader ends up comparing them.
 */
export function rateLine(rate: Estimate | null): string {
  if (rate === null) return 'no rollouts scored';
  const point = Math.round(rate.value * 100);
  const low = Math.round(rate.low * 100);
  const high = Math.round(rate.high * 100);
  return `${point}% [${low}, ${high}]`;
}

/** `#412 · 1,204 rollouts · act · 68% [64, 72] · 12 Nov` */
export function iterationLine(iteration: Iteration): string {
  const parts = [iteration.id];
  parts.push(`${new Intl.NumberFormat('en-US').format(iteration.rollouts)} rollouts`);
  parts.push(iteration.policy === null ? 'policy unknown' : iteration.policy);
  parts.push(rateLine(iteration.rate));
  parts.push(shortDate(iteration.at));
  return parts.join(' \u00b7 ');
}

/**
 * The iteration one step earlier (-1) or later (1) than the current one.
 *
 * `,` and `.` mean earlier and later at both tempos, which is the product's claim: the keys
 * do not change when the scale does. The strip lists iterations newest first, so stepping
 * back moves along the row list rather than against it — the order of the rows is how the
 * strip draws time, and the key is about the time itself.
 *
 * A position with nothing selected counts as the newest iteration, because that is the row
 * the strip already marks when nobody has chosen one, and stepping writes the choice down
 * rather than leaving a selection that exists only in the display. At either end the
 * selection clamps: a timeline does not wrap.
 */
export function stepIteration(
  iterations: readonly Iteration[],
  currentId: string | null,
  direction: 1 | -1,
): string | null {
  if (iterations.length === 0) return null;
  const from = iterations.findIndex((iteration) => iteration.id === currentId);
  const position = from < 0 ? 0 : from;
  const next = Math.min(iterations.length - 1, Math.max(0, position - direction));
  return iterations[next]?.id ?? null;
}

/**
 * What changed between two iterations, in the words a person would use.
 *
 * This is the sentence the whole object exists for: changing one thing and running it again
 * is the loop, and a person should not have to diff two folder names to say what moved.
 * Null when nothing the index carries moved, which is a fact worth knowing on its own.
 */
export function changedSince(current: Iteration, previous: Iteration): string | null {
  const parts: string[] = [];
  if (current.policy !== null && previous.policy !== null && current.policy !== previous.policy) {
    parts.push(`the policy changed from ${previous.policy} to ${current.policy}`);
  }
  if (
    current.checkpointId !== null &&
    previous.checkpointId !== null &&
    current.checkpointId !== previous.checkpointId
  ) {
    parts.push(`the checkpoint moved from ${previous.checkpointId.slice(0, 7)} to ${current.checkpointId.slice(0, 7)}`);
  }
  if (
    current.referenceSetRoot !== null &&
    previous.referenceSetRoot !== null &&
    current.referenceSetRoot !== previous.referenceSetRoot
  ) {
    parts.push(`the reference set moved from ${previous.referenceSetRoot} to ${current.referenceSetRoot}`);
  }
  return parts.length === 0 ? null : parts.join(', and ');
}
