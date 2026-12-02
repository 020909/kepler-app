/**
 * A claim: the number and the design that produced it, or nothing.
 *
 * Seven things have to be pinned before a number becomes a claim, because each one
 * is a way for the number to stop being about what the reader thinks it is about.
 * A claim that cannot pin all seven writes no file and records itself as incomplete
 * naming what is missing, which is the only honest outcome available.
 */

import type { ExcludedEpisode } from './exclusion.ts';

export type PinName =
  | 'policy'
  | 'checkpoint'
  | 'reference-set'
  | 'evidence'
  | 'design'
  | 'recompute'
  | 'rig';

export const PIN_NAMES: readonly PinName[] = [
  'policy',
  'checkpoint',
  'reference-set',
  'evidence',
  'design',
  'recompute',
  'rig',
];

export interface Pin {
  readonly name: PinName;
  /** A hash, or a canonical digest of the thing pinned. Never a path alone. */
  readonly value: string;
  /** What this pin is for, in the words of the design document. */
  readonly why: string;
}

/** The number, with the interval and the method that produced it, or it is not a number. */
export interface ClaimNumber {
  readonly metric: string;
  readonly successes: number;
  readonly trials: number;
  readonly rate: number;
  readonly low: number;
  readonly high: number;
  readonly confidence: number;
  readonly method: string;
  /** What the author typed, and what our code computed over the pinned evidence. */
  readonly reported: number;
  readonly recomputed: number;
  readonly agrees: boolean;
}

export interface ClaimDesign {
  /** One of paired, unpaired, single-arm. */
  readonly pairing: 'paired' | 'unpaired' | 'single-arm';
  readonly stopping: 'fixed-horizon' | 'early-stop' | 'ran-out-of-budget';
  readonly strata: number;
  readonly preregistered: boolean;
}

/**
 * A proposal a model made and a person accepted. The field is carried by the claim
 * from the first version of this schema, and its absence is null rather than omitted,
 * so a reader can tell "no model was involved" from "this format is too old to say".
 */
export interface AssistedBy {
  readonly proposal: string;
  readonly model: string;
  readonly acceptedAt: string;
}

/**
 * The comparison a number came from, when it came from two arms rather than one.
 *
 * A paired rate is recomputable only if the claim carries both arms' outcome on every scene, so the
 * episodes travel rather than only the table they fold into: a stranger with the vector can rebuild
 * the 2x2, the interval and the p value, and a claim whose vector disagrees with its own rate is
 * caught by arithmetic instead of taken on trust. The suite, the engine and the rig travel beside it
 * because a number measured on a different sample of worlds is a different number.
 *
 * The eligibility block is the proof, not a badge: it names the gate that ran, how many pairs it
 * demanded and which refusals it found, so "claim-eligible" is a sentence a reader can check against
 * the same vectors this document carries.
 */
export interface ClaimComparison {
  readonly suiteId: string;
  readonly suiteVersion: string;
  readonly referenceSetRoot: string | null;
  readonly engine: string;
  readonly engineVersion: string;
  readonly rig: string | null;
  readonly predicate: string;
  readonly seeds: readonly number[];
  /** The two arms, by the policy pin each one is addressed by. */
  readonly baseline: string;
  readonly candidate: string;
  /** Every paired scene, both arms' outcomes, in the order the run recorded them. */
  readonly episodes: readonly ComparisonEpisode[];
  readonly difference: number;
  readonly low: number;
  readonly high: number;
  readonly p: number;
  readonly eligibility: ComparisonEligibility;
  /**
   * The embodiment's physical identity, or null when the run was not tied to one.
   *
   * A friction value edited into the overlay after the run is a different robot wearing the same
   * name, so the digest is what lets a later read say `STALE_EMBODIMENT` instead of comparing two
   * numbers about different machines.
   */
  readonly embodiment: EmbodimentPin | null;
}

