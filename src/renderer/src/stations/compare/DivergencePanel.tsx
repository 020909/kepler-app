import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { ledgerLine, type DivergenceReport } from '../../../../shared/events';
import './divergence.css';

type DivergenceBridge = { readonly events?: (request: { root: string; episodes: readonly number[] }) => Promise<DivergenceReport> } | undefined;

function bridge(): DivergenceBridge {
  return (typeof window === 'undefined' ? undefined : window.kepler) as DivergenceBridge;
}

/**
 * The divergence ledger (spec 2.14): two artefacts held as one, stepped by event.
 *
 * `[` and `]` move the shared event index, and both columns move together because they are reading
 * one index rather than two clocks — a playhead pair that can drift is the bug this surface exists to
 * remove. `N` jumps the index to the ledger's own row, so "where did they part" is one key.
 *
 * The listeners are installed once for the life of the surface and read the current index from a ref:
 * a listener registered inside a render captures the render that registered it, and two keys landing
 * inside one render would reach the previous one.
 *
 * The mean skew is reported and not judged, and the surface says which it is doing. A wide skew can
 * mean the same task at two speeds, or that the warp is stretching one artefact onto another that is
 * not its pair, and no number in this column can tell those apart — so the column does not claim to.
 */
export function DivergencePanel({ request }: { readonly request: { root: string | null; episodes: readonly number[] } }): JSX.Element | null {
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<DivergenceReport | null>(null);
  const [sentence, setSentence] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const atRef = useRef(0);
  const reportRef = useRef<DivergenceReport | null>(null);

  useEffect(() => {
    atRef.current = at;
  }, [at]);
  useEffect(() => {
    reportRef.current = report;
  }, [report]);

  const step = useCallback((direction: 1 | -1): void => {
    const current = reportRef.current;
    const count = current?.leftEvents.length ?? 0;
    if (count === 0) return;
    setAt((was) => Math.max(0, Math.min(count - 1, was + direction)));
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === '[') {
        event.preventDefault();
        step(-1);
        return;
      }
      if (event.key === ']') {
        event.preventDefault();
        step(1);
        return;
      }
      if (event.key.toLowerCase() === 'n') {
        const current = reportRef.current;
        if (current === null) return;
        const row = current.rows[0];
        if (row === undefined) return;
        const index = current.leftEvents.findIndex((one) => one.frame === row.frame);
        setAt(index >= 0 ? index : 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, step]);

  useEffect(() => {
    const onOpen = (): void => setOpen((was) => !was);
    window.addEventListener('kepler:divergence', onOpen);
    return () => window.removeEventListener('kepler:divergence', onOpen);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    if (request.root === null || request.episodes.length < 2) {
      setReport(null);
      setSentence(
        request.root === null
          ? 'no dataset is open, so there are no two artefacts to hold as one'
          : 'two episodes of the open folder are needed to align anything, and the record named fewer',
      );
      return undefined;
    }
    const channel = bridge();
    if (typeof channel?.events !== 'function') {
      setSentence('this build cannot read a divergence');
      return undefined;
    }
    let live = true;
    setSentence(null);
    void channel
      .events({ root: request.root, episodes: request.episodes })
      .then((next) => {
        if (!live) return;
        setReport(next);
        setAt(0);
      })
      .catch((reason: unknown) => {
        if (live) setSentence(`the alignment could not be read: ${reason instanceof Error ? reason.message : String(reason)}`);
      });
    return () => {
      live = false;
    };
  }, [open, request.root, request.episodes]);

  if (!open) return null;

  const leftEvents = report?.leftEvents ?? [];
  const rightEvents = report?.rightEvents ?? [];
  const current = leftEvents[Math.min(at, Math.max(0, leftEvents.length - 1))];

  return (
    <section
      className="divergence"
      aria-label="The divergence ledger"
      data-divergence={report === null ? 'reading' : report.refusal !== null ? 'refused' : report.rows.length === 0 ? 'agreed' : 'parted'}
    >
      <div className="divergence-head">
        <p className="divergence-title">Held as one, stepped by event</p>
        <p className="divergence-line mono" data-divergence-line>
          {sentence ?? report?.refusal ?? report?.sentence ?? 'reading the two artefacts'}
        </p>
        {report === null ? null : (
          <p className="divergence-meta mono" data-divergence-meta>
            {`${leftEvents.length} events \u00b7 ${report.pairs.length} paired \u00b7 ${report.leftOnly} only here \u00b7 ${report.rightOnly} only there \u00b7 skew ${report.meanSkew.toFixed(0)} frames`}
          </p>
        )}
      </div>

      <div className="divergence-split">
        <ol className="divergence-column" data-divergence-side="left">
          {leftEvents.map((event, index) => (
            <li
              key={event.frame}
              className={index === at ? 'divergence-event is-here' : 'divergence-event'}
              data-event={event.frame}
              data-current={index === at ? 'true' : 'false'}
            >
              <span className="mono">{`${index} \u00b7 frame ${event.frame}`}</span>
              <span className="mono divergence-joint">{event.joint ?? ''}</span>
            </li>
          ))}
        </ol>
        <ol className="divergence-column" data-divergence-side="right">
          {rightEvents.map((event) => (
            <li key={event.frame} className="divergence-event" data-event={event.frame}>
              <span className="mono">{`frame ${event.frame}`}</span>
              <span className="mono divergence-joint">{event.joint ?? ''}</span>
            </li>
          ))}
        </ol>
      </div>

      {report === null || report.rows.length === 0 ? null : (
        <ol className="divergence-ledger" data-divergence-rows={String(report.rows.length)}>
          {report.rows.map((row) => (
            <li key={`${row.joint}:${row.frame}`} className="divergence-row mono" data-ledger-row={row.joint}>
              {ledgerLine(row)}
            </li>
          ))}
        </ol>
      )}

      <p className="divergence-foot mono" data-divergence-foot>
        {`[ and ] step one event, N jumps to the ledger's first row \u00b7 ${current === undefined ? 'no event in view' : `event ${at + 1} of ${leftEvents.length}`}`}
      </p>

      <p className="divergence-note mono" data-divergence-note={report === null ? 'none' : report.meanSkew > 15 ? 'wide' : 'narrow'}>
        {report === null
          ? 'the skew is reported, not judged'
          : report.meanSkew > 15
            ? `skew ${report.meanSkew.toFixed(0)} frames is wide: the warp may be pairing two artefacts that are not a pair, and this column reports the skew rather than deciding that for you`
            : `skew ${report.meanSkew.toFixed(0)} frames is the mean distance the warp moved an event to pair it`}
      </p>
    </section>
  );
}
