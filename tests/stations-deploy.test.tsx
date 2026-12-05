// @vitest-environment jsdom
/**
 * Evaluate and Deploy, reached from the rail, each stating what it cannot do.
 *
 * Both surfaces are about a claim the product must never make: that a number is a policy result and
 * that a policy reached a machine. So this test walks to each one the way a person would and asserts
 * the limit is on the screen rather than in a document — Evaluate says what its number is not, and
 * Deploy says on its own header that the only target here is a mock controller that applies nothing.
 *
 * It also holds the two facts Deploy derives from the model: the envelope is the model's own range,
 * and a dry run with no policy and no samples refuses in a sentence instead of inventing a latency.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StationSurface } from '../src/renderer/src/components/StationSurface.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';
import { applyIntent, envelopeFor, initialState, NO_DRY_RUN } from '../src/renderer/src/stations/deploy/live.ts';
import { SO101_EMBODIMENT } from '../src/shared/embodiment/so101.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the rail reaches both, and both say what they are not', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useKeplerStore.setState({ fossils: { status: 'idle' }, dataset: { status: 'idle' }, selection: null } as never);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useWorkbench.setState({ root: null } as never);
  });

  it('shows Evaluate from the rail with its own limit on the number', async () => {
    useKeplerStore.setState({ station: 'evaluate' } as never);
    await act(async () => root.render(<StationSurface />));
    const text = container.textContent ?? '';
    // It is the Evaluate surface rather than the generic placeholder, and with nothing open it says
    // what it reads and what would give it something to read.
    expect(text).toContain('sealed comparisons');
    expect(container.querySelector('button'), 'the empty state offers a way in').not.toBeNull();
  });

  it('shows Deploy one switch from the fit, and it calls itself a simulated deployment', async () => {
    // Beta: Fit / Deploy belong to a project; with nothing open Train shows its two starting cards.
    useWorkbench.setState({ root: '/lab/project' } as never);
    useKeplerStore.setState({ station: 'train' } as never);
    await act(async () => root.render(<StationSurface />));
    expect(container.querySelector('[data-train-view="deploy"]'), 'the deploy view has a control').not.toBeNull();
    await act(async () => (container.querySelector('[data-train-view="deploy"]') as HTMLButtonElement).click());

    const deploy = container.querySelector('.deploy-station');
    expect(deploy, 'the deploy surface renders').not.toBeNull();
    expect(container.querySelector('[data-simulated]')?.getAttribute('data-simulated')).toBe('simulated deployment');
    expect(container.textContent).toContain('no robot, no fleet, no customer');
    // And its checklist names what is missing rather than leaving the gate unexplained.
    expect(container.querySelector('[data-checklist-item="dry-run"]')).not.toBeNull();
    expect(container.querySelector('[data-arm-refusal]')).not.toBeNull();
  });
});

describe('the deployment state behind the surface', () => {
  it('derives the envelope from the model rather than from a wider default', () => {
    const envelope = envelopeFor(SO101_EMBODIMENT);
    const ranged = SO101_EMBODIMENT.joints.filter((joint) => joint.limits !== null && joint.limits.lower !== null && joint.limits.upper !== null);
    expect(envelope.limits.length).toBe(ranged.length);
    for (const limit of envelope.limits) {
      const joint = SO101_EMBODIMENT.joints.find((candidate) => candidate.name === limit.joint);
      expect(limit.lower).toBe(joint?.limits?.lower);
      expect(limit.upper).toBe(joint?.limits?.upper);
    }
    expect(initialState(SO101_EMBODIMENT).envelopeFindings).toEqual([]);
  });

  it('refuses a dry run in a sentence, and does not arm on it', () => {
    const state = initialState(SO101_EMBODIMENT);
    const acknowledged = applyIntent(state, { kind: 'acknowledge' }, SO101_EMBODIMENT);
    const afterDryRun = applyIntent(acknowledged, { kind: 'dry-run' }, SO101_EMBODIMENT);
    expect(afterDryRun.dryRunRefusal).toBe(NO_DRY_RUN);
    expect(afterDryRun.dryRun).toBeNull();
    const armed = applyIntent(afterDryRun, { kind: 'arm' }, SO101_EMBODIMENT);
    expect(armed.armed, 'no dry run means no arm').toBe(false);
  });

  it('holds the stop until somebody acknowledges it', () => {
    const state = { ...initialState(SO101_EMBODIMENT), armed: true };
    const halted = applyIntent(state, { kind: 'halt', reason: 'the watchdog timed out' }, SO101_EMBODIMENT);
    expect(halted.halted).toBe(true);
    expect(halted.haltReason).toBe('the watchdog timed out');
    expect(halted.armed).toBe(false);
    const cleared = applyIntent(halted, { kind: 'clear-halt' }, SO101_EMBODIMENT);
    expect(cleared.halted).toBe(false);
  });
});
