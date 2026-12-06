// @vitest-environment jsdom
/**
 * The stand-in badge (B8).
 *
 * One surface, one claim: a surface exercised with a stand-in says so in the same words everywhere,
 * and a real surface does not wear it. The render tests pin it on the Deploy station (a mock target)
 * and on a watched run that is a capture fixture, and pin its absence on a watched run that is not.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StandInBadge, STANDIN_TEXT } from '../src/renderer/src/components/StandInBadge.tsx';
import { DeployStation } from '../src/renderer/src/stations/deploy/DeployStation.tsx';
import { MOCK_TARGET, type DeployState } from '../src/renderer/src/stations/deploy/deploy.ts';
import { WatchList } from '../src/renderer/src/stations/train/WatchRun.tsx';
import { watchFromHash } from '../src/renderer/src/stations/train/watch-fixtures.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

const STATE: DeployState = {
  target: MOCK_TARGET,
  envelope: null,
  envelopeFindings: [],
  compatibility: { ok: true, fields: [] },
  dryRun: null,
  acknowledged: false,
  armed: false,
  halted: false,
  haltReason: null,
  policy: null,
};

describe('the stand-in badge', () => {
  it('uses the fixed words and an accessible explanation', () => {
    act(() => root.render(<StandInBadge />));
    const badge = container.querySelector('[data-standin="unverified"]');
    expect(badge?.textContent).toBe('Stand-in tested · Unverified on hardware');
    expect(badge?.getAttribute('title')).toMatch(/has not been run against a physical robot/);
    expect(STANDIN_TEXT).toBe('Stand-in tested · Unverified on hardware');
  });

  it('is on the Deploy station, which targets a mock controller', () => {
    act(() => root.render(<DeployStation state={STATE} />));
    expect(container.querySelector('[data-simulated="simulated deployment"]')).not.toBeNull();
    expect(container.querySelector('[data-standin="unverified"]')?.textContent).toBe(STANDIN_TEXT);
  });

  it('is on a watched run that is a fixture, and not on one that is not', () => {
    const fixture = watchFromHash('#watch=demo');
    expect(fixture).not.toBeNull();
    act(() => root.render(<WatchList views={fixture!} onRemove={() => undefined} />));
    expect(container.querySelector('[data-standin="unverified"]')).not.toBeNull();

    const real = fixture!.map((view) => ({ ...view, runDir: '/runs/diffusion-pusht', name: 'diffusion-pusht' }));
    act(() => root.render(<WatchList views={real} onRemove={() => undefined} />));
    expect(container.querySelector('[data-standin="unverified"]')).toBeNull();
  });
});
