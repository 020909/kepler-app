import { useState, type JSX, type ReactNode } from 'react';
import './right-dock.css';

/**
 * The right dock: the inspector and the agent in one column, behind tabs.
 *
 * Both are context for whatever the canvas is showing, so they share the column rather than
 * stacking two 320 pixel panels beside an editor that no longer fits. The tab is the column's own
 * state and survives navigation — a person who is reading a joint's limits while stepping through
 * stations should not have to open the inspector again on every step.
 *
 * The tab order comes from the layout, so a preset can put the agent first for the Design
 * arrangement without this component knowing what a preset is.
 */
export function RightDock(props: {
  readonly tabs: readonly string[];
  readonly inspector: ReactNode;
  readonly agent: ReactNode;
  /** The width the layout gives the column, so the dock draws at the same size as the frame. */
  readonly width?: number;
}): JSX.Element {
  const [active, setActive] = useState(props.tabs[0] ?? 'Inspector');
  const ordered = props.tabs.length === 0 ? ['Inspector', 'Agent'] : props.tabs;
  // A preset that removes the tab a person was on falls back to the first one rather than an
  // empty column.
  const current = ordered.includes(active) ? active : (ordered[0] ?? 'Inspector');

  return (
    <aside className="right-dock" data-right-dock={current} style={props.width === undefined ? undefined : { width: `${props.width}px` }}>
      <div className="right-dock-tabs" role="tablist" aria-label="Right dock" data-single={ordered.length === 1 ? 'yes' : 'no'}>
        {ordered.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            className="right-dock-tab"
            id={`right-dock-tab-${tab.toLowerCase()}`}
            data-right-dock-tab={tab}
            aria-selected={tab === current}
            aria-controls={`right-dock-panel-${tab.toLowerCase()}`}
            onClick={() => setActive(tab)}
          >
            {tab}
          </button>
        ))}
      </div>
      <div
        className="right-dock-panel"
        role="tabpanel"
        id={`right-dock-panel-${current.toLowerCase()}`}
        aria-labelledby={`right-dock-tab-${current.toLowerCase()}`}
        data-right-dock-panel={current}
        tabIndex={0}
      >
        {current === 'Agent' ? props.agent : props.inspector}
      </div>
    </aside>
  );
}
