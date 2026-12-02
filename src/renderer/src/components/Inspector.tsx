import { useMemo, type JSX, type ReactNode } from 'react';
import { stationById } from '@renderer/design/shell';
import { selectedRow } from '@renderer/state/episodes';
import { iterationsOf, useKeplerStore } from '@renderer/state/store';
import { formatCount, formatDuration, secondsOf, shortDigest } from '@renderer/stations/episode/source';
import { rateLine, type Iteration } from '../../../shared/iteration';
import { HypothesesPanel } from './HypothesesPanel';
import { RunSheetPanel } from './RunSheetPanel';

/**
 * What the selected iteration does not have yet, in one sentence.
 *
 * The strip lets a person move to any iteration, including one nothing has been joined to;
 * landing on it and saying what is missing is the honest version, because a key that works
 * on some rows and silently does nothing on others teaches a person that the product is
 * unreliable rather than that the record is empty.
 */
function missingFrom(iteration: Iteration): string | null {
  const missing: string[] = [];
  if (iteration.claimId === null) missing.push('no claim written from it');
  if (iteration.runAttemptId === null) missing.push('no run attached to it');
  if (missing.length === 0) return null;
  const joined = missing.length === 1 ? missing[0] : `${missing[0]} and ${missing[1]}`;
  return `${iteration.id} has ${joined}, so the number here and the takes behind it are not the same evidence yet.`;
}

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

  const fossils = useKeplerStore((state) => state.fossils);
  const claims = useKeplerStore((state) => state.claims);
  const runs = useKeplerStore((state) => state.runs);
  const iterationId = useKeplerStore((state) => state.iterationId);

  const iterations = useMemo(() => iterationsOf({ fossils, claims, runs }), [fossils, claims, runs]);
  const iteration = iterations.find((candidate) => candidate.id === iterationId) ?? null;

  const row = selectedRow(dataset, selection);
  const fps = dataset.status === 'ready' ? dataset.index.info.fps : 0;
  const rows = dataset.status === 'ready' ? dataset.rows.length : 0;
  const digest = shortDigest(row?.initialState ?? null);
  const revision = shortDigest(row?.revision ?? null, 7);

  return (
    <aside className="inspector" aria-label="Inspector">
      {/* The beliefs this folder holds: a file each, rerun by the same code path `kepler test` uses. */}
      <HypothesesPanel />

      {/* The four keys this run carries, each row opening the attempts that share it. */}
      <RunSheetPanel />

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
        <p className="inspector-heading">Iteration</p>
        {iteration === null ? (
          <p className="inspector-note">
            {iterations.length === 0
              ? 'No iteration exists until a folder with evaluations is open.'
              : 'No iteration is selected, so there is nothing here for a claim or a run to attach to.'}
          </p>
        ) : (
          <>
            <div className="rows">
              <Row name="Object">
                <span className="mono">{iteration.id}</span>
              </Row>
              <Row name="Rollouts">{formatCount(iteration.rollouts)}</Row>
              <Row name="Rate">
                <span className="mono">{rateLine(iteration.rate)}</span>
              </Row>
              <Row name="Claim">
                {iteration.claimId === null ? (
                  <span className="unmeasured" data-iteration-claim="none">
                    not written
                  </span>
                ) : (
                  <span className="mono" data-iteration-claim={iteration.claimId}>
                    {iteration.claimId}
                  </span>
                )}
              </Row>
              <Row name="Run">
                {iteration.runAttemptId === null ? (
                  <span className="unmeasured" data-iteration-run="none">
                    none attached
                  </span>
                ) : (
                  <span className="mono" data-iteration-run={iteration.runAttemptId}>
                    {iteration.runAttemptId}
                  </span>
                )}
              </Row>
              <Row name="Takes">
                {iteration.takes === 0 ? (
                  <span className="unmeasured">none</span>
                ) : (
                  formatCount(iteration.takes)
                )}
              </Row>
            </div>
            {/* A claim that exists and cannot be tied to these weights is a first class
                outcome rather than an edge case: it is the honest state of most folders
                until something in the record pins a reference set and a checkpoint. */}
            {iteration.joinNote === null ? null : (
              <p className="inspector-note" data-iteration-join>
                {`${iteration.joinNote}.`}
              </p>
            )}
            {iteration.joinNote === null && missingFrom(iteration) !== null ? (
              <p className="inspector-note" data-iteration-missing>
                {missingFrom(iteration)}
              </p>
            ) : null}
          </>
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
        {`kepler ${bridge?.version ?? '0.9.0-beta.1'} \u00b7 ${bridge?.platform ?? 'unknown platform'}`}
      </p>
    </aside>
  );
}
