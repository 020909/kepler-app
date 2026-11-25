/**
 * The design of a number, and the sample it was measured over.
 *
 * A number without its design is a typing accident that happens to have an interval,
 * so every number this product shows carries six fields written before the run: the
 * sample and its version, the arm pairing, n per arm, the statistic, the strata, and
 * the smallest difference the run could actually resolve. The six are frozen once the
 * evaluation starts, and a number imported from outside Kepler carries no design at
 * all: it renders as `design unknown` permanently, with a dashed rule, so a number of
 * unknown provenance can never look like one of ours.
 *
 * The sample is the other half of the same idea. Every number is scored over a sample,
 * which is why this vocabulary never says "the test set": that phrase is where the
 * ambiguity starts. A sample has an identity, a version, the rig its states were
 * performed on, and the task instructions they were performed under. A reference set
 * without its instructions is half a sample.
 *
 * A field the product cannot know is a sentence, never a blank and never a zero. The
 * sample's held-out status is the loudest of them: `held out: no` is the error that
 * invalidates a quarter of the comparisons published in this field.
 */
import type { ExcludedEpisode } from '../../../../shared/exclusion';

export interface DesignSampleRef {
  /** `libero-object-r3`, a dataset's own initial states, or a colleague's published file. */
  readonly id: string;
  /** The sample's own version string, not a date the app made up. */
  readonly version: string;
}

/** The six fields, written when the evaluation starts and immutable after. */
export interface EvaluationDesign {
  readonly sample: DesignSampleRef;
  readonly pairing: 'paired' | 'unpaired' | 'single-arm';
  readonly perArm: number;
  /** The method, in the words it is cited by: `Wilson 95`, `Newcombe 95`, `McNemar exact`. */
  readonly statistic: string;
  readonly strata: readonly { readonly name: string; readonly levels: number }[];
  /** The smallest difference this run could resolve, in percentage points. */
  readonly resolvesPoints: number;
}

/** Which episodes are in the number and which are out, in three counts. */
export interface Membership {
  readonly scored: number;
  readonly total: number;
  readonly quarantined: number;
  readonly notRun: number;
}

export interface SampleState {
  /** The scene digest the sample is keyed by, so the same state is the same state twice. */
  readonly id: string;
  readonly index: number;
  /** How often the candidate failed on this state, which is the order the list is read in. */
  readonly failures: number;
  readonly trials: number;
  /** The frame the reader could produce, or null when it could not produce one. */
  readonly thumbnail: string | null;
}

export interface SampleValidity {
  readonly count: number;
  /** Whether the states were held out of training. Null when nothing in the record says. */
  readonly heldOut: boolean | null;
  /** How many states came from the candidate's own dataset revision. Null when unknown. */
  readonly fromCandidateRevision: number | null;
}

export interface SampleView {
  readonly id: string;
  readonly version: string;
  readonly recordedAt: string;
  readonly rig: string;
  /** The task instructions the states were performed under. A sample without them is half a sample. */
  readonly instructions: string;
  readonly candidateRevision: string;
  readonly validity: SampleValidity;
  readonly states: readonly SampleState[];
  readonly excluded: readonly ExcludedEpisode[];
}

export const DESIGN_UNKNOWN = 'design unknown';

/** `50 per arm · paired on 40 states · Wilson 95 · strata task 4, rig 2 · resolves 11 pp` */
export function designLine(design: EvaluationDesign, sampleCount: number): string {
  const arms =
    design.pairing === 'paired'
      ? `paired on ${sampleCount} states`
      : design.pairing === 'unpaired'
        ? 'unpaired'
        : 'single arm';
  const strata = design.strata.map((entry) => `${entry.name} ${entry.levels}`).join(', ');
  const parts = [
    `${design.perArm} per arm`,
    arms,
    design.statistic,
    `strata ${strata}`,
    `resolves ${design.resolvesPoints} pp`,
  ];
  return parts.join(' \u00b7 ');
}

/** The sentence the engineer repeats to their manager. */
export function membershipLine(membership: Membership): string {
  return `${membership.scored}/${membership.total} scored \u00b7 ${membership.quarantined} quarantined \u00b7 ${membership.notRun} not run`;
}

/** `sample/libero-object-r3 · 40 states · rig A · v3 2026-11-14` */
export function sampleLine(sample: SampleView): string {
  return `sample/${sample.id} \u00b7 ${sample.validity.count} states \u00b7 rig ${sample.rig} \u00b7 ${sample.version} ${sample.recordedAt}`;
}

export interface ValidityLine {
  readonly id: 'count' | 'held-out' | 'revision' | 'instructions';
  readonly sentence: string;
  /** True only for the facts that make the number invalid rather than merely incomplete. */
  readonly trouble: boolean;
}

/**
 * The three things that make a sample valid, plus the instructions its states were
 * performed under. Unknown is a sentence here: the panel never fills a gap with a
 * comfortable default, because `held out` defaulting to yes is how a number gets
 * published over its own training set.
 */
export function validityLines(sample: SampleView): readonly ValidityLine[] {
  const { count, heldOut, fromCandidateRevision } = sample.validity;
  const held =
    heldOut === true
      ? 'held out: yes'
      : heldOut === false
        ? 'held out: no. every state here was trained on'
        : 'held out: unknown, and nothing in the sample record says which it is';

  const revision =
    fromCandidateRevision === null
      ? "candidate revision: unknown, so the app cannot say whether the candidate's own episodes are in this sample"
      : fromCandidateRevision === 0
        ? `candidate revision: no state came from ${sample.candidateRevision}`
        : `candidate revision: ${fromCandidateRevision} of the ${count} states came from ${sample.candidateRevision}`;

  return [
    { id: 'count', sentence: `${count} states`, trouble: false },
    { id: 'held-out', sentence: held, trouble: heldOut !== true },
    { id: 'revision', sentence: revision, trouble: fromCandidateRevision !== 0 },
    { id: 'instructions', sentence: `instructions: ${sample.instructions}`, trouble: false },
  ];
}

/**
 * The state list, read by how often the candidate failed on each state rather than by
 * index. A sample sorted by index puts the failures wherever they happen to fall; a
 * sample sorted by failure is where a person looks to find out what the policy cannot
 * do, which is the only reason to read the list at all.
 */
export function statesByFailure(states: readonly SampleState[]): readonly SampleState[] {
  return [...states].sort((a, b) => b.failures - a.failures || a.index - b.index);
}
