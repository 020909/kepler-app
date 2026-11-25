import type { JSX } from 'react';
import { Inspector } from './components/Inspector';
import { IterationStrip } from './components/IterationStrip';
import { Rail } from './components/Rail';
import { StationSurface } from './components/StationSurface';
import { ActionSurface } from './stations/actions/ActionSurface';
import { ACTION_ENTRIES } from './stations/actions/action-fixtures';
import { useDemoChannel } from './state/beats';
import { useKeymap } from './state/keys';

export function App(): JSX.Element {
  useDemoChannel();
  useKeymap();

  return (
    <div className="shell">
      <Rail />
      <div className="column">
        <IterationStrip />
        <StationSurface />
      </div>
      <Inspector />
      <ActionSurface entries={ACTION_ENTRIES} />
    </div>
  );
}
