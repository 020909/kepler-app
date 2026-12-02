import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { useWorkbench } from '@renderer/state/workbench';
import { NO_FINDINGS, useWorkspaceDiagnostics } from '@renderer/state/workspace-diagnostics';
import { refusalSentence } from '../../../../shared/refusal.ts';
import type { WorkspaceLoadView, WorkspaceScanView } from '../../../../shared/discovery.ts';
import type { LiveProbeStatusView } from '../../../../shared/live-probe.ts';
import type { WorkspaceDiagnostic, WorkspaceUnknown } from '../../../../shared/workspace.ts';
import type { OverlaySnapshot } from '../../../../shared/overlay.ts';
import type { Embodiment } from '../../../../shared/embodiment/types.ts';
import { buildPhysicalOverlayScene, type PhysicalOverlayToggles } from '@renderer/stations/spatial/physical-overlays';
import { RuntimeLiePanel } from '@renderer/stations/spatial/RuntimeLiePanel';
import * as THREE from 'three';
import './workspace.css';

/** The three filters, and the key one project's choice is remembered under. */
type SeverityFilter = 'all' | 'error' | 'warning';

function filterKey(root: string): string {
  return `kepler.workspace.filter.${root}`;
}

/** One project's filter, or `all` when nothing was chosen. A stored value that is not a filter is ignored. */
function readFilter(root: string | null): SeverityFilter {
  if (root === null || typeof localStorage === 'undefined') return 'all';
  const stored = localStorage.getItem(filterKey(root));
  return stored === 'error' || stored === 'warning' ? stored : 'all';
}

function writeFilter(root: string | null, filter: SeverityFilter): void {
  if (root === null || typeof localStorage === 'undefined') return;
  localStorage.setItem(filterKey(root), filter);
}

interface FoundRow {
  readonly key: string;
  readonly label: string;
  readonly path: string;
  readonly reason: string;
}

function rowsOf(view: WorkspaceScanView): readonly FoundRow[] {
  const rows: FoundRow[] = [];
  for (const robot of view.report.robots) {
    rows.push({
      key: robot.id,
      label: `${robot.name.value ?? 'robot'} · ${robot.links.value ?? '?'} links`,
      path: robot.source.value ?? robot.evidence[0]?.file ?? '',
      reason: robot.reason,
    });
  }
  for (const dataset of view.report.datasets) {
    rows.push({
      key: dataset.id,
      label: `${dataset.format.value ?? 'dataset'} · ${dataset.episodes.value ?? 'unknown'} episodes`,
      path: dataset.evidence[0]?.file ?? '',
      reason: dataset.reason,
    });
  }
  for (const world of view.report.worlds) {
    rows.push({
      key: world.id,
      label: `world · ${world.format.value ?? 'unknown'}`,
      path: world.path.value ?? world.evidence[0]?.file ?? '',
      reason: world.reason,
    });
  }
  for (const simulator of view.report.simulators) {
    rows.push({
      key: simulator.id,
      label: `${simulator.engine.value ?? 'simulator'}${simulator.version.value === null ? '' : ` ${simulator.version.value}`}`,
      path: simulator.evidence[0]?.file ?? '',
      reason: simulator.reason,
    });
  }
  for (const command of view.report.commands) {
    rows.push({
      key: command.id,
      label: command.argv.value?.join(' ') ?? command.id,
      path: command.argv.evidence[0]?.file ?? '',
      reason: command.reason,
    });
  }
  return rows;
}

function loadSentence(view: WorkspaceLoadView): string {
  return view.sentence;
}

