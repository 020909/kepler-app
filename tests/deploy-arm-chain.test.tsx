// @vitest-environment jsdom
/**
 * K13.23, the arm chain: acknowledge → validate → dry run → arm, through the reducer a person drives.
 *
 * The row this file answers was written from the built app: after acknowledging, validating and
 * pressing dry run, `compatibility` still read *no compatibility report has been produced* and the
 * arm button stayed disabled. Two different facts were wearing one word there.
 *
 * 1. `compatibility` was never produced by any intent, although `compatibility()` in
 *    `src/main/deploy/envelope.ts` computes exactly this report. That is a code defect, and the fix
 *    is an intent that produces the report from the policy the project loads.
 * 2. `dry-run` refuses, and it is right to: a dry run reports the mock controller's measured
 *    latency, and a project with no policy and no run has nothing to sample. Inventing p50/p95 here
 *    is the one thing this surface must never do, so the refusal stays and only its sentence is
 *    checked.
 *
 * The chain is therefore driven with the two facts a project can supply — a policy's IO contract
 * and a set of controller samples — and the assertions are on the real report and the real
 * histogram rather than on a snapshot of a screen.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DeployStation } from '../src/renderer/src/stations/deploy/DeployStation.tsx';
import { armRefusalFor, checklist, haltLabel } from '../src/renderer/src/stations/deploy/deploy.ts';
import { deployFromHash } from '../src/renderer/src/stations/deploy/deploy-fixtures.ts';
import { applyIntent, initialState, NO_DRY_RUN, NO_RUN_TO_SAMPLE } from '../src/renderer/src/stations/deploy/live.ts';
import { SO101_EMBODIMENT } from '../src/shared/embodiment/so101.ts';
import type { PolicyIo } from '../src/shared/deploy/types.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A policy shaped like the arm, which is what a project that trains one would hand the station. */
const POLICY_IO: PolicyIo = {
  actionDimension: SO101_EMBODIMENT.actionSpace.channels.length,
  unit: 'rad',
  rateHz: 50,
};

/** Samples of the mock controller's round trip, in milliseconds. A measurement, not a ceiling. */
const SAMPLES = [1.1, 1.4, 1.2, 1.9, 1.3, 1.5, 1.2, 1.6, 1.3, 1.4];

const CHAIN = (io: PolicyIo = POLICY_IO) => {
  let state = initialState(SO101_EMBODIMENT);
  state = applyIntent(state, { kind: 'select-policy', name: 'hold-50hz.onnx', io }, SO101_EMBODIMENT);
  state = applyIntent(state, { kind: 'acknowledge' }, SO101_EMBODIMENT);
  state = applyIntent(state, { kind: 'validate-envelope' }, SO101_EMBODIMENT);
  state = applyIntent(state, { kind: 'dry-run', evidence: { samples: SAMPLES, commands: 301 } }, SO101_EMBODIMENT);
  return state;
};

describe('K13.23 the arm chain is reachable when the project has a policy and a sampled run', () => {
  it('produces the compatibility report from the policy rather than leaving it null', () => {
    const state = CHAIN();
    expect(state.compatibility, 'a report exists').not.toBeNull();
    expect(state.compatibility?.ok).toBe(true);
    expect(state.compatibility?.fields.map((field) => field.field)).toEqual(['action dimension', 'unit', 'rate']);
  });

  it('computes the dry run over the controller samples instead of writing a refusal', () => {
    const state = CHAIN();
    expect(state.dryRunRefusal ?? null).toBeNull();
    expect(state.dryRun, 'a dry run result exists').not.toBeNull();
    expect(state.dryRun?.simulated).toBe(true);
    expect(state.dryRun?.commands).toBe(301);
    /** The percentiles come from the samples: inside their range, and ordered. */
    const p50 = state.dryRun?.p50Ms ?? -1;
    const p95 = state.dryRun?.p95Ms ?? -1;
    expect(p50).toBeGreaterThanOrEqual(Math.min(...SAMPLES));
    expect(p50).toBeLessThanOrEqual(Math.max(...SAMPLES));
    expect(p95).toBeGreaterThanOrEqual(p50);
    expect(state.dryRun?.sentence).toContain('nothing applied');
  });

  it('arms on four passed items and then halts', () => {
    const armed = applyIntent(CHAIN(), { kind: 'arm' }, SO101_EMBODIMENT);
    expect(checklist(armed).every((item) => item.ok)).toBe(true);
    expect(armRefusalFor(armed)).toBeNull();
    expect(armed.armed).toBe(true);
    expect(haltLabel(armed)).toBe('Halt');

    const halted = applyIntent(armed, { kind: 'halt', reason: 'a person pressed the stop' }, SO101_EMBODIMENT);
    expect(halted.halted).toBe(true);
    expect(halted.armed).toBe(false);
    expect(haltLabel(halted)).toBe('Halted');
  });

  it('refuses to arm when the policy speaks a different action dimension, and names the field', () => {
    const state = CHAIN({ ...POLICY_IO, actionDimension: POLICY_IO.actionDimension + 1 });
    expect(state.compatibility?.ok).toBe(false);
    const refusal = armRefusalFor(state);
    expect(refusal).toContain('not armed');
    expect(refusal).toContain(`policy speaks ${POLICY_IO.actionDimension + 1}`);
    const armed = applyIntent(state, { kind: 'arm' }, SO101_EMBODIMENT);
    expect(armed.armed).toBe(false);
  });
});