/** One scene, under both arms. */
export interface ComparisonEpisode {
  readonly scene: number;
  readonly baseline: boolean;
  readonly candidate: boolean;
}

/** What the fairness gate decided, in the numbers and codes it decided them with. */
export interface ComparisonEligibility {
  readonly gate: string;
  readonly eligible: boolean;
  readonly refusals: readonly string[];
  readonly pairs: number;
  readonly minimumPairs: number;
}

/** An embodiment's name and the digest of its physical parameters. */
export interface EmbodimentPin {
  readonly id: string;
  readonly digest: string;
}

export interface Claim {
  readonly version: 1;
  /** The hash of everything else in the claim, so the claim has an identity of its own. */
  readonly id: string;
  readonly writtenAt: string;
  readonly pins: readonly Pin[];
  readonly missing: readonly PinName[];
  readonly status: 'complete' | 'incomplete';
  readonly number: ClaimNumber | null;
  readonly design: ClaimDesign | null;
  readonly referenceSetRoot: string | null;
  readonly assisted_by: readonly AssistedBy[] | null;
  /** Digests of the proposals the claim cites, whether or not they were accepted. */
  readonly proposals: readonly string[];
  /** Why the claim is not complete, in the sentence a person reads. */
  readonly incompleteReason: string | null;
  /**
   * The episodes excluded from this claim's reference set, with the row that took each one
   * out. A claim over a set that lost episodes names them, because a smaller n that reads
   * like a bigger result is the lie this product exists to catch.
   */
  readonly exclusions: readonly ExcludedEpisode[];
  /** The exclusions in the sentence a reader needs, or null when there were none. */
  readonly exclusionsSentence: string | null;
  /** The comparison the number came from, or null for a single-arm claim. */
  readonly comparison?: ClaimComparison | null;
}

export interface ClaimInput {
  readonly policyHash: string | null;
  readonly checkpointHash: string | null;
  readonly referenceSetRoot: string | null;
  readonly evidenceHash: string | null;
  readonly number: ClaimNumber | null;
  readonly design: ClaimDesign | null;
  readonly rigDigest: string | null;
  readonly assistedBy: readonly AssistedBy[] | null;
  readonly proposals: readonly string[];
  /** The exclusions in force over the reference set, folded from the exclusion ledger. */
  readonly exclusions?: readonly ExcludedEpisode[];
  /** How many entries the pin holds before the exclusions, so the two can be checked against the number. */
  readonly referenceSetSize?: number | null;
  /** The comparison the number came from, or null/absent for a single-arm claim. */
  readonly comparison?: ClaimComparison | null;
  /** Where the claim file and the ledger live. */
  readonly into: string;
  readonly writtenAt?: string;
}

export interface ClaimWrite {
  readonly claim: Claim;
  /** Where the claim document was written, or null when it was refused. */
  readonly path: string | null;
  /** Where the ledger row went, complete or not. The ledger records every attempt. */
  readonly ledger: string;
  readonly refused: boolean;
}

/**
 * The sentence a surface reads after filing: where the claim landed, or what the folder could not
 * prove, in the ledger's own words.
 *
 * It lives here rather than in the renderer because the writer decides both halves: a surface that
 * composed its own sentence could describe a claim the ledger does not hold.
 */
export function claimFilingSentence(written: ClaimWrite): string {
  if (written.refused) {
    return `no claim was written, and the ledger records why: ${written.claim.incompleteReason ?? 'no reason was recorded'}`;
  }
  const pins = `${written.claim.pins.length} of 7 pins`;
  const number = written.claim.number;
  const measured =
    number === null ? 'no number' : `${(number.rate * 100).toFixed(1)}% over ${number.trials} trials`;
  return `claim ${written.claim.id.replace(/^blake3-/, '').slice(0, 12)} written to ${written.path} · ${pins} · ${measured}`;
}

/** The pins a claim could not prove, in the order the writer names them. */
export function missingPins(written: ClaimWrite): readonly PinName[] {
  return written.claim.missing;
}
