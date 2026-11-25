import type { JSX, ReactNode } from 'react';
import { stationById } from '@renderer/design/shell';
import { selectedRow } from '@renderer/state/episodes';
import { useKeplerStore } from '@renderer/state/store';
import { formatCount, formatDuration, secondsOf, shortDigest } from '@renderer/stations/episode/source';

function Row({ name, children }: { name: string; children: ReactNode }): JSX.Element {
  return (
    <div className="row">
      <span className="row-key">{name}</span>
      <span className="row-value">{children}</span>
    </div>
  );
}

/** A verdict the check never ran for is a state at full opacity, not a blank. */
function Flag({ value }: { value: boolean | null }): JSX.Element {
  if (value === null) {
    return <span className="unmeasured">unknown</span>;
  }
  return <span className={value ? 'flag-pass' : 'flag-fail'}>{value ? 'pass' : 'fail'}</span>;
}

/**
 * Never empty. It answers about the selection, and where there is no selection it
 * says what it does not know rather than leaving the region blank. It reads the
 * one selection object the episode table moves, so there is no second copy of
 * "the current episode" anywhere in the application.
 */
export function Inspector(): JSX.Element {
  const station = stationById(useKeplerStore((state) => state.station));
  const tempo = useKeplerStore((state) => state.tempo);
  const dataset = useKeplerStore((state) => state.dataset);
  const selection = useKeplerStore((state) => state.selection);
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;

  const row = selectedRow(dataset, selection);
  const fps = dataset.status === 'ready' ? dataset.index.info.fps : 0;
  const rows = dataset.status === 'ready' ? dataset.rows.length : 0;
  const digest = shortDigest(row?.initialState ?? null);
  const revision = shortDigest(row?.revision ?? null, 7);

  return (
    <aside className="inspector" aria-label="Inspector">
      <section className="inspector-section">
        <p className="inspector-heading">Selection</p>
        <div className="rows">
          <Row name="Station">{station.title}</Row>
          <Row name="Tempo">{tempo === 'take' ? 'Take' : 'Fit'}</Row>
          <Row name="Object">
            {row === null ? (
              <span className="unmeasured">not measured</span>
            ) : (
              <span className="mono">{`ep ${row.index}`}</span>
            )}
          </Row>
          <Row name="Position">
            {selection === null ? (
              <span className="unmeasured">not measured</span>
            ) : (
              `${formatCount(selection.position + 1)} of ${formatCount(rows)}`
            )}
          </Row>
          <Row name="Length">
            {row === null ? (
              <span className="unmeasured">not measured</span>
            ) : (
              `${formatCount(row.length)} f \u00b7 ${formatDuration(secondsOf(row.length, fps))}`
            )}
          </Row>
          <Row name="Success">
            <Flag value={row === null ? null : row.success} />
          </Row>
          <Row name="Cameras">
            {row === null ? <span className="unmeasured">not measured</span> : row.cameras}
          </Row>
          <Row name="Initial state">
            {digest === null ? (
              <span className="unmeasured">not measured</span>
            ) : (
              <span className="mono">{`b3:${digest}`}</span>
            )}
          </Row>
          <Row name="Revision">
            {revision === null ? (
              <span className="unmeasured">not measured</span>
            ) : (
              <span className="mono">{revision}</span>
            )}
          </Row>
          <Row name="Playhead">
            <span className="unmeasured">not measured</span>
          </Row>
        </div>
        {row === null ? (
          <p className="inspector-note">
            No episode is selected. The inspector answers about whatever is selected, so it states
            what it does not know instead of going blank.
          </p>
        ) : (
          <p className="inspector-task">
            {row.task === null ? <span className="unmeasured">this episode names no task</span> : row.task}
          </p>
        )}
      </section>

      <section className="inspector-section">
        <p className="inspector-heading">This build</p>
        <div className="rows">
          <Row name="Step">2 of 18</Row>
          <Row name="Stage">
            <span className="mono">episodes</span>
          </Row>
        </div>
      </section>

      <p className="inspector-foot mono">
        {`kepler ${bridge?.version ?? '0.1.0'} \u00b7 ${bridge?.platform ?? 'unknown platform'}`}
      </p>
    </aside>
  );
}
