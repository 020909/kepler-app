// @vitest-environment jsdom
/**
 * The physics lie panel: one finding, three surfaces, and the copy a person reads.
 *
 * K5's first half is already in the product: the discovery scan writes its diagnostics into one
 * store, the panel groups them, the editor draws a marker from the same row, and the 3D view takes
 * its selected link from the same finding. This test is the proof that all three read one fixture
 * rather than three, and the audit that the words on it obey DESIGN.md's first rule.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspacePanel } from '../src/renderer/src/stations/code/WorkspacePanel.tsx';
import { workspaceMarkers } from '../src/renderer/src/stations/code/workspace-markers.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';
import { useWorkspaceDiagnostics } from '../src/renderer/src/state/workspace-diagnostics.ts';
import type { WorkspaceScanView } from '../src/shared/discovery.ts';
import type { Embodiment } from '../src/shared/embodiment/types.ts';
import type { WorkspaceDiagnostic } from '../src/shared/workspace.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const scope = { scope: 'source' as const, stream: null, upAxis: 'z' as const, handedness: 'right' as const, quaternionOrder: 'xyzw' as const, angleUnit: 'rad' as const, lengthUnit: 'm' as const, timeUnit: 's' as const, cameraFrame: null, provenance: { source: 'parsed' as const, file: 'project/robot.urdf', line: 1 } };

/** One link named by both the finding and the model, with a mass a person can read. */
const LINK = 'shoulder';

const EMBODIMENT: Embodiment = {
  schema: 'kepler.embodiment.v1',
  id: 'arm',
  name: 'arm',
  kind: 'arm',
  rootFrame: LINK,
  links: [{
    name: LINK,
    role: 'dynamic',
    inertial: { mass: 1.2, centerOfMass: [0, 0, 0], inertia: [[0.01, 0, 0], [0, 0.01, 0], [0, 0, 0.01]] },
    visuals: [{ name: 'shoulder-visual', geometry: { kind: 'box', size: [0.1, 0.1, 0.1] }, origin: { translation: [0, 0, 0], rotation: { x: 0, y: 0, z: 0, w: 1 } }, provenance: { source: 'parsed', file: 'project/robot.urdf', line: 1 } }],
    collisions: [{ name: 'shoulder-collision', geometry: { kind: 'box', size: [0.1, 0.1, 0.1] }, origin: { translation: [0, 0, 0], rotation: { x: 0, y: 0, z: 0, w: 1 } }, provenance: { source: 'parsed', file: 'project/robot.urdf', line: 1 } }],
    provenance: { source: 'parsed', file: 'project/robot.urdf', line: 1 },
  }],
  joints: [],
  tools: [],
  sensors: [],
  actuators: [],
  observations: { channels: [], rateHz: null, provenance: { source: 'parsed', file: 'project/robot.urdf', line: 1 } },
  actions: { channels: [], rateHz: null, provenance: { source: 'parsed', file: 'project/robot.urdf', line: 1 } },
  conventions: [scope],
  capabilities: [],
  unsupported: [],
  provenance: { source: 'parsed', file: 'project/robot.urdf', line: 1 },
};

const DEGREES_LIE: WorkspaceDiagnostic = {
  id: 'diagnostic:units',
  status: 'found',
  evidence: [{ file: 'project/robot.urdf', line: 7 }],
  reason: 'a limit above 2π is almost certainly degrees',
  code: 'UNITS_SUSPECT_DEGREES',
  severity: 'warning',
  subject: LINK,
  physicalFix: { kind: 'joint-angle-unit', joint: LINK, unit: 'deg' },
  message: `${LINK} limit 170 is above 2π while the source declares radians`,
};

const MASS_ERROR: WorkspaceDiagnostic = {
  id: 'diagnostic:mass',
  status: 'found',
  evidence: [{ file: 'project/robot.urdf', line: 44 }],
  reason: 'a free body with mass -1 kg is not a body',
  code: 'MASS_MISSING_DYNAMIC',
  severity: 'error',
  subject: 'wrist',
  message: 'wrist is dynamic and has no mass',
};

function viewOf(diagnostics: readonly WorkspaceDiagnostic[]): WorkspaceScanView {
  return {
    report: {
      schema: 'kepler.workspace.v0.1',
      root: '/lab',
      generatedAt: '2026-12-02T00:00:00.000Z',
      robots: [],
      sensors: [],
      datasets: [],
      worlds: [],
      simulators: [],
      policies: [],
      commands: [],
      compute: [],
      unknowns: [],
      diagnostics,
      bounds: { filesScanned: 2, filesSkipped: 0, bytesRead: 64, seconds: 0.1, skipped: [], cancelled: false },
    },
    embodiments: [EMBODIMENT],
  };
}

