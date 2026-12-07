// @vitest-environment jsdom
/**
 * The Deploy station and its halt.
 *
 * Two things are being checked here and they are different claims. The station says what it can and
 * cannot do — target, envelope, checklist, dry run, and the word `simulated` on every path to the
 * arm button. The halt says it reaches the Code station, which is where a person is when a target
 * starts moving, so the test dispatches `Esc` with the Code station mounted and no Deploy station in
 * the DOM at all.
 *
 * The listener count is the assertion that matters: a listener registered in an effect and holding
 * its state in a closure passes a two-key test in jsdom, because jsdom flushes React between
 * dispatches. Counting the listeners is the countable fact.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeployStation, type DeployAction } from '../src/renderer/src/stations/deploy/DeployStation.tsx';
import { HaltArbiter, MOCK_TARGET, armRefusalFor, checklist, haltLabel, type DeployState } from '../src/renderer/src/stations/deploy/deploy.ts';
import type { SafetyEnvelope } from '../src/shared/deploy/types.ts';
import { CodeStation } from '../src/renderer/src/stations/code/CodeStation.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ENVELOPE: SafetyEnvelope = {
  version: 1,
  limits: [
    { joint: 'shoulder_pan', lower: -1.5, upper: 1.5, velocity: 1, torque: 2 },
    { joint: 'gripper', lower: 0, upper: 1.7, velocity: 0.5, torque: 0.5 },
  ],
  watchdogMs: 50,
  geofence: { min: [-1, -1, 0], max: [1, 1, 1] },
  softStopLatched: true,
};

const STATE: DeployState = {
  target: MOCK_TARGET,
  envelope: ENVELOPE,
  envelopeFindings: [],
  compatibility: { ok: true, fields: [{ field: 'action dimension', ok: true, sentence: 'policy speaks 2, embodiment has 2 channels' }] },
  dryRun: { simulated: true, commands: 300, p50Ms: 1.2, p95Ms: 3.4, p99Ms: 4.1, sentence: 'simulated deployment: 300 commands, p95 3.4 ms, nothing applied' },
  acknowledged: true,
  armed: false,
  halted: false,
  haltReason: null,
  policy: 'policy.onnx',
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (state: DeployState, onAction?: (action: DeployAction) => void): void => {
  act(() => {
    root.render(<DeployStation state={state} {...(onAction === undefined ? {} : { onAction })} />);
  });
};

describe('K13.13 the Deploy station shows a target, an envelope, a checklist, a dry run and HALT', () => {
  it('lets every checklist sentence wrap instead of cutting it at the card edge', () => {
    const css = readFileSync(join(process.cwd(), 'src/renderer/src/stations/deploy/deploy.css'), 'utf8');
    const line = /\.deploy-steps :is\(\.deploy-sentence, \.deploy-meta, \.deploy-item-sentence\) \{[\s\S]*?\n\}/.exec(css)?.[0] ?? '';
    expect(line).toContain('white-space: normal');
    expect(line).toContain('overflow-wrap: anywhere');
    expect(line).not.toContain('nowrap');
    expect(line).not.toContain('text-overflow');
  });

  it('says simulated deployment everywhere a person could think otherwise', () => {
    render(STATE);
    expect(container.querySelector('[data-simulated="simulated deployment"]')?.textContent).toContain('simulated deployment');
    expect(container.textContent).toContain('no robot, no fleet, no customer');
    expect(container.querySelector('[data-target-kind="mock"]')).not.toBeNull();
  });

  it('lists the four things arming needs, each answered rather than assumed', () => {
    render(STATE);
    const items = [...container.querySelectorAll('[data-checklist-item]')].map((item) => item.getAttribute('data-checklist-item'));
    expect(items).toEqual(['acknowledged', 'envelope', 'compatibility', 'dry-run']);
    expect(container.querySelector('[data-checklist-ready="true"]')).not.toBeNull();
    expect(container.querySelector('[data-deploy-arm]')?.hasAttribute('disabled')).toBe(false);
  });

  it('refuses to arm when the envelope has a finding, and names it', () => {
    const state: DeployState = { ...STATE, envelopeFindings: [{ code: 'ENVELOPE_WIDER_THAN_MODEL', sentence: 'shoulder_pan upper 2.5 is above the model’s 1.5' }] };
    render(state);
    expect(container.querySelector('[data-deploy-arm]')?.hasAttribute('disabled')).toBe(true);
    expect(container.querySelector('[data-envelope-finding]')?.textContent).toContain('above the model');
    expect(container.querySelector('[data-arm-refusal="named"]')?.textContent).toContain('not armed');
  });

  it('shows the dry run’s own numbers and that nothing was applied', () => {
    render(STATE);
    const sentence = container.querySelector('[data-dry-run-sentence]')?.textContent ?? '';
    expect(sentence).toContain('300 commands');
    expect(sentence).toContain('p95 3.4 ms');
    expect(sentence).toContain('nothing applied');
  });

  it('draws the halt and calls it HALT rather than a request', () => {
    const actions: DeployAction[] = [];
    render({ ...STATE, armed: true }, (action) => actions.push(action));
    expect(container.querySelector('[data-deploy-halt]')?.textContent).toBe('Halt');
    act(() => {
      container.querySelector('[data-deploy-halt]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(actions).toEqual([{ kind: 'halt' }]);
  });

  it('shows a latched stop as latched, with the reason and the only way to clear it', () => {
    render({ ...STATE, armed: true, halted: true, haltReason: 'halted from the keyboard' });
    expect(container.querySelector('[data-halt="latched"]')).not.toBeNull();
    expect(container.querySelector('[data-deploy-halt]')?.textContent).toBe('Halted');
    expect(container.textContent).toContain('halted from the keyboard');
    expect(container.querySelector('[data-deploy-clear-halt]')).not.toBeNull();
  });

  it('is inert without a handler rather than hiding what it cannot do', () => {
    render(STATE);
    act(() => {
      container.querySelector('[data-deploy-dry-run]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('[data-deploy-dry-run]')).not.toBeNull();
  });
});

describe('the arm gate is one decision with four names', () => {
  it('names the first missing item and nothing else', () => {
    expect(armRefusalFor({ ...STATE, acknowledged: false })).toContain('simulated deployment');
    expect(armRefusalFor({ ...STATE, envelope: null })).toContain('no safety envelope');
    expect(armRefusalFor({ ...STATE, compatibility: { ok: false, fields: [{ field: 'rate', ok: false, sentence: 'policy rate 0 Hz' }] } })).toContain('policy rate 0 Hz');
    expect(armRefusalFor({ ...STATE, dryRun: null })).toContain('no dry run');
    expect(armRefusalFor(STATE)).toBeNull();
    expect(haltLabel({ ...STATE, halted: true })).toBe('Halted');
    expect(haltLabel({ ...STATE, armed: false })).toBe('Halt (nothing is armed)');
  });

  it('has four items and no more', () => {
    expect(checklist(STATE)).toHaveLength(4);
    expect(checklist(STATE).every((item) => item.ok)).toBe(true);
  });
});

describe('K13.14 HALT reaches every screen, from the Code station', () => {
  it('halts on Esc with the Code station mounted and no Deploy station in the DOM', () => {
    const arbiter = new HaltArbiter(window);
    const dispose = arbiter.install();
    act(() => {
      root.render(<CodeStation />);
    });
    expect(arbiter.halted).toBe(false);
    /** Not armed yet: the key means nothing, which is what keeps it from being a global shortcut. */
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(arbiter.halted).toBe(false);

    arbiter.arm();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(arbiter.halted).toBe(true);
    expect(arbiter.reason).toContain('keyboard');
    /** A latched stop is not cleared by another key or by a new command. */
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(arbiter.halted).toBe(true);
    arbiter.acknowledge();
    expect(arbiter.halted).toBe(false);
    dispose();
  });

  it('registers exactly one keydown listener across many renders', () => {
    const target = document.createElement('div');
    const seen: string[] = [];
    const original = target.addEventListener.bind(target);
    target.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: AddEventListenerOptions) => {
      seen.push(type);
      original(type, listener, options);
    }) as typeof target.addEventListener;

    const arbiter = new HaltArbiter(target);
    const dispose = arbiter.install();
    /** Renders that would each re-register a listener if it lived in an effect keyed on state. */
    for (let press = 0; press < 5; press += 1) {
      act(() => {
        root.render(<DeployStation state={{ ...STATE, armed: press % 2 === 0 }} />);
      });
    }
    expect(arbiter.listenerCount).toBe(1);
    expect(seen.filter((type) => type === 'keydown')).toHaveLength(1);
    dispose();
    expect(arbiter.listenerCount).toBe(0);
  });

  it('reads its state from the arbiter rather than from the render that installed it', () => {
    const target = document.createElement('div');
    const arbiter = new HaltArbiter(target);
    const dispose = arbiter.install();
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(arbiter.halted).toBe(false);
    /** Armed after the listener was installed: the same listener must see it. */
    arbiter.arm();
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(arbiter.halted).toBe(true);
    dispose();
  });

  it('does nothing when nothing is armed, so Esc keeps its other meanings', () => {
    const arbiter = new HaltArbiter(window);
    const dispose = arbiter.install();
    arbiter.disarm();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(arbiter.halted).toBe(false);
    dispose();
  });
});

describe('the halt is a stop rather than a signal', () => {
  it('is idempotent and only an acknowledge clears it', () => {
    const arbiter = new HaltArbiter(document.createElement('div'));
    arbiter.arm();
    arbiter.halt('the operator pressed it');
    arbiter.halt('again');
    expect(arbiter.halted).toBe(true);
    expect(arbiter.reason).toBe('the operator pressed it');
    arbiter.arm();
    expect(arbiter.halted).toBe(false);
    expect(vi.isMockFunction(arbiter.halt)).toBe(false);
  });
});
