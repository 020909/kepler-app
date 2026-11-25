/**
 * Pairing two evaluations over the initial states they share.
 *
 * Two rates computed over different seeds are an observation, not a comparison.
 * This is the audit that turns them into one: the intersection of the two seed
 * ranges, a two by two of the outcomes on those seeds, and the exact test on the
 * pairs that disagree.
 */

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
  readonly outcome: PairingOutcome | null;
  readonly refusals: readonly PairingRefusal[];
  readonly caveats: readonly PairingCaveat[];
}
