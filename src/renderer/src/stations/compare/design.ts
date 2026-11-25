/**
 * The design card: the six fields as the sentence a person reads.
 *
 * The vocabulary lives in `shared/design.ts` because the record store keeps the row the card
 * composes from; this module is the part that turns a stored design into the line on screen.
 */
export {
  DESIGN_UNKNOWN,
  designLine,
  type DesignSampleRef,
  type EvaluationDesign,
  type Membership,
  type SampleState,
  type SampleValidity,
  type SampleView,
} from '../../../../shared/design';

import type { Membership, SampleState, SampleView } from '../../../../shared/design';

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
