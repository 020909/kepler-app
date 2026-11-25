import type { JSX } from 'react';
import { Inspector } from './components/Inspector';
import { IterationStrip } from './components/IterationStrip';
import { Rail } from './components/Rail';
import { StationSurface } from './components/StationSurface';
import { ActionSurface } from './stations/actions/ActionSurface';
import { ACTION_ENTRIES } from './stations/actions/action-fixtures';
import { entryFromPreview, type ActionEntry } from './stations/actions/actions';
import type { FactId } from '../../shared/loop';
import { openRoot } from './state/store';
import { useKeplerStore } from './state/store';
import { useDemoChannel } from './state/beats';
import { useKeymap } from './state/keys';

/**
 * The registry, as the surface needs it: every action the product holds, each with the
 * preview it would print. An action the registry cannot preview is still listed, and
 * the surface's own filter is what keeps it out.
 */
async function loadActions(): Promise<ActionEntry[]> {
  const bridge = window.kepler;
  const root = openRoot(useKeplerStore.getState());
  if (bridge?.actions === undefined || bridge.preview === undefined || root === null) {
    return [...ACTION_ENTRIES];
  }
  const registry = await bridge.actions();
  const previews = await Promise.all(
    registry.map((entry) => bridge.preview(entry.id, { root }).catch(() => null)),
  );
  return previews
    .filter((preview): preview is NonNullable<typeof preview> => preview !== null)
    .map((preview) => entryFromPreview(preview));
}

/** Runs a confirmed action and reports what it did, not what it was meant to do. */
async function runAction(entry: ActionEntry) {
  const bridge = window.kepler;
  const root = openRoot(useKeplerStore.getState());
  if (bridge?.perform === undefined || root === null) {
    return;
  }
  return bridge.perform(entry.id as never, { root });
}

/** Refreshes everything the changed facts made stale, in dependency order. */
async function recomputeLoop(facts: readonly FactId[]) {
  const bridge = window.kepler;
  const root = openRoot(useKeplerStore.getState());
  if (bridge?.recompute === undefined || root === null) {
    return [];
  }
  const results = [];
  for (const changed of facts) {
    results.push(await bridge.recompute({ root, changed }));
  }
  return results;
}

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
      <ActionSurface
        entries={ACTION_ENTRIES}
        loadEntries={loadActions}
        onRun={runAction}
        recompute={recomputeLoop}
      />
    </div>
  );
}
