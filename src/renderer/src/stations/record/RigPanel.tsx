import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { RigResetProgress } from '../../../../main/rig/agent';
import type { RigConnectReport } from '../../../../main/rig/session';
import { factRows, rigLine, type RigRecord } from '../../../../shared/rig';
import { refusalSentence } from '../../../../shared/refusal';
import { BenchSheet } from './BenchSheet';
import { CaptureStrip } from './CaptureStrip';
import { RecorderPane, type RecorderApi } from './RecorderPane';
import { StandInBadge } from '../../components/StandInBadge';
import { RigEquivalence } from './RigEquivalence';
import {
  boardVerdict,
  driftLine,
  recordLine,
  rigCells,
  type CellState,
  type RigCell,
} from './rig-cells';

/**
 * The rig panel: is this machine in a state worth recording, before a session starts.
 *
 * All grey because nothing is connected, one button that connects, and then a cell per question the
 * specification asks. A take does not count until the board is green, and an amber cell carries the
 * fix in its own words rather than a colour a person has to interpret.
 *
 * Two facts are drawn beside the board and neither is decoration. The record's 24 rows are the
 * record, not a summary of it: each row is a measurement or the sentence saying why there is none,
 * and the row that says why is the one that tells a person what this rig could not establish. The
 * drift line is the same comparison against the last time this rig was seen, which is the question
 * a lab with two of one arm model actually asks.
 *
 * The arm is simulated here and the panel says so in the header, in the record's own kind, and in
 * the cells that would otherwise read `no leader`: a simulated arm has none, and a cell that called
 * that fine would be the lie this panel exists to prevent.
 */
export function RigPanel(): JSX.Element {
  return (
    <section className="station" aria-labelledby="station-title">
      <div className="station-head">
        <h1 className="station-title" id="station-title">
          Record
        </h1>
      </div>
      <RigBoard />
    </section>
  );
}

/**
 * The board itself, without a station around it.
 *
 * The Record is a layer over whatever the window is showing, and a layer that drew its own station
 * heading would put a second title on the screen. So the layer's frame comes from the shell and the
 * board comes from here, which is also what lets the panel be tested without the rail.
 */