function WorkspacePhysicalScene({ embodiment, toggles, selectedLink }: { readonly embodiment: Embodiment; readonly toggles: PhysicalOverlayToggles; readonly selectedLink: string | null }): JSX.Element {
  const hasUnavailableMesh = embodiment.links.some((link) => (selectedLink === null || link.name === selectedLink) && link.collisions.some((shape) => shape.geometry.kind === 'mesh'));
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [available, setAvailable] = useState(true);
  useEffect(() => {
    const element = canvas.current;
    if (element === null || typeof WebGLRenderingContext === 'undefined') { setAvailable(false); return; }
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: element, antialias: false, alpha: false });
    } catch {
      setAvailable(false);
      return;
    }
    renderer.setClearColor(0x0f0e0d, 1);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1.8, 0.01, 40);
    camera.position.set(2, -2.5, 2);
    camera.up.set(0, 0, 1);
    camera.lookAt(0, 0, 0.3);
    scene.add(new THREE.HemisphereLight(0xeeeeee, 0x333333, 2));
    const light = new THREE.DirectionalLight(0xffffff, 2);
    light.position.set(2, -1, 4);
    scene.add(light);
    const axes = new THREE.AxesHelper(0.15);
    axes.name = 'root-axes';
    scene.add(axes);
    const structure = new THREE.Group();
    structure.name = 'embodiment';
    const lineMaterial = new THREE.LineBasicMaterial({ color: 0xa29f99 });
    for (const joint of embodiment.joints) {
      const from = new THREE.Vector3(...joint.origin.translation);
      const to = from.clone().add(new THREE.Vector3(0, 0, 0.06));
      const geometry = new THREE.BufferGeometry().setFromPoints([from, to]);
      structure.add(new THREE.Line(geometry, lineMaterial));
      const node = new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 6), new THREE.MeshBasicMaterial({ color: 0xd2d0cc }));
      node.name = joint.child;
      node.position.copy(from);
      structure.add(node);
    }
    scene.add(structure);
    const model = buildPhysicalOverlayScene(embodiment, toggles, { file: embodiment.provenance.file, link: selectedLink });
    scene.add(model);
    const resize = (): void => {
      const width = Math.max(1, element.clientWidth);
      const height = Math.max(1, element.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    };
    resize();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    observer?.observe(element);
    return () => { observer?.disconnect(); renderer.dispose(); for (const object of [model, structure]) object.traverse((node) => { if (node instanceof THREE.Mesh || node instanceof THREE.Line) { node.geometry.dispose(); const mat = node.material; if (Array.isArray(mat)) mat.forEach((item) => item.dispose()); else mat.dispose(); } }); lineMaterial.dispose(); };
  }, [embodiment, toggles, selectedLink]);
  const hasMeshes = embodiment.links.some((link) => link.collisions.some((shape) => shape.geometry.kind === 'mesh'));
  const selectedPhysicalLink = embodiment.links.find((link) => link.name === selectedLink) ?? null;
  const massLabel = selectedPhysicalLink === null || selectedPhysicalLink.inertial === null
    ? 'Mass unknown'
    : `${selectedPhysicalLink.inertial.mass.toFixed(1)} kg`;
  return (
    <div className="workspace-physical-canvas-wrap" data-physical-scene={available ? 'rendered' : 'unavailable'}>
      <p className="workspace-physical-mass" data-physical-mass={selectedPhysicalLink?.name ?? 'none'}>{massLabel}</p>
      {available ? <canvas ref={canvas} aria-label="Embodiment physical overlay view" /> : <p className="workspace-note">3D view unavailable on this machine</p>}
      {toggles.contacts ? <p className="workspace-note" data-contact-availability="unavailable">Contact points need a runtime contact trace</p> : null}
      {toggles.collisions && hasMeshes ? <p className="workspace-note" data-mesh-availability="unavailable">Collision meshes need a renderer asset loader; showing primitive collisions only</p> : null}
      {toggles.collisions && hasUnavailableMesh ? <p className="workspace-note" data-mesh-selection="unavailable">The selected link's mesh file is not rendered</p> : null}
    </div>
  );
}

