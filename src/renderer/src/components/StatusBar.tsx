import { useEffect, useState, type JSX } from 'react';
import { frameBudgetReading, useFrameBudget } from '@renderer/design/frame-budget';
import { useWorkbench } from '@renderer/state/workbench';
import type { GitStatus } from '../../../shared/git';
import './status-bar.css';

/**
 * The status bar: what ran, where it ran, the frame budget this window is painting under, and the
 * safety label that is never optional.
 *
 * The frame budget is printed rather than described: the rate and the milliseconds a frame has, both
 * from the settings, so the 30 fps resource mode can be confirmed by looking at the window instead of
 * by trusting the switch.
 *
 * The job count is read from the attempt book, not typed here: `null` means the bridge did not
 * answer and the line says so, zero means the book answered with no attempts. The worker line names
 * the pinned simulator because that is the only worker this build starts.
 */
export function StatusBar(): JSX.Element {
  const [attempts, setAttempts] = useState<number | null>(null);
  const budget = useFrameBudget();
  // The branch, as Cursor's status bar leads with it: name, then how many paths changed.
  const root = useWorkbench((state) => state.root);
  const [git, setGit] = useState<GitStatus | null>(null);
  useEffect(() => {
    const bridge = window.kepler;
    if (root === null || typeof bridge?.gitStatus !== 'function') {
      setGit(null);
      return;
    }
    let live = true;
    bridge
      .gitStatus({ root })
      .then((status) => { if (live) setGit(status.inRepo ? status : null); })
      .catch(() => { if (live) setGit(null); });
    return () => { live = false; };
  }, [root]);

  useEffect(() => {
    const bridge = window.kepler;
    if (typeof bridge?.attempts !== 'function') {
      setAttempts(null);
      return;
    }
    let live = true;
    bridge
      .attempts(50)
      .then((records) => { if (live) setAttempts(records.length); })
      .catch(() => { if (live) setAttempts(null); });
    return () => { live = false; };
  }, []);

  const jobs = attempts === null ? 'Job count unavailable' : attempts === 0 ? 'No jobs' : `${attempts} job${attempts === 1 ? '' : 's'}`;
  return (
    <footer className="status-bar" data-status-bar>
      {git === null ? null : (
        <span className="status-item status-git" data-status-git title={git.sentence}>
          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="6" cy="6" r="2.5" />
            <circle cx="6" cy="18" r="2.5" />
            <circle cx="18" cy="8" r="2.5" />
            <path d="M6 8.5v7M18 10.5c0 4-6 3-11.2 5.4" />
          </svg>
          {git.detached ? 'detached' : (git.branch ?? 'no branch')}
          {git.changes.length === 0 ? null : <span className="status-git-count">{git.changes.length}</span>}
          {git.ahead > 0 ? <span className="status-git-count">{`↑${git.ahead}`}</span> : null}
          {git.behind > 0 ? <span className="status-git-count">{`↓${git.behind}`}</span> : null}
        </span>
      )}
      <span className="status-item" data-status-worker title="the local supervisor starts one MuJoCo 3.4.0 worker on demand">MuJoCo 3.4.0</span>
      <span className="status-item" data-status-storage title="Workspace on disk: the project is read from disk; nothing is uploaded unless you start a remote job">Local</span>
      <span className="status-item" data-status-jobs aria-live="polite" title={attempts === null ? 'the attempt book did not answer' : `${attempts} attempt(s) in the book, newest first`}>{jobs}</span>
      <span
        className="status-item"
        data-status-frame
        data-frame-fps={budget.fps}
        title={`${frameBudgetReading(budget)}: the animation and painting budget this window is held to, from Appearance settings`}
      >
        {`${budget.fps} fps`}
      </span>
      <span className="status-safety" data-status-safety title="no command reaches hardware in this beta">Simulation only</span>
    </footer>
  );
}
