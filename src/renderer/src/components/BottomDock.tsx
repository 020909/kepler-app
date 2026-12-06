import { useEffect, useState, type JSX } from 'react';
import { useWorkspaceDiagnostics } from '@renderer/state/workspace-diagnostics';
import { useLoopRun } from '@renderer/state/loop-run';
import { ChevronDown } from 'lucide-react';
import { StatusBar } from './StatusBar';
import type { AttemptRecord } from '../../../shared/attempt';
import './bottom-dock.css';

type DockTab = 'timeline' | 'jobs' | 'diagnostics';

/**
 * The bottom dock: the things a person checks without leaving the station.
 *
 * Every tab reads something real. Timeline is the open task's own steps, Jobs is the attempt book
 * the status bar already counts, Diagnostics is the workspace's physical findings. The Logs tab is
 * gone rather than faked: the log is a file, and Settings > About already offers it with the report
 * bundle. A tab that printed a placeholder sentence was worse than a tab that is not there.
 */
export function BottomDock(): JSX.Element {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<DockTab>('diagnostics');
  const diagnostics = useWorkspaceDiagnostics((state) => state.diagnostics);
  const task = useLoopRun((state) => state.tasks.find((one) => one.id === state.activeId) ?? null);
  const [jobs, setJobs] = useState<readonly AttemptRecord[] | null>(null);

  useEffect(() => {
    if (!open || tab !== 'jobs') return undefined;
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge?.attempts === undefined) {
      setJobs([]);
      return undefined;
    }
    let live = true;
    void bridge
      .attempts(20)
      .then((rows) => {
        if (live) setJobs(rows);
      })
      .catch(() => {
        if (live) setJobs([]);
      });
    return () => {
      live = false;
    };
  }, [open, tab]);

  const tabs: readonly { readonly id: DockTab; readonly label: string }[] = [
    { id: 'timeline', label: 'Timeline' },
    { id: 'jobs', label: 'Jobs' },
    { id: 'diagnostics', label: `Diagnostics ${diagnostics.length}` },
  ];

  return (
    <section className="bottom-dock" data-bottom-dock={open ? 'open' : 'closed'}>
      {open ? (
        <div className="dock-body" data-dock-body={tab}>
          {tab === 'timeline' ? (
            task === null ? (
              <p className="dock-empty">No task in this window</p>
            ) : task.rows.length === 0 ? (
              <p className="dock-empty">This task has not written a step yet</p>
            ) : (
              <ol className="dock-list dock-rows">
                {task.rows.slice(-12).map((row, index) => (
                  <li key={`${row.step}-${String(index)}`} className="dock-row" title={row.sentence}>
                    <span className="dock-row-state">{row.status}</span>
                    <span className="dock-row-text">{row.sentence}</span>
                  </li>
                ))}
              </ol>
            )
          ) : null}
          {tab === 'jobs' ? (
            jobs === null ? (
              <p className="dock-empty">Reading the run book</p>
            ) : jobs.length === 0 ? (
              <p className="dock-empty">No finished attempts in this project</p>
            ) : (
              <ul className="dock-list dock-rows">
                {jobs.map((job) => (
                  <li key={job.id} className="dock-row" title={job.plan.argv.join(' ')}>
                    <span className="dock-row-state">{job.state}</span>
                    <span className="dock-row-text">{job.plan.argv.join(' ')}</span>
                  </li>
                ))}
              </ul>
            )
          ) : null}
          {tab === 'diagnostics' ? (
            diagnostics.length === 0 ? (
              <p className="dock-empty">No physical findings</p>
            ) : (
              <ul className="dock-list dock-rows">
                {diagnostics.slice(0, 12).map((finding) => (
                  <li key={finding.id} className="dock-row" title={finding.message}>
                    <span className="dock-row-state">{finding.severity}</span>
                    <span className="dock-row-text">{finding.code}</span>
                  </li>
                ))}
              </ul>
            )
          ) : null}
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
