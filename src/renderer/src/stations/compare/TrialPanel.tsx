import { useEffect, useState, type JSX } from 'react';
import { halfRun, labelOf, resolved, type TrialReport } from '../../../../shared/trial';
import './trial.css';

type TrialBridge = { readonly trial?: (request: { root?: string; sample: string; arms: { candidate: string; baseline: string } }) => Promise<TrialReport> } | undefined;

function bridge(): TrialBridge {
  return (typeof window === 'undefined' ? undefined : window.kepler) as TrialBridge;
}

/**
 * The paired trial (spec 2.21): one row per state per arm, with the arm's name hidden until that row
 * is scored.
 *
 * The blindness is per row, not per trial: a row reads `A` and `B` while either side is unscored, and
 * flips to `cand` and `base` the moment both are, so a person watching the trial cannot learn which
 * arm they are watching from the row above the one being performed. A row only one arm has run is
 * hatched and printed as such, because a half-run state is not a failure and counting it as one is how
 * a trial loses a day.
 */
export function TrialPanel({ request }: { readonly request: { root: string | null; sample: string; arms: { candidate: string; baseline: string } | null } }): JSX.Element | null {
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<TrialReport | null>(null);
  const [sentence, setSentence] = useState<string | null>(null);

  useEffect(() => {
    const onOpen = (): void => setOpen((was) => !was);
    window.addEventListener('kepler:trial', onOpen);
    return () => window.removeEventListener('kepler:trial', onOpen);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    if (request.root === null || request.arms === null) {
      setReport(null);
      setSentence(
        request.root === null
          ? 'no dataset is open, so there are no two arms to pair'
          : 'this folder holds fewer than two scored attempts, so there is no pair of arms to run',
      );
      return undefined;
    }
    const channel = bridge();
    if (typeof channel?.trial !== 'function') {
      setSentence('this build cannot read a trial');
      return undefined;
    }
    let live = true;
    setSentence(null);
    void channel
      .trial({ root: request.root, sample: request.sample, arms: request.arms })
      .then((next) => {
        if (live) setReport(next);
      })
      .catch((reason: unknown) => {
        if (live) setSentence(`the trial could not be read: ${reason instanceof Error ? reason.message : String(reason)}`);
      });
    return () => {
      live = false;
    };
  }, [open, request.root, request.sample, request.arms]);

  if (!open) return null;

  return (
    <section
      className="trial"
      aria-label="The paired trial"
      data-trial={report === null ? 'reading' : report.refusal !== null ? 'refused' : 'paired'}
    >
      <div className="trial-head">
        <p className="trial-title">Paired over the sample</p>
        <p className="trial-line mono" data-trial-line>
          {sentence ?? report?.refusal ?? report?.line ?? 'reading the two arms'}
        </p>
        {report === null || report.refusal !== null ? null : (
          <p className="trial-verdict mono" data-trial-verdict={report.verdict.p === null ? 'none' : report.verdict.p < 0.05 ? 'decided' : 'inside'}>
            {report.verdict.sentence}
          </p>
        )}
      </div>

      {report === null || report.refusal !== null ? null : (
        <ol className="trial-rows">
          {report.rows.map((row) => {
            const shown = resolved(row);
            return (
              <li
                key={row.state.id}
                className={halfRun(row) ? 'trial-row is-half' : 'trial-row'}
                data-trial-row={row.state.id}
                data-half={halfRun(row) ? 'true' : 'false'}
                data-revealed={shown ? 'true' : 'false'}
              >
                <span className="trial-state mono">{row.state.label}</span>
                {row.cells.map((cell) => (
                  <span
                    key={cell.arm}
                    className={`trial-cell mono trial-${cell.success === null ? 'unrun' : cell.success ? 'pass' : 'fail'}`}
                    data-cell={cell.arm}
                    data-label={labelOf(cell, shown)}
                  >
                    {cell.success === null ? '\u2013' : cell.success ? 'ok' : 'no'}
                  </span>
                ))}
              </li>
            );
          })}
        </ol>
      )}

      {report === null || report.refusal !== null ? null : (
        <p className="trial-foot mono" data-trial-foot>
          {`${report.counts.candidateOnly} candidate only \u00b7 ${report.counts.baselineOnly} baseline only \u00b7 ${report.counts.both} both \u00b7 ${report.counts.neither} neither \u00b7 ${report.counts.halfRun} half run`}
        </p>
      )}
    </section>
  );
}