describe('the physics lie panel', () => {
  let container: HTMLDivElement;
  let root: Root;
  let view: WorkspaceScanView;

  beforeEach(() => {
    view = viewOf([DEGREES_LIE, MASS_ERROR]);
    (window as unknown as { kepler: unknown }).kepler = {
      workspaceScan: vi.fn(async () => view),
      workspaceProbeStatus: vi.fn(async () => ({ state: 'ok', sentence: 'the last live probe read 3 events', checkedAt: '2026-12-02T00:00:00.000Z' })),
      readProjectFile: vi.fn(async ({ file }: { file: string }) => ({ path: file, text: '', bytes: 0 })),
      previewOverlayFix: vi.fn(async () => ({ path: 'overrides.joints.shoulder.angle_unit', before: null, after: 'overrides: {}' })),
      applyOverlayFix: vi.fn(async () => ({ text: 'overrides: {}', undo: { previous: null, written: 'overrides: {}' } })),
      undoOverlayFix: vi.fn(async () => undefined),
    };
    useWorkbench.setState({ root: '/lab', tree: null, tabs: [], active: 'project/robot.urdf', reveal: null });
    localStorage.clear();
    useWorkspaceDiagnostics.setState({ diagnostics: [], embodiments: [] });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as unknown as { kepler?: unknown }).kepler;
    useWorkbench.setState({ root: null, tree: null, tabs: [], active: null, reveal: null });
    useWorkspaceDiagnostics.setState({ diagnostics: [], embodiments: [] });
  });

  const render = async (next: WorkspaceScanView = view): Promise<void> => {
    (window.kepler as unknown as { workspaceScan: ReturnType<typeof vi.fn> }).workspaceScan = vi.fn(async () => next);
    await act(async () => { root.render(<WorkspacePanel />); });
    await act(async () => { await Promise.resolve(); });
  };

  it('renders one finding in the panel, as an editor marker and as the 3D selection from one fixture', async () => {
    await render();
    const rows = [...container.querySelectorAll('[data-workspace-diagnostic]')].map((node) => node.getAttribute('data-workspace-diagnostic'));
    expect(rows).toEqual(['diagnostic:units', 'diagnostic:mass']);

    const stored = useWorkspaceDiagnostics.getState().diagnostics;
    expect(stored.map((diagnostic) => diagnostic.id)).toEqual(['diagnostic:units', 'diagnostic:mass']);
    const markers = workspaceMarkers(stored, 'project/robot.urdf', { Error: 8, Warning: 4, Info: 2 });
    expect(markers).toHaveLength(2);
    expect(markers.map((marker) => marker.startLineNumber)).toEqual([7, 44]);

    const physical = container.querySelector('[data-physical-selection]');
    expect(physical?.textContent).toContain(LINK);
    expect(container.querySelector('[data-physical-mass]')?.getAttribute('data-physical-mass')).toBe(LINK);
  });

  it('groups findings by severity and file with a count per group', async () => {
    const third: WorkspaceDiagnostic = { ...DEGREES_LIE, id: 'diagnostic:quat', code: 'QUAT_NOT_UNIT', message: 'a quaternion is not unit length' };
    await render(viewOf([DEGREES_LIE, third, MASS_ERROR]));
    const groups = [...container.querySelectorAll('[data-finding-group]')];
    expect(groups.map((group) => group.getAttribute('data-finding-group'))).toEqual([
      'warning:project/robot.urdf',
      'error:project/robot.urdf',
    ]);
    expect(groups.map((group) => group.querySelector('.workspace-finding-count')?.textContent)).toEqual(['2', '1']);
    for (const group of groups) {
      expect(group.querySelector('.workspace-finding-group-head .workspace-path')?.textContent).toBe('project/robot.urdf');
    }
  });

  it('reads the selected link mass in kilograms with tabular figures', async () => {
    await render();
    expect(container.querySelector('[data-physical-mass]')?.textContent).toBe('1.2 kg');
    const css = readFileSync(path.resolve(import.meta.dirname, '../src/renderer/src/stations/code/workspace.css'), 'utf8');
    const rule = css.slice(css.indexOf('.workspace-physical-mass {'));
    expect(rule.slice(0, rule.indexOf('}'))).toContain('font-variant-numeric: tabular-nums');
  });

  it('remembers the severity filter per project across a remount and clears it for another project', async () => {
    await render();
    const warn = container.querySelector('[data-workspace-filter="warning"]') as HTMLButtonElement;
    await act(async () => { warn.click(); });
    expect(warn.getAttribute('aria-pressed')).toBe('true');

    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(container.querySelector('[data-workspace-filter="warning"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('kepler.workspace.filter./lab')).toBe('warning');

    act(() => root.unmount());
    useWorkbench.setState({ root: '/other', tree: null, tabs: [], active: null, reveal: null });
    root = createRoot(container);
    await render();
    expect(container.querySelector('[data-workspace-filter="all"]')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('reads an empty list as No physical findings rather than a zero', async () => {
    await render(viewOf([]));
    expect(container.querySelector('[data-workspace-findings-empty]')?.textContent).toBe('No physical findings');
    expect(container.querySelector('[data-workspace-diagnostics]')).toBeNull();
    expect(container.querySelector('[data-workspace-filter="all"]')).toBeNull();
  });

  it('keeps every label on the panel at three words or fewer', async () => {
    await render();
    const labels = [...container.querySelectorAll('button, .workspace-title, .workspace-label')]
      .map((node) => (node.textContent ?? '').replace(/\s+/g, ' ').trim())
      .filter((text) => text !== '');
    expect(labels.length).toBeGreaterThan(6);
    for (const label of labels) {
      const words = label.split(' ').filter((word) => !/^\d+$/.test(word));
      expect(words.length, `${label} is a label over three words`).toBeLessThanOrEqual(3);
      expect(label, `${label} is upper case`).not.toBe(label.toUpperCase());
    }
  });
});
