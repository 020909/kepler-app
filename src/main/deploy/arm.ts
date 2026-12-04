import { armerRefusal, type OrgPolicy } from '../org/index.ts';
/**
 * The mock controller's gate: arm only with an acknowledgement, a valid envelope and a dry run.
 *
 * The supervisor process (sim/supervisor.py) holds the latch; this is the decision a surface asks
 * before arming, and it names the missing fact rather than disabling a button silently.
 */
export interface ArmState {
  readonly acknowledged: boolean;
  readonly envelopeFindings: number;
  readonly dryRunPassed: boolean;
}

export function armRefusal(state: ArmState, org?: { readonly policy: OrgPolicy | null; readonly actor: string }): string | null {
  /** K31 (M9): the org policy's armers list comes first; a person it does not name arms nothing. */
  const policyRefusal = org === undefined ? null : armerRefusal(org.policy, org.actor);
  if (policyRefusal !== null) return `this target is not armed: ${policyRefusal}`;
  if (!state.acknowledged) return 'this target is not armed: a person has not acknowledged the simulated deployment';
  if (state.envelopeFindings > 0) return `this target is not armed: the envelope has ${state.envelopeFindings} finding(s)`;
  if (!state.dryRunPassed) return 'this target is not armed: no dry run has passed';
  return null;
}
