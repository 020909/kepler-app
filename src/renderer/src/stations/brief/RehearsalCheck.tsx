import { useState, type JSX } from 'react';
import { refusalSentence } from '../../../../shared/refusal';
import type { RehearsalReport } from '../../../../shared/rehearsal';

/**
 * The refusal rehearsal, in the window.
 *
 * CI runs six claims through the product's own checks and prints six lines; until now the window
 * could not show them, so the demo's last beat had two truths waiting to appear. This is the same
 * rehearsal through the same module — `kepler:rehearsal:run` — printing the same six lines, so what
 * a person reads here is what a build fails on.
 *
 * It runs in the app's scratch folder rather than the folder that is open. The button says so,
 * because a surface that runs something on a person's behalf owes them the location.
 */
export function RehearsalCheck(): JSX.Element {
  const [report, setReport] = useState<RehearsalReport | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const ask = (): void => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.rehearse !== 'function') {
      setRefusal('this build exposes no channel to run the rehearsal');
      return;
    }
    setRunning(true);
    setRefusal(null);
    void bridge
      .rehearse()
      .then((answer) => {
        setRunning(false);
        setReport(answer);
      })
      .catch((error: unknown) => {
        setRunning(false);
        setReport(null);
        setRefusal(refusalSentence(error));
      });
  };

  return (
    <section
      className="rehearsal"
      data-rehearsal={report === null ? 'idle' : report.held ? 'held' : 'broken'}
      aria-label="The refusal rehearsal"
    >
      <div className="rehearsal-head">
        <span className="rehearsal-title">The refusal rehearsal</span>
        <button type="button" className="rehearsal-run" data-rehearsal-run onClick={ask} data-running={running ? 'yes' : 'no'}>
          {running ? 'running\u2026' : 'run the six claims'}
        </button>
      </div>
      <p className="rehearsal-note mono">
        six claims through the product&rsquo;s own checks, in this app&rsquo;s scratch folder rather
        than the one that is open
      </p>

      {report === null ? null : (
        <>
          <ol className="rehearsal-lines">
            {report.lines.map((one) => (
              <li key={one} className="rehearsal-line mono" data-rehearsal-line>
                {one}
              </li>
            ))}
          </ol>
          <p className="rehearsal-verdict mono" data-rehearsal-verdict={report.held ? 'held' : 'broken'}>
            {`rehearsal ${report.sentence}`}
          </p>
          <p className="rehearsal-folder mono" data-rehearsal-folder>
            {report.folder}
          </p>
        </>
      )}

      {refusal === null ? null : (
        <p className="rehearsal-refusal mono" data-rehearsal-refusal>
          {refusal}
        </p>
      )}
    </section>
  );
}
