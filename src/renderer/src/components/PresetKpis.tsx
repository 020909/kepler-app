import { useMemo, type JSX } from 'react';
import { selectionOf } from '@renderer/state/selection';
import { useKeplerStore } from '@renderer/state/store';
import { useStationOrder } from '@renderer/state/station-order';
import { indexOf } from '@renderer/state/episodes';
import type { WorkspaceKpi } from '../../../shared/workspace-presets.ts';

/**
 * The numbers a workspace pins above its pages.
 *
 * Each value is read from the thing that measures it, and a number this folder has not produced is
 * an em dash rather than a zero: a zero is a measurement, and pinning one before a run would be a
 * claim the record does not hold. Loss, GPU minutes and latency live in records this build does not
 * join to an iteration yet, so they stay visibly blank instead of being estimated here.
 */
const LABELS: Readonly<Record<WorkspaceKpi, string>> = {
  episodes: 'Episodes',
  'success-rate': 'Success',
  loss: 'Loss',
  'audit-flags': 'Flags',
  'gpu-minutes': 'GPU min',
  latency: 'Latency',
};

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export function PresetKpis(): JSX.Element | null {
  const preset = useStationOrder((state) => state.preset);
  const dataset = useKeplerStore((state) => state.dataset);
  const audit = useKeplerStore((state) => state.audit);
  const fossils = useKeplerStore((state) => state.fossils);
  const claims = useKeplerStore((state) => state.claims);
  const runs = useKeplerStore((state) => state.runs);
  const iterationId = useKeplerStore((state) => state.iterationId);
  const selected = useMemo(
    () => selectionOf({ fossils, claims, runs, iterationId }).selected,
    [fossils, claims, runs, iterationId],
  );
  if (preset === null || preset.kpis.length === 0) return null;

  const values: Readonly<Record<WorkspaceKpi, string | null>> = {
    episodes: indexOf(dataset) === null ? null : String(indexOf(dataset)?.episodes.length ?? 0),
    'success-rate': selected?.rate == null ? null : percent(selected.rate.value),
    loss: null,
    'audit-flags': audit === null ? null : String(audit.flags.length),
    'gpu-minutes': null,
    latency: null,
  };

  return (
    <dl className="rail-kpis" data-rail-kpis={preset.id} aria-label={`${preset.title} pinned numbers`}>
      {preset.kpis.map((kpi) => (
        <div className="rail-kpi" key={kpi} data-rail-kpi={kpi}>
          <dt>{LABELS[kpi]}</dt>
          <dd
            data-rail-kpi-value={values[kpi] === null ? 'none' : 'measured'}
            title={values[kpi] === null ? 'No measured value in the open folder; nothing is assumed.' : undefined}
          >
            {values[kpi] ?? '—'}
          </dd>
        </div>
      ))}
    </dl>
  );
}