describe('K13.23 the refusals that keep the chain closed name what is missing', () => {
  it('refuses the dry run with no policy at all', () => {
    const acknowledged = applyIntent(initialState(SO101_EMBODIMENT), { kind: 'acknowledge' }, SO101_EMBODIMENT);
    const pressed = applyIntent(acknowledged, { kind: 'dry-run' }, SO101_EMBODIMENT);
    expect(pressed.dryRun).toBeNull();
    expect(pressed.dryRunRefusal).toBe(NO_DRY_RUN);
    expect(armRefusalFor(pressed)).toContain('no policy is loaded');
  });

  it('refuses the dry run when a policy is loaded but no run was sampled', () => {
    let state = applyIntent(initialState(SO101_EMBODIMENT), { kind: 'select-policy', name: 'hold-50hz.onnx', io: POLICY_IO }, SO101_EMBODIMENT);
    state = applyIntent(state, { kind: 'dry-run' }, SO101_EMBODIMENT);
    expect(state.dryRun).toBeNull();
    expect(state.dryRunRefusal).toBe(NO_RUN_TO_SAMPLE);
  });
});

describe('K13.23 the halt a person cannot reach yet, as a labelled fixture', () => {
  it('drives the real reducer to a latched stop and says it is a fixture', () => {
    const state = deployFromHash('#deploy=halt', SO101_EMBODIMENT);
    expect(state, 'the hash names a fixture').not.toBeNull();
    expect(state?.fixture).toBe(true);
    expect(state?.halted).toBe(true);
    expect(state?.armed).toBe(false);
    expect(state?.haltReason).toContain('watchdog');
    expect(state?.dryRun).not.toBeNull();
    /** The fixture does not reach any state a live project cannot reach. */
    expect(state?.compatibility?.ok).toBe(true);
  });

  it('ignores a hash that names no fixture', () => {
    expect(deployFromHash('#dataset=/tmp/x', SO101_EMBODIMENT)).toBeNull();
    expect(deployFromHash('#deploy=nonsense', SO101_EMBODIMENT)).toBeNull();
  });

  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('draws the latched stop and labels the frame a fixture, with the simulated line intact', () => {
    const state = deployFromHash('#deploy=halt', SO101_EMBODIMENT);
    if (state === null) throw new Error('the fixture is missing');
    act(() => {
      root.render(<DeployStation state={state} />);
    });
    expect(container.querySelector('[data-deploy-state="halted"]')).not.toBeNull();
    expect(container.querySelector('[data-deploy-halt]')?.textContent).toBe('Halted');
    expect(container.querySelector('[data-deploy-source="fixture"]')).not.toBeNull();
    expect(container.querySelector('[data-deploy-fixture="recorded"]')?.textContent).toContain('built by a fixture');
    expect(container.textContent).toContain('no robot, no fleet, no customer');
  });

  it('shows the no-policy sentence on the live surface, with the arm control closed', () => {
    act(() => {
      root.render(<DeployStation state={initialState(SO101_EMBODIMENT)} />);
    });
    const compatibility = container.querySelector('[data-checklist-item="compatibility"]')?.textContent ?? '';
    expect(compatibility).toContain('no policy is loaded');
    expect(container.querySelector('[data-deploy-arm]')?.hasAttribute('disabled')).toBe(true);
    expect(container.querySelector('.deploy-station')?.getAttribute('data-deploy-source')).toBe('live');
    expect(container.querySelector('[data-deploy-fixture]')).toBeNull();
    /** The gate names the first thing missing, in the order a person does them. */
    const first = container.querySelector('[data-arm-refusal]')?.textContent ?? '';
    expect(first).toContain('nobody has acknowledged');
    act(() => {
      root.render(<DeployStation state={applyIntent(initialState(SO101_EMBODIMENT), { kind: 'acknowledge' }, SO101_EMBODIMENT)} />);
    });
    const refusal = container.querySelector('[data-arm-refusal]')?.textContent ?? '';
    expect(refusal).toContain('no policy is loaded');
  });
});
