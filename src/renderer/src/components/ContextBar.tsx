import type { JSX } from 'react';
import { useKeplerStore } from '@renderer/state/store';
import { useWorkbench } from '@renderer/state/workbench';
import { useSelection } from '@renderer/state/selection';
import './context-bar.css';

/**
 * The five facts a person must never have to re-derive: project, station, iteration, dataset and
 * the target. The last slot is always `Simulation only`; a bar that leaves safety implicit is the
 * place a demo becomes a hardware claim.
 */
export function ContextBar(): JSX.Element {
  const root = useWorkbench((state) => state.root);
  const station = useKeplerStore((state) => state.station);
  const dataset = useKeplerStore((state) => state.dataset);
  const { selected } = useSelection();
  const project = root === null ? 'no project' : (root.split('/').filter(Boolean).at(-1) ?? root);
  return (
    <div className="context-bar" data-context-bar>
      <span className="context-item" data-context-project>{project}</span>
      <span className="context-item" data-context-station>{station}</span>
      <span className="context-item" data-context-iteration>{selected === null ? 'no iteration' : selected.id}</span>
      <span className="context-item" data-context-dataset>{dataset.status === 'idle' ? 'no dataset' : `dataset ${dataset.status}`}</span>
      <span className="context-item context-target" data-context-target>Local · MuJoCo 3.4.0</span>
      <span className="context-sim" data-context-safety>Simulation only</span>
    </div>
  );
}
