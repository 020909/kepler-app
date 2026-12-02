/**
 * The latched stop a person cannot reach yet, built by the reducer a person drives.
 *
 * `arm` cannot close in this beta: nothing loads a policy, so the compatibility row and the dry run
 * both refuse and the stop reads *HALT (nothing is armed)*. The latch behind the button is real —
 * `tests/deploy-station.test.tsx` counts its one listener and `deploy-gate.test.ts` times a hundred
 * of them — so the honest way to photograph it is a fixture that says so on the frame.
 *
 * This is the same chain a project would drive: select the policy, acknowledge, validate, dry run
 * over the controller's samples, arm, halt. The policy's IO contract is the model's own action
 * space rather than a number typed here, and the samples are this fixture's. The state comes back
 * `fixture: true`, and `DeployStation` prints that in words beside the simulated-deployment line.
 */
import { watchdogHalt } from '../../../../main/deploy/envelope.ts';
import type { Embodiment } from '../../../../shared/embodiment/types.ts';
import type { DeployState } from './deploy';
import { applyIntent, initialState } from './live';

export const DEPLOY_FIXTURES = ['halt'] as const;
export type DeployFixtureName = (typeof DEPLOY_FIXTURES)[number];

/** Round trips against the mock controller, in milliseconds. The fixture's own numbers. */
const FIXTURE_SAMPLES = [1.3, 1.1, 1.6, 1.4, 1.2, 1.8, 1.5, 1.3, 1.4, 1.2];

/** The heartbeat age that closes the latch, past the envelope's own watchdog. */
const FIXTURE_HEARTBEAT_AGE_MS = 120;

/** The fixture a hash names, or null. `#deploy=halt` is the only one. */
export function deployFixtureFromHash(hash: string): DeployFixtureName | null {
  const name = new URLSearchParams(hash.replace(/^#/, '')).get('deploy');
  return DEPLOY_FIXTURES.find((candidate) => candidate === name) ?? null;
}

export function deployFixture(name: DeployFixtureName, model: Embodiment): DeployState {
  if (name !== 'halt') throw new Error(`unknown deploy fixture ${name}`);
  let state = initialState(model);
  state = applyIntent(
    state,
    {
      kind: 'select-policy',
      name: 'fixture-hold.onnx',
      io: {
        actionDimension: model.actionSpace.channels.length,
        unit: model.actionSpace.channels[0]?.unit ?? 'rad',
        rateHz: 50,
      },
    },
    model,
  );
  state = applyIntent(state, { kind: 'acknowledge' }, model);
  state = applyIntent(state, { kind: 'validate-envelope' }, model);
  state = applyIntent(state, { kind: 'dry-run', evidence: { samples: FIXTURE_SAMPLES, commands: 300 } }, model);
  state = applyIntent(state, { kind: 'arm' }, model);
  const watchdog = watchdogHalt(FIXTURE_HEARTBEAT_AGE_MS, state.envelope?.watchdogMs ?? 100);
  state = applyIntent(state, { kind: 'halt', reason: watchdog.sentence }, model);
  return { ...state, fixture: true };
}

/** The fixture an open page's hash asks for, or null, so the station's own state is the default. */
export function deployFromHash(hash: string, model: Embodiment): DeployState | null {
  const name = deployFixtureFromHash(hash);
  return name === null ? null : deployFixture(name, model);
}
