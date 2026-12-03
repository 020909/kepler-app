import { useState, type JSX } from 'react';
import { useWorkspaceDiagnostics } from '@renderer/state/workspace-diagnostics';
import { ChevronDown } from 'lucide-react';
import { StatusBar } from './StatusBar';
import './bottom-dock.css';

type DockTab = 'timeline' | 'jobs' | 'diagnostics' | 'logs';

/**
 * The bottom dock: the four things a person checks without leaving the station. It starts closed,
 * and every tab has an empty sentence rather than a blank rectangle, so an empty project reads as
 * empty rather than broken.
 */
export function BottomDock(): JSX.Element {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<DockTab>('diagnostics');
  const diagnostics = useWorkspaceDiagnostics((state) => state.diagnostics);
  const tabs: readonly { readonly id: DockTab; readonly label: string }[] = [
    { id: 'timeline', label: 'Timeline' },
    { id: 'jobs', label: 'Jobs' },
    { id: 'diagnostics', label: `Diagnostics ${diagnostics.length}` },
    { id: 'logs', label: 'Logs' },
  ];
  return (
    <section className="bottom-dock" data-bottom-dock={open ? 'open' : 'closed'}>
      {open ? (
        <div className="dock-body" data-dock-body={tab}>
          {tab === 'timeline' ? <p className="dock-empty">Open a run to see its timeline</p> : null}
          {tab === 'jobs' ? <p className="dock-empty">No jobs in this project</p> : null}
          {tab === 'diagnostics' ? (
            diagnostics.length === 0 ? <p className="dock-empty">No physical findings</p> : (
              <ul className="dock-list">{diagnostics.slice(0, 5).map((finding) => <li key={finding.id}>{finding.code}</li>)}</ul>
            )
          ) : null}
          {tab === 'logs' ? <p className="dock-empty">Logs appear when a worker runs</p> : null}
        </div>
      ) : null}
      {/* One bar on the window's floor, as Cursor draws it: the panel tabs on the left, the status on the right. */}
      <div className="dock-bar">
        <div className="dock-tabs">
          {tabs.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className="dock-tab"
              data-dock-tab={entry.id}
              aria-pressed={open && tab === entry.id}
              onClick={() => {
                if (open && tab === entry.id) setOpen(false);
                else { setTab(entry.id); setOpen(true); }
              }}
            >
              {entry.label}
            </button>
          ))}
          {open ? (
            <button type="button" className="dock-toggle" data-dock-toggle aria-label="Hide the panel" title="Hide the panel" onClick={() => setOpen(false)}>
              <ChevronDown size={14} strokeWidth={1.75} />
            </button>
          ) : null}
        </div>
        <StatusBar />
      </div>
    </section>
  );
}
