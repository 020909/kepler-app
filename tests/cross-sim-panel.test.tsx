// @vitest-environment jsdom
/**
 * The cross-simulator panel: a link selector, the divergence plot with its first-divergence marker,
 * the two regime cards, the model-loss card and the heatmap.
 *
 * The report is a fixture built from numbers the real run produced (the Panda pair measured in
 * `docs/cross-sim.md`), so the panel is tested against a shape the worker actually returns rather
 * than a convenient one. Nothing here steps a model: this is the surface, and the physics is proved
 * in `tests/cross-sim-replay.test.ts`.
 *
 * The heatmap assertion is a node count, not a colour: selecting a deeper link must add nodes,
 * because a heatmap that recolours the same boxes is a heatmap that tells nobody which link moved.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CrossSimPanel } from '../src/renderer/src/stations/compare/CrossSimPanel.tsx';
import type { CrossSimReport, SolverConfig } from '../src/shared/simulator-cross-sim.ts';
import type { ModelLossReport } from '../src/main/sim/model-loss.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const newton: SolverConfig = { name: 'newton-euler', solver: 'newton', integrator: 'euler', iterations: 100, timestep: 0.002 };
const cg: SolverConfig = { name: 'cg-rk4', solver: 'cg', integrator: 'rk4', iterations: 20, timestep: 0.002 };

function series(peak: number): CrossSimReport['links'][number]['series'] {
  return Array.from({ length: 20 }, (_, index) => ({
    t: (index + 1) * 0.01,
    position: (peak * (index + 1)) / 20,
    angle: (peak * (index + 1)) / 40,
    leftContacts: index > 12 ? 1 : 0,
    rightContacts: index > 12 ? 1 : 0,
  }));
}

const REPORT: CrossSimReport = {
  kind: 'solver-variant',
  model: '/lab/menagerie/franka_emika_panda/scene.xml',
  format: 'mjcf',
  left: newton,
  right: cg,
  seconds: 2,
  frames: 200,
  tolerance: 1e-3,
  angleTolerance: 1e-3,
  maxDivergence: 0.02284,
  firstDivergenceT: 0.01,
  tree: [
    { link: 'link1', parent: 'world' },
    { link: 'link2', parent: 'link1' },
    { link: 'link3', parent: 'link2' },
    { link: 'link4', parent: 'link3' },
    { link: 'left_finger', parent: 'link7' },
  ],
  links: [
    {
      link: 'link1', maxPositionError: 0, maxAngleError: 0.053, firstDivergenceT: 0.01, firstDivergenceFrame: 0,
      contactCountAtFirst: 0, contactCountAtFirstRight: 0, series: series(0.0001), seriesStride: 1,
    },
    {
      link: 'link4', maxPositionError: 0.00328, maxAngleError: 0.0386, firstDivergenceT: 0.06, firstDivergenceFrame: 5,
      contactCountAtFirst: 1, contactCountAtFirstRight: 2, series: series(0.00328), seriesStride: 1,
    },
    {
      link: 'left_finger', maxPositionError: 0.02284, maxAngleError: 0.0409, firstDivergenceT: 0.02, firstDivergenceFrame: 1,
      contactCountAtFirst: 0, contactCountAtFirstRight: 0, series: series(0.02284), seriesStride: 1,
    },
  ],
  worst: {
    link: 'left_finger', maxPositionError: 0.02284, maxAngleError: 0.0409, firstDivergenceT: 0.02, firstDivergenceFrame: 1,
    contactCountAtFirst: 0, contactCountAtFirstRight: 0, series: series(0.02284), seriesStride: 1,
  },
  engine: {
    left: { name: 'newton-euler', contacts: 0, iterations: 100, timestep: 0.002, startEnergy: 89.609275, endEnergy: 89.251712, energyDrift: -0.357563 },
    right: { name: 'cg-rk4', contacts: 0, iterations: 20, timestep: 0.002, startEnergy: 89.610268, endEnergy: 89.283817, energyDrift: -0.326451 },
  },
  budget: { perEngineMs: 60_000, totalMs: 120_000, elapsedMs: 4_866 },
  leftHash: 'aaa',
  rightHash: 'bbb',
  sentence: 'solver variant, not a second engine: newton-euler and cg-rk4 first differ past 1.00 mm at link1, t=0.010 s (frame 0, 0 left / 0 right contacts)',
};

const LOSS: ModelLossReport = {
  kind: 'model-loss',
  urdfPath: '/lab/urdf/panda/model.urdf',
  mjcfPath: '/lab/menagerie/franka_emika_panda/panda.xml',
  totalMass: { urdf: 16.734, mjcf: 17.452, deltaPct: -4.1 },
  geoms: { urdf: 11, mjcf: 81 },
  joints: { urdf: 9, mjcf: 9 },
  links: [],
  unmatched: { urdfOnly: [], mjcfOnly: ['link0', 'hand'] },
  findings: [
    {
      link: 'link2', field: 'mass', urdf: 3.0043, mjcf: 0.6469, deltaPct: 364.4,
      sentence: 'link2: the URDF declares 3.0043 kg and the MJCF 0.6469 kg, 364.4% apart',
    },
  ],
  largest: { link: 'link2', field: 'mass', urdf: 3.0043, mjcf: 0.6469, deltaPct: 364.4, sentence: 'link2: the URDF declares 3.0043 kg and the MJCF 0.6469 kg, 364.4% apart' },
  sentence: 'model difference, not an engine difference: the URDF and the MJCF disagree on 9 of 9 matched links, 27 named differences, largest mass on link2 at 364.4%',
};

describe('the cross-simulator panel', () => {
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

  it('says it is a solver variant before it says anything else', () => {
    act(() => root.render(<CrossSimPanel report={null} />));
    expect(container.textContent).toContain('solver variant, not a second engine');
    expect(container.textContent).toContain('No comparison yet');
    expect(container.querySelector('section')?.getAttribute('aria-label')).toBe('solver variant, not a second engine');
  });

  it('renders the report, the sentence, both regime cards and the first-divergence marker', () => {
    act(() => root.render(<CrossSimPanel report={REPORT} modelLoss={LOSS} />));
    expect(container.textContent).toContain('first differ past 1.00 mm');
    expect(container.textContent).toContain('newton-euler');
    expect(container.textContent).toContain('cg-rk4');
    expect(container.textContent).toContain('-0.3576 J');
    expect(container.textContent).toContain('Model difference, not an engine difference');
    expect(container.textContent).toContain('364.4% apart');
    expect(container.querySelector('[data-testid="first-divergence"]')).not.toBeNull();
    expect(container.querySelector('.cross-sim-series')?.getAttribute('points') ?? '').not.toBe('');
  });

  it('changes the heatmap node count when the selection changes', () => {
    act(() => root.render(<CrossSimPanel report={REPORT} />));
    const heatmap = (): Element | null => container.querySelector('[data-testid="heatmap"]');
    // The worst link is selected first: left_finger -> link7 is not in the tree, so one node.
    const first = Number(heatmap()?.getAttribute('data-nodes'));
    expect(first).toBeGreaterThan(0);
    const links = [...container.querySelectorAll('.cross-sim-link')];
    const link4 = links.find((node) => node.textContent?.includes('link4'));
    expect(link4).toBeDefined();
    act(() => (link4 as HTMLButtonElement).click());
    const second = Number(heatmap()?.getAttribute('data-nodes'));
    expect(second).toBeGreaterThan(first);
    expect(container.querySelectorAll('.cross-sim-node')).toHaveLength(second);
    expect(container.textContent).toContain('link4');
  });

  it('names the selected link in the plot caption', () => {
    act(() => root.render(<CrossSimPanel report={REPORT} />));
    const links = [...container.querySelectorAll('.cross-sim-link')];
    const link1 = links.find((node) => node.textContent?.includes('link1')) as HTMLButtonElement;
    act(() => link1.click());
    expect(container.textContent).toContain('link1: 0.00 mm');
    expect(container.textContent).toContain('first past tolerance at t=0.010 s');
  });
});
