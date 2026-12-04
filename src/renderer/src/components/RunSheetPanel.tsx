import { useEffect, useState, type JSX } from 'react';
import type { RunSheet } from '../../../main/run-sheet/index';
import { rowLine } from '../../../shared/run-sheet';

/** The attempt a capture names, so a harness can render a sheet without a run in flight. */
function attemptFromHash(): string | null {
  if (typeof window === 'undefined') return null;
  const named = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('attempt');
  return named !== null && named !== '' ? named : null;
}

/**
 * The four keys this run carries, and what each one makes it share.
 *
 * A run is not identified by its config file: two attempts can run one config on different
 * weights, sets, machines or serving modes. So the sheet prints the four keys the specification
 * names, and each row opens the attempts that share it — the comparison is the value, not a
 * substring of it, so `act@9f3c` and `act@9f3d` stay two experiments apart.
 *
 * Every value comes from the record through one channel. A key the record cannot prove is shown
 * with the sentence saying which fact is missing, because a row with a plausible default would be
 * compared against a real one.
 */
export function RunSheetPanel(): JSX.Element | null {
  const [attemptId, setAttemptId] = useState<string | null>(attemptFromHash);
  const [sheet, setSheet] = useState<RunSheet | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (attemptId !== null) return undefined;
    const newest = window.kepler?.attempts;
    if (typeof newest !== 'function') return undefined;
    let live = true;
    void newest(1)
      .then((rows) => {
        if (live && rows.length > 0) setAttemptId(rows[0]!.id);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [attemptId]);

  useEffect(() => {
    if (attemptId === null) return undefined;
    const read = window.kepler?.runSheet;
    if (typeof read !== 'function') {
      setRefusal('this build exposes no run sheet channel');
      return undefined;
    }
    let live = true;
    void read(attemptId)
      .then((result) => {
        if (live) {
          setSheet(result);
          setRefusal(null);
        }
      })
      .catch((reason: unknown) => {
        if (live) setRefusal(reason instanceof Error ? reason.message : String(reason));
      });
    return () => {
      live = false;
    };
  }, [attemptId]);

  if (attemptId === null && refusal === null) return null;

  return (
    <section className="inspector-section run-sheet" data-run-sheet-fold={sheet !== null && sheet.rows.filter((row) => row.value === null).length >= 2 ? "yes" : "no"} data-run-sheet={sheet === null ? 'reading' : sheet.attemptId}>
      <p className="inspector-heading" title="Every key here belongs to the run, not to one episode">Identity</p>
      {/* The keys are the run's, not one episode's. Said here because a reader who assumed
          per-episode would read a shared row as that episode's own. */}
      <p className="run-sheet-scope" data-run-sheet-scope="attempt">
        every key here belongs to the run, not to one episode
      </p>
      {sheet === null || sheet.rows.filter((row) => row.value === null).length < 2 ? null : (
        <p
          className="run-sheet-unknown"
          data-run-sheet-unknown={sheet.rows.filter((row) => row.value === null).length}
          title={`Not recorded for this run: ${sheet.rows.filter((row) => row.value === null).map((row) => row.kind).join(', ')}`}
        >
          {`${sheet.rows.filter((row) => row.value === null).length} keys not recorded`}
        </p>
      )}
      {refusal === null ? null : (
        <p className="run-sheet-refusal mono" data-run-sheet-refusal>
          {refusal}
        </p>
      )}
      {sheet === null
        ? null
        : sheet.rows.map((row) => {
            const sibling = sheet.siblings.find((entry) => entry.kind === row.kind);
            const chosen = open === row.kind;
            return (
              <div key={row.kind} className="run-sheet-row" data-run-sheet-row={row.kind}>
                <button
                  type="button"
                  className={`run-sheet-line mono${row.value === null ? ' is-unknown' : ''}`}
                  data-run-sheet-value={row.value ?? 'unknown'}
                  aria-expanded={chosen}
                  onClick={() => setOpen(chosen ? null : row.kind)}
                >
                  {rowLine(row)}
                </button>
                {chosen ? (
                  <p className="run-sheet-card mono" data-run-sheet-card={row.kind}>
                    {row.value === null ? row.absence ?? rowLine(row) : sibling?.line ?? 'no other attempt shares this key'}
                    {row.value !== null && sibling !== undefined && sibling.others.length > 0
                      ? ` · ${sibling.others.map((entry) => entry.attemptId.slice(0, 8)).join(', ')}`
                      : ''}
                  </p>
                ) : null}
              </div>
            );
          })}
    </section>
  );
}
