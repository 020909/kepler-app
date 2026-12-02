/**
 * A deploy surface with something real behind it.
 *
 * The station is a checklist over a state, and until this module existed every state it could show
 * came from a fixture. Two of its facts are computable from the model in front of a person: the
 * safety envelope can be derived from the embodiment's own limits, and whether that envelope is
 * wider than the model is a check the deployment gate already knows how to make. So this builds the
 * envelope from the model, validates it with the same `validateEnvelope` the main process uses, and
 * refuses the two facts it cannot produce — a policy's IO contract and a dry run — in sentences that
 * say why rather than with numbers nobody measured.
 *
 * Nothing here applies a command to anything. The target is the mock controller, and it says so on
 * every line of the surface.
 */
import { validateEnvelope } from '../../../../main/deploy/envelope.ts';
import type { Embodiment } from '../../../../shared/embodiment/types.ts';
import type { SafetyEnvelope } from '../../../../shared/deploy/types.ts';
import { HALT, MOCK_TARGET, type DeployState } from './deploy';

export type DeployIntent =
  | { readonly kind: 'acknowledge' }
  | { readonly kind: 'validate-envelope' }
  | { readonly kind: 'dry-run' }
  | { readonly kind: 'arm' }
  | { readonly kind: 'halt'; readonly reason?: string }
  | { readonly kind: 'clear-halt' };

/**
 * The envelope the model allows: every limited joint at exactly the model's own range.
 *
 * A derived envelope is deliberately not wider than the model, because a surface that hands out a
 * wider one is a surface that has lied about what the robot can do. A joint the source gives no
 * range for is left out rather than given a default, and the watchdog is inside the gate's own
 * ceiling.
 */
export function envelopeFor(embodiment: Embodiment): SafetyEnvelope {
  const limits = embodiment.joints.flatMap((joint) => {
    const range = joint.limits;
    if (range === null || range.lower === null || range.upper === null) return [];
    return [
      {
        joint: joint.name,
        lower: range.lower,
        upper: range.upper,
        velocity: range.velocity ?? 0,
        torque: range.effort ?? 0,
      },
    ];
  });
  const reach = 1;
  return {
    version: 1,
    limits,
    watchdogMs: 100,
    geofence: { min: [-reach, -reach, 0], max: [reach, reach, reach * 2] },
    softStopLatched: false,
  };
}

/** Why a dry run cannot be run here, in the surface's own words. */
export const NO_DRY_RUN =
  'a dry run needs a policy to speak to the mock controller and a run to sample its latency; this project has neither, so no commands were computed';

export function initialState(embodiment: Embodiment): DeployState {
  const envelope = envelopeFor(embodiment);
  return {
    target: MOCK_TARGET,
    envelope,
    envelopeFindings: validateEnvelope(envelope, embodiment).map((finding) => ({ code: finding.code, sentence: finding.sentence })),
    compatibility: null,
    dryRun: null,
    dryRunRefusal: null,
    acknowledged: false,
    armed: false,
    halted: false,
    haltReason: null,
    policy: null,
  };
}

/**
 * One press, one state. Every transition is here rather than in the component so the latch is a
 * property of the surface a test can hold, instead of a `useState` three branches deep.
 */
export function applyIntent(state: DeployState, intent: DeployIntent, model?: Embodiment): DeployState {
  switch (intent.kind) {
    case 'acknowledge':
      return { ...state, acknowledged: !state.acknowledged };
    case 'validate-envelope': {
      if (state.envelope === null || model === undefined) return state;
      const findings = validateEnvelope(state.envelope, model);
      return { ...state, envelopeFindings: findings.map((finding) => ({ code: finding.code, sentence: finding.sentence })) };
    }
    case 'dry-run':
      return { ...state, dryRunRefusal: NO_DRY_RUN };
    case 'arm':
      // Arming is the latch, and the checklist is what decides whether it may close.
      if (state.envelope === null || state.envelopeFindings.length > 0 || state.dryRun === null || !state.acknowledged) return state;
      HALT.arm();
      return { ...state, armed: true, halted: false, haltReason: null };
    case 'halt': {
      // A stop stops something: with nothing armed and nothing latched there is nothing to halt.
      if (!state.armed && !state.halted) return state;
      const reason = intent.reason ?? 'a person pressed the stop';
      if (!HALT.isActive) HALT.arm();
      HALT.halt(reason);
      return { ...state, armed: false, halted: true, haltReason: HALT.reason ?? reason };
    }
    case 'clear-halt':
      HALT.acknowledge();
      return { ...state, halted: false, haltReason: null };
  }
}
