import type { JSX } from 'react';
import { WorkspacePanel } from '@renderer/stations/code/WorkspacePanel';
import { ProjectSurface } from './ProjectSurface';
import { BuiltinModelsPanel } from '@renderer/stations/code/BuiltinModelsPanel';
import { EmptyState } from '@renderer/components/EmptyState';
import { useWorkbench } from '@renderer/state/workbench';
import { openRoot, useKeplerStore } from '@renderer/state/store';

/** The Project station: what this repository is, and the four models this build can open. */
export function ProjectStation(): JSX.Element {
  const root = useWorkbench((state) => state.root);
  return (
    <section className="station" data-station="project" aria-labelledby="project-title">
      <div className="station-head">
        <h1 className="station-title" id="project-title">Project</h1>
      </div>
      {root === null ? (
        <EmptyState title="No project" line="Open a folder to see what it is, what it can run and what the checks found." actionLabel="Open a folder" onAction={() => void openRoot(useKeplerStore.getState())} />
      ) : (
        <>
          <ProjectSurface />
          <WorkspacePanel />
          <BuiltinModelsPanel />
        </>
      )}
    </section>
  );
}