import type { JSX } from 'react';
import './status-bar.css';

/** The status bar: what is running, where, and under which safety label. */
export function StatusBar(): JSX.Element {
  return (
    <footer className="status-bar" data-status-bar>
      <span className="status-item" data-status-worker>Local worker · MuJoCo 3.4.0</span>
      <span className="status-item" data-status-storage>Workspace on disk</span>
      <span className="status-item" data-status-jobs>No jobs</span>
      <span className="status-safety" data-status-safety>Simulation only</span>
    </footer>
  );
}
