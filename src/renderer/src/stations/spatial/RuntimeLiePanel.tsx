import { useEffect, useState, type JSX } from 'react';
import type { RuntimeTrace } from '../../../../shared/invariants/runtime.ts';
import type { InvariantFinding } from '../../../../shared/invariants/types.ts';
import { playheadAt, runtimeLies, tickLabel } from './runtime-lies';
import './runtime-lies.css';

/**
 * The physics lie panel for a run: what the step log proved, placed at the frame it happened on.
 *
 * The panel answers three questions and nothing else. Is there a blocking finding in this run? Where
 * exactly? And what does the frame there hold? It never decides that a run is clean: it prints the
 * findings the runtime checks returned, and when there are none it says how many frames they were
 * read from, because "no findings" over no frames is not a clean bill.
 */
export function RuntimeLiePanel({ trace, findings }: { readonly trace: RuntimeTrace | null; readonly findings: readonly InvariantFinding[] }): JSX.Element {
  const rows = runtimeLies(trace, findings);
  const [playhead, setPlayhead] = useState(-1);

  useEffect(() => {
    setPlayhead(-1);
  }, [trace]);

  const head = playheadAt(trace, playhead < 0 ? 0 : playhead);
  const frame = trace === null || head.index < 0 ? null : (trace.frames[head.index] ?? null);
  const seek = (row: { readonly frame: number }): void => {
    setPlayhead(row.frame < 0 ? 0 : row.frame);
  };

  return (
    <section className="runtime-lies" aria-label="Run physical findings" data-runtime-lies={trace === null ? 'absent' : findings.length === 0 ? 'clean' : 'found'}>
      <header className="runtime-lies-head">
        <p className="workspace-title">Run findings</p>
        {trace === null ? null : <span className="runtime-lies-count" data-runtime-frames={trace.frames.length}>{trace.frames.length} frames</span>}
      </header>

      {trace === null ? <p className="workspace-note" data-runtime-note="no-run">No run in this project yet</p> : null}
      {trace !== null && rows.length === 0 ? <p className="workspace-note" data-runtime-note="clean">No blocking findings</p> : null}

      {rows.length === 0 ? null : (
        <ul className="runtime-lies-rows" data-runtime-findings={rows.length}>
          {rows.map((row) => (
            <li key={row.id} className="runtime-lies-row" data-runtime-finding={row.id}>
              <button
                type="button"
                className="runtime-lies-open"
                data-runtime-open={row.id}
                aria-pressed={row.frame >= 0 && row.frame === playhead}
                title={row.finding.sentence}
                onClick={() => seek(row)}
              >
                <span className="runtime-lies-code" data-severity={row.finding.severity}>{row.finding.code}</span>
                <span className="runtime-lies-subject">{row.finding.subject}</span>
                <span className="runtime-lies-tick">{tickLabel(row.tick)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {trace === null || rows.length === 0 || playhead < 0 ? null : (
        <div className="runtime-lies-playhead" data-runtime-playhead={head.index} data-runtime-playhead-t={head.t ?? ''}>
          <label className="runtime-lies-scrub">
            <span className="workspace-label">Frame</span>
            <input
              type="range"
              min={0}
              max={Math.max(0, trace.frames.length - 1)}
              value={head.index < 0 ? 0 : head.index}
              aria-label="Run frame"
              onChange={(event) => setPlayhead(Number(event.currentTarget.value))}
            />
          </label>
          <span className="runtime-lies-readout" data-runtime-readout>{`${head.index} · ${tickLabel(head.t)}`}</span>
          {frame?.contactDepth === undefined ? null : (
            <span className="runtime-lies-readout" data-runtime-depth>{(frame.contactDepth * 1000).toFixed(1)} mm deep</span>
          )}
        </div>
      )}
    </section>
  );
}
