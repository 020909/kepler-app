import { useEffect, useMemo, useState, type JSX } from 'react';
import {
  applyPreset,
  clampInspectorWidth,
  DEFAULT_LAYOUT,
  INSPECTOR_RANGE,
  loadLayout,
  PRESET_IDS,
  PRESET_LABELS,
  resetLayout,
  saveLayout,
  type LayoutState,
  type PresetId,
} from '@renderer/design/layout';
import './layout-controls.css';

/**
 * The four presets, the inspector's width and the one confirmation a reset needs.
 *
 * Everything a person changes here is written back per project, so reopening the folder restores
 * the arrangement rather than the default one. Reset is deliberately two steps: it is the only
 * control on the surface that can lose work a person did by hand, and a single button that throws
 * away a hand-built layout on a stray click is not an undo the product has.
 */
export function LayoutControls(props: {
  readonly project: string;
  readonly focus: string | null;
  readonly onChange?: (layout: LayoutState) => void;
}): JSX.Element {
  const [layout, setLayout] = useState<LayoutState>(() => loadLayout(globalThis.localStorage, props.project) ?? { ...DEFAULT_LAYOUT, focus: props.focus });
  const [confirming, setConfirming] = useState(false);

  // Opening a different project opens its own arrangement, or the default when it has none.
  useEffect(() => {
    setLayout(loadLayout(globalThis.localStorage, props.project) ?? { ...DEFAULT_LAYOUT, focus: props.focus });
    setConfirming(false);
    // `focus` is deliberately not a dependency: opening a project restores its layout, and
    // selecting an object is not a reason to reload it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.project]);

  const commit = (next: LayoutState): void => {
    setLayout(next);
    saveLayout(globalThis.localStorage, props.project, next);
    props.onChange?.(next);
  };

  const tabs = useMemo(() => [...layout.tabs], [layout.tabs]);

  const moveTab = (index: number, direction: -1 | 1): void => {
    const target = index + direction;
    if (target < 0 || target >= tabs.length) return;
    const next = [...tabs];
    const [moved] = next.splice(index, 1);
    if (moved === undefined) return;
    next.splice(target, 0, moved);
    commit({ ...layout, tabs: next });
  };

  return (
    <section className="layout-controls" data-layout-controls aria-label="Layout">
      <div className="layout-presets" role="group" aria-label="Layout presets">
        {PRESET_IDS.map((preset: PresetId) => (
          <button
            key={preset}
            type="button"
            className="layout-preset"
            data-layout-preset={preset}
            aria-pressed={layout.preset === preset}
            onClick={() => commit(applyPreset(layout, preset))}
          >
            {PRESET_LABELS[preset]}
          </button>
        ))}
      </div>

      <label className="layout-size">
        <span className="layout-size-label">Inspector width</span>
        <input
          type="range"
          data-layout-inspector-width
          min={INSPECTOR_RANGE.min}
          max={INSPECTOR_RANGE.max}
          step={10}
          value={layout.inspectorWidth}
          aria-label="Inspector width in pixels"
          onChange={(event) => commit({ ...layout, inspectorWidth: clampInspectorWidth(Number(event.target.value)) })}
        />
        <span className="layout-size-value" data-layout-inspector-value>{layout.inspectorWidth} px</span>
      </label>

      <div className="layout-tabs" role="group" aria-label="Right dock tab order">
        {tabs.map((tab, index) => (
          <span className="layout-tab" key={tab} data-layout-tab={tab}>
            {tab}
            <button type="button" className="layout-tab-move" data-layout-tab-left aria-label={`Move ${tab} left`} disabled={index === 0} onClick={() => moveTab(index, -1)}>‹</button>
            <button type="button" className="layout-tab-move" data-layout-tab-right aria-label={`Move ${tab} right`} disabled={index === tabs.length - 1} onClick={() => moveTab(index, 1)}>›</button>
          </span>
        ))}
      </div>

      {confirming ? (
        <div className="layout-confirm" role="group" aria-label="Reset layout">
          <p className="layout-confirm-line" data-layout-confirm-line>Reset to the default arrangement? Your preset, sizes and tab order go back.</p>
          <button type="button" className="layout-confirm-yes" data-layout-confirm-yes onClick={() => { commit(resetLayout(layout)); setConfirming(false); }}>Reset layout</button>
          <button type="button" className="layout-confirm-no" data-layout-confirm-no onClick={() => setConfirming(false)}>Keep it</button>
        </div>
      ) : (
        <button type="button" className="layout-reset" data-layout-reset onClick={() => setConfirming(true)}>Reset layout</button>
      )}
    </section>
  );
}