/**
 * The workspace panel: what a project is, in one short list, and the one approved load.
 *
 * It is a panel in the Code view, not a station. Every row carries its evidence path and opens it in
 * the editor; an unknown that needs an executable load gets that one button. The scan is automatic
 * on a project open and can be repeated without touching the project.
 */
export function WorkspacePanel(): JSX.Element | null {
  const root = useWorkbench((state) => state.root);
  const run = useWorkspaceDiagnostics((state) => state.run);
  const selectedFile = useWorkbench((state) => state.reveal?.file ?? state.active);
  const openFile = useWorkbench((state) => state.openFile);
  const revealAt = useWorkbench((state) => state.revealAt);
  const [view, setView] = useState<WorkspaceScanView | null>(null);
  const [state, setState] = useState<'idle' | 'scanning' | 'ready' | 'unavailable' | 'error'>('idle');
  const [sentence, setSentence] = useState<string | null>(null);
  const [probe, setProbe] = useState<LiveProbeStatusView | null>(null);
  const [filter, setFilter] = useState<SeverityFilter>(() => readFilter(root));
  const [active, setActive] = useState(-1);
  const [overlayUndo, setOverlayUndo] = useState<OverlaySnapshot | null>(null);
  const [pendingFix, setPendingFix] = useState<{ readonly diagnosticId: string; readonly fix: import('../../../../shared/overlay.ts').OverlayFix; readonly diff: import('../../../../shared/overlay.ts').OverlayDiff } | null>(null);
  const [overlayToggles, setOverlayToggles] = useState<PhysicalOverlayToggles>({ inertia: false, frames: false, collisions: false, contacts: false });

  const scan = useCallback(async (): Promise<void> => {
    if (root === null) return;
    const bridge = window.kepler;
    if (typeof bridge?.workspaceScan !== 'function') {
      setState('unavailable');
      return;
    }
    setState('scanning');
    setSentence(null);
    useWorkspaceDiagnostics.getState().setDiagnostics([]);
    try {
      const next = await bridge.workspaceScan({ root });
      if (useWorkbench.getState().root !== root) return;
      setView(next);
      setState('ready');
      useWorkspaceDiagnostics.getState().setDiagnostics(next.report.diagnostics);
      useWorkspaceDiagnostics.getState().setEmbodiments(next.embodiments);
    } catch (error) {
      setSentence(refusalSentence(error));
      setState('error');
    }
  }, [root]);

  useEffect(() => {
    setFilter(readFilter(root));
    if (root === null) {
      setView(null);
      setState('idle');
      setProbe(null);
      useWorkspaceDiagnostics.getState().setDiagnostics([]);
      useWorkspaceDiagnostics.getState().setEmbodiments([]);
      return;
    }
    void scan();
    const bridge = window.kepler;
    if (typeof bridge?.workspaceProbeStatus !== 'function') return;
    let cancelled = false;
    void bridge
      .workspaceProbeStatus({ root })
      .then((next) => {
        if (!cancelled) setProbe(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [root, scan]);

  const load = async (unknown: WorkspaceUnknown): Promise<void> => {
    const bridge = window.kepler;
    if (bridge === undefined || typeof bridge.workspaceLoad !== 'function' || root === null) return;
    const format = unknown.path.toLowerCase().endsWith('.xacro') ? 'xacro' : 'mjcf';
    const answer = await bridge.workspaceLoad({
      root,
      path: unknown.evidence[0]?.file ?? unknown.path,
      format,
      approvedBy: 'a person at the machine',
      approvedAt: new Date().toISOString(),
      reason: `load ${unknown.path} from the workspace panel`,
    });
    setSentence(loadSentence(answer));
  };


  const found = view === null ? [] : rowsOf(view);
  const unknowns = view?.report.unknowns ?? [];
  const diagnostics = view?.report.diagnostics ?? [];
  const selectedFinding = diagnostics.find((item) => item.evidence.some((entry) => entry.file === selectedFile)) ?? diagnostics[0];
  const selectedLink = selectedFinding?.meshReference?.link
    ?? (selectedFinding?.subject !== undefined && view?.embodiments.some((embodiment) => embodiment.links.some((link) => link.name === selectedFinding.subject)) ? selectedFinding.subject : null)
    ?? (selectedFinding?.physicalFix?.kind === 'joint-angle-unit' ? selectedFinding.physicalFix.joint : null);
  const errors = diagnostics.filter((diagnostic) => diagnostic.severity === 'error').length;
  const warnings = diagnostics.filter((diagnostic) => diagnostic.severity === 'warning').length;
  const visible = filter === 'all' ? diagnostics : diagnostics.filter((diagnostic) => diagnostic.severity === filter);
  const groups = visible.reduce<Map<string, WorkspaceDiagnostic[]>>((byGroup, diagnostic) => {
    const file = diagnostic.evidence[0]?.file ?? 'unknown file';
    const key = `${diagnostic.severity}:${file}`;
    const group = byGroup.get(key) ?? [];
    group.push(diagnostic);
    byGroup.set(key, group);
    return byGroup;
  }, new Map());
  const busy = state === 'scanning';

  const applyPhysicalFix = async (diagnostic: WorkspaceDiagnostic): Promise<void> => {
    if (root === null) return;
    const evidence = diagnostic.evidence[0];
    if (evidence === undefined) return;
    const bridge = window.kepler;
    if (typeof bridge?.previewOverlayFix !== 'function') {
      setSentence('This build cannot preview a physical overlay');
      return;
    }
    try {
      const candidate = diagnostic.physicalFix;
      if (candidate === undefined) return;
      const fix = { ...candidate, file: evidence.file };
      const diff = await bridge.previewOverlayFix({ root, fix });
      setPendingFix({ diagnosticId: diagnostic.id, fix, diff });
    } catch (error) {
      setSentence(refusalSentence(error));
    }
  };

  const confirmPhysicalFix = async (): Promise<void> => {
    if (root === null || pendingFix === null) return;
    const bridge = window.kepler;
    if (typeof bridge?.applyOverlayFix !== 'function') return;
    try {
      const result = await bridge.applyOverlayFix({ root, fix: pendingFix.fix });
      const evidence = diagnostics.find((item) => item.id === pendingFix.diagnosticId)?.evidence[0];
      setOverlayUndo(result.undo);
      setPendingFix(null);
      await scan();
      setSentence(`Overlay change written to .kepler/overlay.v1.yaml for ${evidence?.file ?? pendingFix.fix.file}`);
    } catch (error) {
      setSentence(refusalSentence(error));
    }
  };

  const undoPhysicalFix = async (): Promise<void> => {
    if (root === null || overlayUndo === null) return;
    const bridge = window.kepler;
    if (typeof bridge?.undoOverlayFix !== 'function') return;
    try {
      await bridge.undoOverlayFix({ root, snapshot: overlayUndo });
      setOverlayUndo(null);
      await scan();
      setSentence('Overlay change undone');
    } catch (error) {
      setSentence(refusalSentence(error));
    }
  };

  const openDiagnostic = (diagnostic: WorkspaceDiagnostic | undefined): void => {
    const evidence = diagnostic?.evidence[0];
    if (evidence === undefined) return;
    void openFile(evidence.file).then(() => revealAt(evidence.file, evidence.line));
  };

  useEffect(() => {
    if (visible.length === 0) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'F8' || event.altKey || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      const next = active < 0 ? 0 : (active + (event.shiftKey ? -1 : 1) + visible.length) % visible.length;
      setActive(next);
      openDiagnostic(visible[next]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, visible]);

  if (root === null || state === 'unavailable') return null;

  return (
    <section className="workspace-panel" data-workspace={state} aria-label="Workspace discovery">
      <header className="workspace-head">
        <p className="workspace-title">Workspace</p>
        <button type="button" className="workspace-action" data-workspace-rescan disabled={busy} onClick={() => void scan()}>
          Rescan
        </button>
      </header>

      {diagnostics.length === 0 ? null : (
        <div className="workspace-filters" role="group" aria-label="Finding severity">
          {(['all', 'error', 'warning'] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              className="workspace-action"
              data-workspace-filter={choice}
              aria-pressed={filter === choice}
              onClick={() => { setFilter(choice); writeFilter(root, choice); setActive(-1); }}
            >
              {choice === 'all' ? 'All' : choice === 'error' ? 'Errors' : 'Warnings'} {choice === 'all' ? diagnostics.length : choice === 'error' ? errors : warnings}
            </button>
          ))}
        </div>
      )}

      {busy ? <p className="workspace-note" data-workspace-note="scanning">Reading this project</p> : null}
      {state === 'error' && sentence !== null ? (
        <p className="workspace-note" data-workspace-note="error">{sentence}</p>
      ) : null}
      {state === 'ready' && found.length === 0 && unknowns.length === 0 ? (
        <p className="workspace-note" data-workspace-note="empty">Nothing found</p>
      ) : null}

      {found.length === 0 ? null : (
        <ul className="workspace-rows" data-workspace-found={found.length}>
          {found.map((row) => (
            <li key={row.key}>
              <button
                type="button"
                className="workspace-row"
                data-workspace-row={row.key}
                title={row.reason}
                onClick={() => {
                  if (row.path !== '') void openFile(row.path);
                }}
              >
                <span className="workspace-label">{row.label}</span>
                <span className="workspace-path">{row.path}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {unknowns.length === 0 ? null : (
        <ul className="workspace-rows" data-workspace-unknowns={unknowns.length}>
          {unknowns.map((unknown) => {
            const path = unknown.evidence[0]?.file ?? unknown.path;
            const loadable = unknown.needed === 'executable-load' && path.toLowerCase().endsWith('.xacro');
            return (
              <li className="workspace-unknown" key={unknown.id} data-workspace-unknown={unknown.id}>
                <button
                  type="button"
                  className="workspace-row"
                  data-workspace-row={unknown.id}
                  title={unknown.reason}
                  onClick={() => { if (path !== '') void openFile(path); }}
                >
                  <span className="workspace-label">Needs {unknown.needed}</span>
                  <span className="workspace-path">{path}</span>
                </button>
                {loadable ? (
                  <button
                    type="button"
                    className="workspace-action workspace-load"
                    data-workspace-load={path}
                    onClick={() => void load(unknown)}
                  >
                    Load with approval
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {diagnostics.length === 0 && state === 'ready' ? (
        <p className="workspace-note" data-workspace-findings-empty>No physical findings</p>
      ) : null}
      {visible.length === 0 && diagnostics.length > 0 ? (
        <p className="workspace-note" data-workspace-filter-empty>No {filter} findings</p>
      ) : null}
      {pendingFix === null ? null : (
        <section className="workspace-overlay-review" data-overlay-review aria-label="Review physical overlay">
          <p className="workspace-title">Review physical fix</p>
          <p className="workspace-path">{pendingFix.diff.path}</p>
          <pre className="workspace-overlay-diff" data-overlay-diff>{pendingFix.diff.after}</pre>
          <div className="workspace-overlay-review-actions">
            <button type="button" className="workspace-action" data-overlay-apply onClick={() => void confirmPhysicalFix()}>Apply fix</button>
            <button type="button" className="workspace-action" data-overlay-cancel onClick={() => setPendingFix(null)}>Cancel</button>
          </div>
        </section>
      )}
      {overlayUndo !== null ? <button type="button" className="workspace-action" data-overlay-undo onClick={() => void undoPhysicalFix()}>Undo overlay</button> : null}
      {view?.embodiments[0] === undefined ? null : (
        <section className="workspace-physical-view" aria-label="Physical findings 3D view" data-physical-view={view.embodiments[0].provenance.file}>
          <header className="workspace-head"><p className="workspace-title">Physical view</p></header>
          <div role="group" aria-label="Physical overlays" className="workspace-overlay-toggles">
            {(['inertia', 'frames', 'collisions', 'contacts'] as const).map((key) => (
              <label key={key} className="workspace-overlay-toggle" title={key === 'contacts' ? 'Contact points need a runtime contact trace' : undefined}>
                <input type="checkbox" checked={overlayToggles[key]} disabled={key === 'contacts' || key === 'collisions' && view.embodiments[0]!.links.every((link) => link.collisions.length === 0)} onChange={(event) => setOverlayToggles((current) => ({ ...current, [key]: event.currentTarget.checked }))} />
                {key === 'inertia' ? 'Inertia' : key === 'frames' ? 'Frame axes' : key === 'collisions' ? 'Collision meshes' : 'Contacts unavailable'}
              </label>
            ))}
          </div>
          <WorkspacePhysicalScene embodiment={view.embodiments[0]} toggles={overlayToggles} selectedLink={selectedLink} />
          {selectedFinding?.subject === undefined && selectedFinding?.meshReference === undefined ? null : (
            <p className="workspace-note" data-physical-selection>
              Selected {selectedFinding?.meshReference?.link ?? selectedFinding?.subject}; {selectedFinding?.subject === undefined ? '' : 'inertia stays hidden because this source did not provide it.'}
            </p>
          )}
        </section>
      )}
      {visible.length === 0 ? null : (
        <div data-workspace-diagnostics={visible.length}>
          {[...groups].map(([key, findings]) => (
            <section key={key} className="workspace-finding-group" data-finding-group={key}>
              <header className="workspace-finding-group-head">
                <span className="workspace-label" data-severity={findings[0]?.severity}>{findings[0]?.severity}</span>
                <span className="workspace-path">{findings[0]?.evidence[0]?.file ?? 'unknown file'}</span>
                <span className="workspace-finding-count">{findings.length}</span>
              </header>
              <ul className="workspace-rows">
          {findings.map((diagnostic) => {
            const evidence = diagnostic.evidence[0];
            const position = visible.indexOf(diagnostic);
            return (
              <li key={diagnostic.id} data-workspace-diagnostic={diagnostic.id} data-workspace-active={position === active ? 'true' : undefined}>
                <button
                  type="button"
                  className="workspace-row"
                  data-workspace-row={diagnostic.id}
                  title={diagnostic.reason}
                  onClick={() => {
                    setActive(position);
                    openDiagnostic(diagnostic);
                  }}
                >
                  <span className="workspace-label" data-severity={diagnostic.severity}>
                    {diagnostic.severity} · {diagnostic.code}
                  </span>
                  <span className="workspace-path">
                    {evidence === undefined ? diagnostic.id : `${evidence.file}:${evidence.line}`}
                  </span>
                </button>
                {diagnostic.physicalFix?.kind === 'joint-angle-unit' ? <button type="button" className="workspace-action" data-overlay-fix="degrees" onClick={() => void applyPhysicalFix(diagnostic)}>Declare degrees</button> : null}
                {diagnostic.physicalFix?.kind === 'mesh-scale' ? <button type="button" className="workspace-action" data-overlay-fix="scale" onClick={() => void applyPhysicalFix(diagnostic)}>Fix scale</button> : null}
              </li>
            );
          })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <RuntimeLiePanel trace={run?.trace ?? null} findings={run?.findings ?? NO_FINDINGS} />

      {sentence !== null && state === 'ready' ? (
        <p className="workspace-note" data-workspace-sentence>{sentence}</p>
      ) : null}

      {probe === null ? null : (
        <p className="workspace-note" data-workspace-probe={probe.state}>{probe.sentence}</p>
      )}
    </section>
  );
}