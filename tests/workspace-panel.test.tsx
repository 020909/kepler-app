// @vitest-environment jsdom
/**
 * The workspace panel: found items, evidence paths, Rescan and the one approved load.
 *
 * The panel is a view of the report the main process returns. This test stubs only the bridge: the
 * rows, the evidence click, the rescan and the Load with approval call are the component's own.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspacePanel } from '../src/renderer/src/stations/code/WorkspacePanel.tsx';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';
import { useWorkspaceDiagnostics } from '../src/renderer/src/state/workspace-diagnostics.ts';
import type { WorkspaceScanView } from '../src/shared/discovery.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const field = <T,>(value: T) => ({ value, status: 'found' as const, evidence: [{ file: 'project/robot.urdf', line: 12 }], reason: 'read from the file' });

const VIEW: WorkspaceScanView = {
  report: {
    schema: 'kepler.workspace.v0.1',
    root: '/lab',
    generatedAt: '2026-12-01T00:00:00.000Z',
    robots: [
      {
        id: 'robot:robot.urdf',
        status: 'found',
        evidence: [{ file: 'project/robot.urdf', line: 1 }],
        reason: 'a URDF names the arm',
        name: field('SO-101'),
        source: field('project/robot.urdf'),
        links: field(8),
        joints: field(7),
      },
    ],
    sensors: [],
    datasets: [],
    worlds: [],
    simulators: [],
    policies: [],
    commands: [],
    compute: [],
    unknowns: [
      {
        id: 'unknown:robot.xacro#executable-load',
        status: 'unknown',
        evidence: [{ file: 'robot.xacro', line: 1 }],
        reason: 'Xacro needs an approved executable load',
        path: 'robot.xacro',
        needed: 'executable-load',
      },
    ],
    diagnostics: [
      {
        id: 'diagnostic:mass',
        status: 'found',
        evidence: [{ file: 'project/robot.urdf', line: 44 }],
        reason: 'a free body has no mass',
        code: 'MASS_MISSING_DYNAMIC',
        severity: 'error',
        message: 'link wrist is dynamic and has no mass',
      },
    ],
    bounds: { filesScanned: 4, filesSkipped: 0, bytesRead: 100, seconds: 0.1, skipped: [], cancelled: false },
  },
  embodiments: [],
};

describe('the workspace panel', () => {
  let container: HTMLDivElement;
  let root: Root;
  let scan: ReturnType<typeof vi.fn>;
  let load: ReturnType<typeof vi.fn>;
  let read: ReturnType<typeof vi.fn>;
  let probe: ReturnType<typeof vi.fn>;
  let applyOverlayFix: ReturnType<typeof vi.fn>;
  let previewOverlayFix: ReturnType<typeof vi.fn>;
  let undoOverlayFix: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    scan = vi.fn(async () => VIEW);
    load = vi.fn(async () => ({ ok: true, sentence: 'robot.xacro loaded with xacro', code: null, provenance: null }));
    read = vi.fn(async ({ file }: { file: string }) => ({ path: file, text: 'export {};\n', bytes: 10 }));
    probe = vi.fn(async () => ({ state: 'ok', sentence: 'the last live probe read 3 events with available calibration', checkedAt: '2026-12-01T00:00:00.000Z' }));
    applyOverlayFix = vi.fn(async () => ({ text: 'overlay', undo: { previous: null, written: 'overlay' } }));
    previewOverlayFix = vi.fn(async () => ({ path: 'overrides.joints.shoulder.angle_unit', before: null, after: 'schema_version: "1.0.0"\ntarget_embodiment: project/robot.urdf\noverrides:\n  joints:\n    shoulder:\n      angle_unit: deg\n' }));
    undoOverlayFix = vi.fn(async () => undefined);
    (window as unknown as { kepler: unknown }).kepler = {
      workspaceScan: scan,
      workspaceLoad: load,
      workspaceProbeStatus: probe,
      readProjectFile: read,
      applyOverlayFix,
      previewOverlayFix,
      undoOverlayFix,
    };
    useWorkbench.setState({ root: '/lab', tree: null, tabs: [], active: null });
    useWorkspaceDiagnostics.setState({ diagnostics: [], embodiments: [] });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as unknown as { kepler?: unknown }).kepler;
    useWorkbench.setState({ root: null, tree: null, tabs: [], active: null });
    useWorkspaceDiagnostics.setState({ diagnostics: [], embodiments: [] });
  });

  const settle = async (): Promise<void> => {
    await act(async () => { await Promise.resolve(); });
  };

  it('renders the discovered embodiment 3D overlay controls from scan results', async () => {
    const embodiment = VIEW.embodiments[0] ?? {
      schema: 'kepler.embodiment.v1' as const, id: 'arm', name: 'arm', kind: 'arm' as const, rootFrame: 'base', links: [{ name: 'base', role: 'dynamic' as const, inertial: { mass: 1.2, centerOfMass: [0, 0, 0] as const, inertia: [[0.01, 0, 0] as const, [0, 0.01, 0] as const, [0, 0, 0.01] as const] }, visuals: [], collisions: [], provenance: { source: 'parsed' as const, file: 'project/robot.urdf', line: 1 } }], joints: [], tools: [], sensors: [],
      actionSpace: { kind: 'joint-position' as const, channels: [], controlHz: 1, frame: 'base', convention: { scope: 'source' as const, stream: null, upAxis: 'z' as const, handedness: 'right' as const, quaternionOrder: 'xyzw' as const, angleUnit: 'rad' as const, lengthUnit: 'm' as const, timeUnit: 's' as const, cameraFrame: null, provenance: { source: 'parsed' as const, file: 'project/robot.urdf', line: 1 } }, provenance: { source: 'parsed' as const, file: 'project/robot.urdf', line: 1 } },
      observation: { channels: [], rateHz: null, provenance: { source: 'parsed' as const, file: 'project/robot.urdf', line: 1 } }, conventions: [], capabilities: [], unsupported: [], provenance: { source: 'parsed' as const, file: 'project/robot.urdf', line: 1 },
    };
    scan.mockResolvedValue({ ...VIEW, embodiments: [embodiment] });
    await act(async () => root.render(<WorkspacePanel />));
    await settle();
    expect(container.querySelector('[data-physical-view="project/robot.urdf"]')).not.toBeNull();
    const toggles = container.querySelectorAll('.workspace-overlay-toggle input');
    expect(toggles).toHaveLength(4);
    expect((toggles[3] as HTMLInputElement).disabled).toBe(true);
    expect(container.querySelector('[data-physical-scene]')).not.toBeNull();
    expect(container.querySelector('[data-physical-mass="none"]')?.textContent).toContain('Mass unknown');
  });

  it('shows the exact mesh fix and requests a review before writing it', async () => {
    const meshFinding = { ...VIEW.report.diagnostics[0]!, id: 'mesh', code: 'MESH_SCALE_OFF_BY_1000', severity: 'warning' as const, message: 'scale suspect', meshReference: { link: 'base', mesh: 'arm.stl' }, physicalFix: { kind: 'mesh-scale' as const, link: 'base', mesh: 'arm.stl', scale: [0.001, 0.001, 0.001] as const } };
    scan.mockResolvedValue({ ...VIEW, report: { ...VIEW.report, diagnostics: [meshFinding] } });
    await act(async () => root.render(<WorkspacePanel />));
    await settle();
    await act(async () => (container.querySelector('[data-overlay-fix="scale"]') as HTMLButtonElement).click());
    await settle();
    expect(previewOverlayFix).toHaveBeenCalledWith({ root: '/lab', fix: { kind: 'mesh-scale', file: 'project/robot.urdf', link: 'base', mesh: 'arm.stl', scale: [0.001, 0.001, 0.001] } });
    expect(container.querySelector('[data-overlay-review]')).not.toBeNull();
    expect(applyOverlayFix).not.toHaveBeenCalled();
  });

  it('shows a found row with its evidence path and opens that file', async () => {
    await act(async () => root.render(<WorkspacePanel />));
    await settle();
    const row = container.querySelector('[data-workspace-row="robot:robot.urdf"]') as HTMLButtonElement;
    expect(row.textContent).toContain('SO-101');
    expect(row.textContent).toContain('project/robot.urdf');
    await act(async () => row.click());
    await settle();
    expect(read).toHaveBeenCalledWith({ root: '/lab', file: 'project/robot.urdf' });
  });

  it('shows a diagnostic and opens its file at the line', async () => {
    await act(async () => root.render(<WorkspacePanel />));
    await settle();
    const row = container.querySelector('[data-workspace-diagnostic="diagnostic:mass"] .workspace-row') as HTMLButtonElement;
    expect(row.textContent).toContain('MASS_MISSING_DYNAMIC');
    expect(row.textContent).toContain('project/robot.urdf:44');
    await act(async () => row.click());
    await settle();
    expect(read).toHaveBeenCalledWith({ root: '/lab', file: 'project/robot.urdf' });
    expect(useWorkbench.getState().reveal).toMatchObject({ file: 'project/robot.urdf', line: 44 });
  });

  it('rescans without touching the project and shows the unknown', async () => {
    await act(async () => root.render(<WorkspacePanel />));
    await settle();
    expect(scan).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-workspace-unknown]')?.textContent).toContain('robot.xacro');
    await act(async () => (container.querySelector('[data-workspace-rescan]') as HTMLButtonElement).click());
    await settle();
    expect(scan).toHaveBeenCalledTimes(2);
  });


  it('groups findings by severity and source file', async () => {
    const warning = {
      ...VIEW.report.diagnostics[0]!,
      id: 'invariant:UNITS_SUSPECT_DEGREES:robot.urdf:7:shoulder',
      code: 'UNITS_SUSPECT_DEGREES',
      severity: 'warning' as const,
      message: 'shoulder may be written in degrees',
      evidence: [{ file: 'robot.urdf', line: 7 }],
    };
    scan.mockResolvedValue({ ...VIEW, report: { ...VIEW.report, diagnostics: [VIEW.report.diagnostics[0]!, warning] } });
    await act(async () => root.render(<WorkspacePanel />));
    await settle();
    expect(container.querySelector('[data-finding-group="error:project/robot.urdf"]')).not.toBeNull();
    expect(container.querySelector('[data-finding-group="warning:robot.urdf"]')).not.toBeNull();
    expect(container.querySelector('[data-finding-group="error:project/robot.urdf"] [data-workspace-diagnostic="diagnostic:mass"]')).not.toBeNull();
  });

  it('applies a source-backed degree fix and can undo it', async () => {
    const degree = {
      ...VIEW.report.diagnostics[0]!,
      id: 'degree-finding',
      code: 'UNITS_SUSPECT_DEGREES',
      severity: 'warning' as const,
      message: 'shoulder may be written in degrees',
      evidence: [{ file: 'project/robot.urdf', line: 7 }],
      physicalFix: { kind: 'joint-angle-unit' as const, joint: 'shoulder', unit: 'deg' as const },
    };
    scan.mockResolvedValue({ ...VIEW, report: { ...VIEW.report, diagnostics: [degree] } });
    await act(async () => root.render(<WorkspacePanel />));
    await settle();
    await act(async () => (container.querySelector('[data-overlay-fix="degrees"]') as HTMLButtonElement).click());
    await settle();
    expect(previewOverlayFix).toHaveBeenCalledWith({ root: '/lab', fix: { kind: 'joint-angle-unit', file: 'project/robot.urdf', joint: 'shoulder', unit: 'deg' } });
    expect(container.querySelector('[data-overlay-diff]')?.textContent).toContain('angle_unit: deg');
    expect(applyOverlayFix).not.toHaveBeenCalled();
    await act(async () => (container.querySelector('[data-overlay-apply]') as HTMLButtonElement).click());
    await settle();
    expect(applyOverlayFix).toHaveBeenCalledWith({ root: '/lab', fix: { kind: 'joint-angle-unit', file: 'project/robot.urdf', joint: 'shoulder', unit: 'deg' } });
    await act(async () => (container.querySelector('[data-overlay-undo]') as HTMLButtonElement).click());
    await settle();
    expect(undoOverlayFix).toHaveBeenCalledWith({ root: '/lab', snapshot: { previous: null, written: 'overlay' } });
  });

  it('names the input a failed diagnostic scan could not read', async () => {
    scan.mockRejectedValue(new Error('missing step log at runs/12/steps.jsonl'));
    await act(async () => root.render(<WorkspacePanel />));
    await settle();
    expect(container.querySelector('[data-workspace-note="error"]')?.textContent).toContain('missing step log at runs/12/steps.jsonl');
  });

  it('steps findings with F8 and filters by severity', async () => {
    const warning = {
      ...VIEW.report.diagnostics[0]!,
      id: 'invariant:UNITS_SUSPECT_DEGREES:robot.urdf:7:shoulder',
      code: 'UNITS_SUSPECT_DEGREES',
      severity: 'warning' as const,
      message: 'shoulder has a limit of 170 radians, which is more than 2π',
      evidence: [{ file: 'robot.urdf', line: 7 }],
    };
    scan.mockResolvedValue({ ...VIEW, report: { ...VIEW.report, diagnostics: [VIEW.report.diagnostics[0]!, warning] } });
    await act(async () => root.render(<WorkspacePanel />));
    await settle();
    expect(container.querySelector('[data-workspace-diagnostics]')?.getAttribute('data-workspace-diagnostics')).toBe('2');
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F8' }));
    });
    await settle();
    expect(read).toHaveBeenCalledWith({ root: '/lab', file: 'project/robot.urdf' });
    await act(async () => (container.querySelector('[data-workspace-filter="error"]') as HTMLButtonElement).click());
    await settle();
    expect(container.querySelector('[data-workspace-diagnostic="invariant:UNITS_SUSPECT_DEGREES:robot.urdf:7:shoulder"]')).toBeNull();
    expect(container.querySelector('[data-workspace-diagnostics]')?.getAttribute('data-workspace-diagnostics')).toBe('1');
  });
  it('offers Load with approval only for the executable-load unknown and reports the answer', async () => {
    await act(async () => root.render(<WorkspacePanel />));
    await settle();
    const button = container.querySelector('[data-workspace-load]') as HTMLButtonElement;
    expect(button.textContent).toBe('Load with approval');
    await act(async () => button.click());
    await settle();
    expect(load).toHaveBeenCalledWith(
      expect.objectContaining({ root: '/lab', path: 'robot.xacro', format: 'xacro', approvedBy: 'a person at the machine' }),
    );
    expect(container.querySelector('[data-workspace-sentence]')?.textContent).toBe('robot.xacro loaded with xacro');
    expect(container.querySelector('[data-workspace-probe="ok"]')?.textContent).toBe(
      'the last live probe read 3 events with available calibration',
    );
  });
});