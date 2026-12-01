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

export function armRefusal(state: ArmState): string | null {
  if (!state.acknowledged) return 'this target is not armed: a person has not acknowledged the simulated deployment';
  if (state.envelopeFindings > 0) return `this target is not armed: the envelope has ${state.envelopeFindings} finding(s)`;
  if (!state.dryRunPassed) return 'this target is not armed: no dry run has passed';
  return null;
}
