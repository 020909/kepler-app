import { useCallback, useMemo, useState, type JSX } from 'react';
import type { RigConnectReport } from '../../../../main/rig/session';
import { factRows, rigLine, type RigRecord } from '../../../../shared/rig';
import { refusalSentence } from '../../../../shared/refusal';
import { CaptureStrip } from './CaptureStrip';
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
        <p className="station-statement">
          The take, the task card, the rig, and the judgement at the moment of release.
        </p>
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
      }),
    [record, report?.previous, report?.storageFreeGb],
  );
  const verdict = boardVerdict(cells);

  return (
    <div className="rig-board" data-rig-panel={verdict.state}>
      <div className="rig-head">
        <button type="button" className="rig-connect" onClick={() => void connect()} disabled={busy} data-rig-connect>
          {busy ? 'connecting' : report === null ? 'connect rig' : 'connect again'}
        </button>
        <p className="rig-kind mono" data-rig-kind>
          {record === null ? 'no rig connected' : recordLine(record)}
        </p>
      </div>

      {refusal === null ? null : (
        <p className="rig-refusal" role="alert" data-rig-refusal>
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

      {record === null ? null : (
        <>
          <p className="rig-drift" data-rig-drift>
            {driftLine(report?.previous ?? null, report?.drift ?? [])}
          </p>
          <p className="rig-line mono" data-rig-line>
            {rigLine(record)}
          </p>
          <CaptureStrip record={record} simulation={record.kind === 'simulated'} />

          <ol className="rig-facts" data-rig-facts>
            {hashedFacts(record).map((row) => (
              <li key={row.key} className="rig-fact" data-fact={row.key} data-fact-state={row.value === null ? 'unknown' : 'known'}>
                <span className="rig-fact-label mono">{row.label}</span>
                <span className="rig-fact-value mono">{row.value ?? 'unknown'}</span>
                {row.reason === null ? null : <span className="rig-fact-reason">{row.reason}</span>}
                {row.hash === null ? null : <span className="rig-fact-hash mono">{row.hash.slice(0, 8)}</span>}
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
