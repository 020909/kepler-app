import type { JSX } from 'react';
import { WorkspacePanel } from '@renderer/stations/code/WorkspacePanel';
import { BuiltinModelsPanel } from '@renderer/stations/code/BuiltinModelsPanel';

/** The Project station: what this repository is, and the four models this build can open. */
export function ProjectStation(): JSX.Element {
  return (
    <section className="station" data-station="project" aria-labelledby="project-title">
      <div className="station-head">
        <h1 className="station-title" id="project-title">Project</h1>
      </div>
      <WorkspacePanel />
      <BuiltinModelsPanel />
    </section>
  );
}
