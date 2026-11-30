/**
 * Pairing two evaluations over the initial states they share.
 *
 * Two rates computed over different seeds are an observation, not a comparison.
 * This is the audit that turns them into one: the intersection of the two seed
 * ranges, a two by two of the outcomes on those seeds, and the exact test on the
 * pairs that disagree.
 */

import type { ClusterAnswer } from './cluster.ts';
import type { FamilyCorrection } from './family.ts';

export type PairingOutcome = 'candidate-better' | 'baseline-better' | 'indistinguishable';

export interface PairingRefusal {
  readonly code: 'task-set-changed' | 'no-shared-seeds' | 'no-rollouts';
  readonly message: string;
}

export interface PairingCaveat {
  readonly code: 'task-set-unknown' | 'uneven-coverage';
  readonly message: string;
}

export interface PairingReport {
  readonly candidateId: number;
  readonly baselineId: number;
  /** Seeds both arms were scored on, ascending. */
  readonly sharedSeeds: readonly number[];
  readonly counts: {
    readonly candidateSeeds: number;
    readonly baselineSeeds: number;
    readonly shared: number;
    readonly bothPass: number;
    readonly bothFail: number;
    readonly candidateOnly: number;
    readonly baselineOnly: number;
  };
  readonly rates: {
    readonly candidate: number;
    readonly baseline: number;
    /** Candidate minus baseline, both computed over the shared seeds only. */
    readonly difference: number;
    readonly low: number;
    readonly high: number;
    readonly confidence: number;
    readonly method: string;
  };
  readonly mcnemar: { readonly p: number; readonly method: string } | null;
  /**
   * The p corrected within the family the caller declared, or absent when none was declared.
   *
   * Absent and `applicable: false` are different facts: the first says nobody said which
   * search this comparison belongs to, the second says the family held one comparison, and
   * a surface prints both rather than a bare p that looks corrected when it is not.
   */
  readonly correction?: FamilyCorrection | null;
  /**
   * The candidate's rate with a cluster-robust interval, when the caller declared its clusters.
   *
   * Its absence means the caller declared no clustering, which is a fact about the request
   * and not a claim that the episodes were independent.
   */
  readonly clustered?: ClusterAnswer | null;
  readonly outcome: PairingOutcome | null;
  readonly refusals: readonly PairingRefusal[];
  readonly caveats: readonly PairingCaveat[];
}
