import { useState, type JSX } from 'react';
import { FolderOpen } from 'lucide-react';
import { SO101_EMBODIMENT } from '../../../../shared/embodiment/so101.ts';
import { WorldsSurface } from '@renderer/stations/worlds/WorldsSurface';
import { WorkspacePanel } from '@renderer/stations/code/WorkspacePanel';
import { ProjectSurface } from './ProjectSurface';
import { BuiltinModelsPanel } from '@renderer/stations/code/BuiltinModelsPanel';
import { EmptyState } from '@renderer/components/EmptyState';
import { useWorkbench } from '@renderer/state/workbench';
import { openFolderFlow } from '@renderer/state/open-folder';
import { useStationKeys } from '@renderer/components/station-keys';

/**
 * The Project station: what this repository is, and the four models this build can open.
 *
 * Two views rather than one long column. The report answers what the folder can say; the scene
 * answers what the model in it is made of, object by object, and what a run would say about it. The
 * scene is a view rather than a station of its own because a world is a project artifact — the
 * report's own physics row is the thing it elaborates.
 */
export function ProjectStation(): JSX.Element {
  const root = useWorkbench((state) => state.root);
  const [view, setView] = useState<'report' | 'scene'>('report');
  // The station's own keys, declared in components/station-keys.ts: r for the report, s for the scene.
  useStationKeys('project', { r: () => setView('report'), s: () => setView('scene') });
  return (
    <section className="station" data-station="project" aria-labelledby="project-title">
      <div className="station-head">
        <h1 className="station-title" id="project-title">Project</h1>
        {root === null ? null : (
          <div className="code-views" role="tablist" aria-label="Project views">
            <button
              type="button"
              role="tab"
              className="code-view"
              aria-selected={view === 'report'}
              data-project-view="report"
              onClick={() => setView('report')}
            >
              Report
            </button>
            <button
              type="button"
              role="tab"
              className="code-view"
              aria-selected={view === 'scene'}
              data-project-view="scene"
              onClick={() => setView('scene')}
            >
              Scene
            </button>
          </div>
        )}
      </div>
      {root === null ? (
        <EmptyState icon={FolderOpen} title="No project" line="Open a folder to see what it can run. Kepler reads what the folder is, what it can run and what the checks found." actionLabel="Open a folder" onAction={() => void openFolderFlow()} />
      ) : view === 'scene' ? (
        <div data-project-body="scene">
          <WorldsSurface
            embodiment={SO101_EMBODIMENT}
            engine="MuJoCo"
            onOpenFolder={() => void openFolderFlow()}
            {...(typeof window !== 'undefined' && typeof window.kepler?.simulateModel === 'function'
              ? { onSimulate: (request: { readonly id: string }) => window.kepler.simulateModel(request) }
              : {})}
          />
        </div>
      ) : (
        <div data-project-body="report">
          <ProjectSurface />
          <WorkspacePanel />
          <BuiltinModelsPanel />
        </div>
      )}
    </section>
  );
}