export function RigBoard(): JSX.Element {
  const [report, setReport] = useState<RigConnectReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [reset, setReset] = useState<RigResetProgress | null>(null);

  const connect = useCallback(async () => {
    const bridge = window.kepler;
    if (bridge?.rigConnect === undefined) {
      setRefusal('this window has no bridge to the rig');
      return;
    }
    setBusy(true);
    setRefusal(null);
    try {
      const answer = await bridge.rigConnect();
      if (!answer.ok) {
        setRefusal(answer.refusal ?? 'the rig did not say why it refused');
        setReport(null);
        return;
      }
      setReport(answer);
    } catch (error) {
      setRefusal(refusalSentence(error));
    } finally {
      setBusy(false);
    }
  }, []);

  /**
   * Reset in one key: the follower returns to the take's own first pose, then the slow approach.
   *
   * The call comes back the moment the plan is made, so what is left is watching: `rigState()` is
   * asked while the plan is in flight, and the cell prints the percentage it reports. That is what
   * makes a hang visible — a reset that has stopped moving shows a number that has stopped climbing,
   * which a spinner never would.
   */
  const resetArm = useCallback(async () => {
    const bridge = window.kepler;
    if (bridge?.rigReset === undefined || bridge.rigState === undefined) {
      setRefusal('this window has no bridge to the rig');
      return;
    }
    try {
      const answer = await bridge.rigReset();
      if (!answer.ok) {
        setRefusal(answer.refusal);
        return;
      }
      setRefusal(null);
      setReset({ progress: answer.value.progress, stage: answer.value.stage, steps: 0 });
      for (let attempt = 0; attempt < 600; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        const state = await bridge.rigState();
        if (!state.ok) {
          setRefusal(state.refusal);
          setReset(null);
          return;
        }
        if (state.value.reset === null) {
          setReset(null);
          return;
        }
        setReset(state.value.reset);
      }
      setRefusal("the reset never reported itself finished, so the arm's position is unknown");
    } catch (error) {
      setRefusal(refusalSentence(error));
    }
  }, []);

  /**
   * The key, registered once for the life of the surface and reading its handler from a ref.
   *
   * A listener registered in an effect holds the render that registered it, so pressing `r` twice
   * inside one render would reach the first copy with the state from before the first press. The ref
   * is written at the instant the key lands, so the second press sees what the first one started.
   */
  const resetRef = useRef(resetArm);
  resetRef.current = resetArm;
  /** The recorder's three gestures, which this layer's one listener dispatches. */
  const recorderRef = useRef<RecorderApi | null>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (key !== 'r' && key !== 's' && key !== 'k' && key !== 'd') return;
      // A key dispatched at the window has no element under it, so the target is only a field when
      // it is one: reading `tagName` off a window is how this handler threw on every key press.
      const target = event.target as HTMLElement | null;
      const tag = typeof target?.tagName === 'string' ? target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || target?.isContentEditable === true) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      // A select is a field: `d` typed into the reason picker is choosing a reason, not discarding.
      const tagName = typeof target?.tagName === 'string' ? target.tagName.toLowerCase() : '';
      if (tagName === 'select') return;
      event.preventDefault();
      if (key === 'r') {
        void resetRef.current();
        return;
      }
      const recorder = recorderRef.current;
      if (recorder === null) return;
      if (key === 's') recorder.start();
      else if (key === 'k') recorder.keep();
      else recorder.discard();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const record = report?.record ?? null;
  const cells = useMemo(
    () =>
      rigCells({
        record,
        previous: report?.previous ?? null,
        storageFreeGb: report?.storageFreeGb ?? null,
        // The panel reads the clock once per record rather than per render, so the calibration age
        // cannot tick between the board's verdict and its sentence.
        now: record?.recordedAt ?? new Date().toISOString(),
        reset,
      }),
    [record, report?.previous, report?.storageFreeGb, reset],
  );
  const verdict = boardVerdict(cells);

  return (
    <div className="rig-board" data-rig-panel={verdict.state} data-connected={report === null ? 'no' : 'yes'}>
      <div className="rig-head">
        <button type="button" className="rig-connect" onClick={() => void connect()} disabled={busy} data-rig-connect>
          {busy ? 'Connecting' : report === null ? 'Connect robot' : 'Reconnect'}
        </button>
        <p className="rig-kind mono" data-rig-kind>
          {record === null ? '' : recordLine(record)}
        </p>
        {/* B8: the arm on this board is simulated, so the badge is present whether or not a record exists. */}
        <StandInBadge detail="The arm on this board is simulated: it has no leader, no bus and no physical camera." />
        <button
          type="button"
          className="rig-reset"
          onClick={() => void resetArm()}
          disabled={reset !== null}
          data-rig-reset={reset === null ? 'resting' : 'resetting'}
        >
          {reset === null ? 'Reset arm' : 'Returning'}
        </button>
      </div>

      {refusal === null ? null : (
        <p className="rig-refusal" role="alert" data-rig-refusal title={refusal}>
          {refusal}
        </p>
      )}

      <ol className="rig-cells" data-rig-cells>
        {cells.map((cell) => (
          <li key={cell.key} className="rig-cell" data-cell={cell.key} data-cell-state={cell.state}>
            <CellMark state={cell.state} />
            <span className="rig-cell-label">{cell.label}</span>
            <span className="rig-cell-reading mono">{cell.reading}</span>
            {cell.fix === null ? null : <span className="rig-cell-fix">fix: {cell.fix}</span>}
          </li>
        ))}
      </ol>

      <p className="rig-verdict" data-rig-verdict={verdict.state}>
        {verdict.sentence}
      </p>

      {/* The recorder is the layer's other half: the board says whether this rig is worth
          recording, and this writes the takes down and says what they are. */}
      <RecorderPane api={recorderRef} />

      {record === null ? null : (
        <>
          <p className="rig-drift" data-rig-drift>
            {driftLine(report?.previous ?? null, report?.drift ?? [])}
          </p>
          <p className="rig-line" data-rig-line>
            {rigLine(record)}
          </p>
          {report?.previous == null ? null : (
            <RigEquivalence left={record} right={report.previous} now={Date.now()} />
          )}
          <CaptureStrip record={record} simulation={record.kind === 'simulated'} />
          <BenchSheet record={record} observationWidth={2} />

          <ol className="rig-facts" data-rig-facts>
            {hashedFacts(record).map((row) => (
              <li key={row.key} className="rig-fact" data-fact={row.key} data-fact-state={row.value === null ? 'unknown' : 'known'}>
                <span className="rig-fact-label">{row.label}</span>
                <span className="rig-fact-value mono">{row.value ?? 'unknown'}</span>
                {row.reason === null ? null : <span className="rig-fact-reason">{row.reason}</span>}
                {row.hash === null ? null : <span className="rig-fact-hash mono-code">{row.hash.slice(0, 8)}</span>}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

/**
 * The rows as the record holds them, hashes included.
 *
 * The record's own rows are the hashed ones, and they are what the panel draws: a row re-derived
 * here would be the same fact with no commitment on it, which is the difference the panel exists to
 * show. A record read from an older file may carry no rows, so they are derived then and drawn
 * without a hash rather than with an invented one.
 */
/** A row as the panel draws it: the record's hashed one, or a derived one with no hash. */
interface DrawnFact {
  readonly key: string;
  readonly label: string;
  readonly value: string | null;
  readonly reason: string | null;
  readonly hash: string | null;
}

function hashedFacts(record: RigRecord): readonly DrawnFact[] {
  if (record.facts.length > 0) return record.facts;
  return factRows(record).map((row) => ({ ...row, hash: null }));
}

function CellMark({ state }: { readonly state: CellState }): JSX.Element {
  return <span className="rig-cell-mark" data-mark={state} aria-hidden="true" />;
}

/** The record a panel was last shown, for the tests that mount it twice. */
export type { RigRecord, RigCell };
