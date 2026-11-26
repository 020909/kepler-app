/**
 * The sequential stop, as the record keeps it and as the surface says it.
 *
 * The arithmetic is Rust (`sidecar/src/seq.rs`, read through `src/main/stats/index.ts`),
 * because the statistics this product shows are arithmetic it owns in one place. What lives
 * here is the shape a sweep's record stores and the sentences a person reads, so that the
 * verdict on the design card and the verdict in the panel cannot drift apart: one function
 * writes the words, and the panel prints them.
 *
 * The rule this file exists to keep: a stopped run carries the pair count it stopped at and
 * the boundary that stopped it. "62 of 155" is not decoration, it is the design card saying
 * which stopping rule was in force when the sweep ended, so a reader knows the number was
 * not chosen after the fact.
 */

/** The name every reading travels with, which is the method in the sidecar. */
export const SEQUENCE_METHOD = 'hedged-capital-betting-sequence';

export type SequenceSide = 'ahead' | 'behind';

/**
 * The boundary at one pair count.
 *
 * `pairs` counts the pairs that decided something: an episode both arms finished, where one
 * of them won it. `ties` counts the episodes both arms finished at the same score, which are
 * not evidence for either side and are therefore dropped rather than counted as half.
 */
export interface SequenceState {
  readonly method: string;
  readonly confidence: number;
  /** The pairs the sweep's remaining plans could still contribute, which is what it is a fraction of. */
  readonly budget: number;
  readonly pairs: number;
  readonly wins: number;
  readonly losses: number;
  readonly ties: number;
  readonly rate: number;
  readonly low: number;
  readonly high: number;
  readonly decided: boolean;
  readonly side: SequenceSide | null;
  /** The pair count at which the boundary crossed, or null while it has not. */
  readonly crossedAt: number | null;
  /** The pair count at which a sweep continuing at the observed rate would cross. */
  readonly resolvesAt: number | null;
}

/** What the sidecar answers, before the record adds what it knows about the sweep. */
export interface SequenceAnswer {
  readonly method: string;
  readonly confidence: number;
  readonly budget: number;
  readonly pairs: number;
  readonly wins: number;
  readonly losses: number;
  readonly ties: number;
  readonly rate: number;
  readonly low: number;
  readonly high: number;
  readonly decided: boolean;
  readonly side: SequenceSide | null;
  readonly crossedAt: number | null;
  readonly resolvesAt: number | null;
}

/** One method's rate of deciding on noise, which is the number the validation exists to produce. */
export interface DecisionRate {
  readonly decisions: number;
  readonly rate: number;
  readonly medianPairs: number;
}

/** The null simulation: two stopping rules over the same streams, so the comparison is one dataset. */
export interface SequenceSimulation {
  readonly method: string;
  readonly confidence: number;
  readonly runs: number;
  readonly maxPairs: number;
  readonly seed: number;
  readonly sequence: DecisionRate;
  readonly naive: DecisionRate;
}

/** `61.2%` from the rate as a fraction, to one decimal and never through the ambient locale. */
function rate(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

/** What this build counts as one pair, in the sentence a person who has never seen a pair needs. */
export const PAIR_DEFINITION =
  'a pair is one episode a run and its baseline arm both finished, where the checkpoint scored above the controller or below it';

/**
 * The verdict line: whether the sweep can stop, and — when it has stopped — the pair count and
 * the boundary that stopped it.
 *
 * A continuing sweep also says how many further pairs a resolution would take, because the
 * question a person at a desk is asking is whether waiting is worth anything. That number is a
 * projection at the observed rate and is named as one.
 */
export function sequenceLine(state: SequenceState): string {
  if (state.crossedAt !== null) {
    const where = state.side === 'ahead' ? 'above one half' : state.side === 'behind' ? 'below one half' : 'away from one half';
    return `stop, decided · stopped at ${state.crossedAt} of ${state.budget} · boundary crossed ${where}`;
  }
  if (state.decided) return 'stop, decided';
  if (state.pairs === 0) return `continue, undecided · no pair has been counted of the ${state.budget} this sweep can contribute`;
  if (state.resolvesAt === null) {
    return `continue, undecided · a rate of ${rate(state.rate)} does not resolve within the ${state.budget - state.pairs} pairs left at this rate`;
  }
  const remaining = state.resolvesAt - state.pairs;
  return `continue, undecided · ${remaining} more ${remaining === 1 ? 'pair' : 'pairs'} and this resolves`;
}

/** `61.2% [48.0, 73.0] · hedged-capital-betting-sequence`, the reading with its method and its pairs. */
export function sequenceReading(state: SequenceState): string {
  return `${rate(state.rate)} [${(state.low * 100).toFixed(1)}, ${(state.high * 100).toFixed(1)}] over ${state.pairs} ${state.pairs === 1 ? 'pair' : 'pairs'} · ${state.method}`;
}

/**
 * The ties, named rather than absorbed: a tie is a pair both arms finished at one score, so it
 * is evidence for neither side, and a sweep that folded it in as a half would be claiming a
 * difference the episodes do not show.
 */
export function sequenceTies(state: SequenceState): string | null {
  if (state.ties === 0) return null;
  return `${state.ties} ${state.ties === 1 ? 'tie was' : 'ties were'} dropped: both arms finished those episodes at the same score`;
}

/**
 * What the panel says when there is no boundary to draw.
 *
 * Two absences exist and they are different: a sweep whose runs measured one arm has no pairs
 * at all, and a sweep whose boundary could not be read has failed arithmetic. Both are
 * sentences, because an empty bar reads as a zero and a zero is a measurement.
 */
export function sequenceAbsence(note: string | null): string {
  return note ?? `no boundary yet: ${PAIR_DEFINITION}`;
}

/** The design card line: what a sweep's verdict contributes to the record of how it was designed. */
export function sequenceCardLine(state: SequenceState | null, absence: string | null): string {
  return state === null ? sequenceAbsence(absence) : `${sequenceLine(state)} · ${sequenceReading(state)}`;
}
