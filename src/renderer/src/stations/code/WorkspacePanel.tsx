import { useCallback, useEffect, useState, type JSX } from 'react';
import { useWorkbench } from '@renderer/state/workbench';
import { useWorkspaceDiagnostics } from '@renderer/state/workspace-diagnostics';
import { refusalSentence } from '../../../../shared/refusal.ts';
import type { WorkspaceLoadView, WorkspaceScanView } from '../../../../shared/discovery.ts';
import type { LiveProbeStatusView } from '../../../../shared/live-probe.ts';
import type { WorkspaceDiagnostic, WorkspaceUnknown } from '../../../../shared/workspace.ts';
import './workspace.css';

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

/**
 * The workspace panel: what a project is, in one short list, and the one approved load.
 *
 * It is a panel in the Code view, not a station. Every row carries its evidence path and opens it in
 * the editor; an unknown that needs an executable load gets that one button. The scan is automatic
 * on a project open and can be repeated without touching the project.
 */
export function WorkspacePanel(): JSX.Element | null {
  const root = useWorkbench((state) => state.root);
  const openFile = useWorkbench((state) => state.openFile);
  const revealAt = useWorkbench((state) => state.revealAt);
  const [view, setView] = useState<WorkspaceScanView | null>(null);
  const [state, setState] = useState<'idle' | 'scanning' | 'ready' | 'unavailable' | 'error'>('idle');
  const [sentence, setSentence] = useState<string | null>(null);
  const [probe, setProbe] = useState<LiveProbeStatusView | null>(null);
  const [filter, setFilter] = useState<'all' | 'error' | 'warning'>('all');
  const [active, setActive] = useState(-1);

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
    } catch (error) {
      setSentence(refusalSentence(error));
      setState('error');
    }
  }, [root]);

  useEffect(() => {
    if (root === null) {
      setView(null);
      setState('idle');
      setProbe(null);
      useWorkspaceDiagnostics.getState().setDiagnostics([]);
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
  const errors = diagnostics.filter((diagnostic) => diagnostic.severity === 'error').length;
  const warnings = diagnostics.filter((diagnostic) => diagnostic.severity === 'warning').length;
  const visible = filter === 'all' ? diagnostics : diagnostics.filter((diagnostic) => diagnostic.severity === filter);
  const busy = state === 'scanning';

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
          <button type="button" className="workspace-action" data-workspace-filter="all" aria-pressed={filter === 'all'} onClick={() => { setFilter('all'); setActive(-1); }}>
            All {diagnostics.length}
          </button>
          <button type="button" className="workspace-action" data-workspace-filter="error" aria-pressed={filter === 'error'} onClick={() => { setFilter('error'); setActive(-1); }}>
            Errors {errors}
          </button>
          <button type="button" className="workspace-action" data-workspace-filter="warning" aria-pressed={filter === 'warning'} onClick={() => { setFilter('warning'); setActive(-1); }}>
            Warnings {warnings}
          </button>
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
      {visible.length === 0 ? null : (
        <ul className="workspace-rows" data-workspace-diagnostics={visible.length}>
          {visible.map((diagnostic) => {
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
              </li>
            );
          })}
        </ul>
      )}

      {sentence !== null && state === 'ready' ? (
        <p className="workspace-note" data-workspace-sentence>{sentence}</p>
      ) : null}

      {probe === null ? null : (
        <p className="workspace-note" data-workspace-probe={probe.state}>{probe.sentence}</p>
      )}
    </section>
  );
}