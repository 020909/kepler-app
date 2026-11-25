import type { JSX } from 'react';
import { sentenceFor } from '../audit/reasons';
import { sampleLine, statesByFailure, validityLines, type SampleView } from './design';

export interface SamplePanelProps {
  readonly sample: SampleView | null;
  /** Opens the recording an exclusion removed. The panel does not navigate itself. */
  readonly onOpenRecording?: (episode: number) => void;
}

/**
 * The sample, read: what every number in this station was actually measured over.
 *
 * The row names the thing, and the three lines under it are the facts that decide
 * whether the number means anything: how many states, whether they were held out of
 * training, and whether any of them came from the candidate's own dataset revision.
 * `held out: no` is the sentence the product exists for on day one, because training
 * on the test states is the error that invalidates a quarter of the comparisons
 * published in this field.
 *
 * The state list is sorted by how often the candidate failed on each state, so the top
 * of the list is what the policy cannot do. A frame nobody could read says `no frame`
 * in its slot rather than leaving a blank that looks like a picture of nothing.
 *
 * Membership is one sentence, because it is the sentence the engineer repeats to their
 * manager: `41/50 scored · 4 quarantined · 5 not run`. Each excluded episode carries
 * the reason it is out and the path back to the recording that took it out.
 */
export function SamplePanel({ sample, onOpenRecording }: SamplePanelProps): JSX.Element | null {
  if (sample === null) {
    return null;
  }
  const lines = validityLines(sample);
  const states = statesByFailure(sample.states);
  const worst = states[0] ?? null;

  return (
    <section className="sample" aria-label="Sample">
      <header className="sample-head">
        <p className="sample-line mono">{sampleLine(sample)}</p>
        {worst === null ? null : (
          <p className="sample-worst mono">
            {`worst state ${worst.index}: failed ${worst.failures} of ${worst.trials}`}
          </p>
        )}
      </header>

      <ul className="sample-validity">
        {lines.map((line) => (
          <li
            key={line.id}
            className={line.trouble ? 'sample-validity-row is-trouble' : 'sample-validity-row'}
            data-validity={line.id}
            data-trouble={line.trouble ? 'yes' : null}
          >
            {line.sentence}
          </li>
        ))}
      </ul>

      <ol className="sample-states">
        {states.map((state) => (
          <li className="sample-state" key={state.id} data-failures={state.failures}>
            <span className="sample-thumb" aria-hidden="true">
              {state.thumbnail === null ? (
                <span className="sample-thumb-missing mono">no frame</span>
              ) : (
                <img className="sample-thumb-image" src={state.thumbnail} alt="" />
              )}
            </span>
            <span className="sample-state-id mono">{state.id}</span>
            <span className="sample-state-count mono">
              {`${state.failures}/${state.trials} failed`}
            </span>
          </li>
        ))}
      </ol>

      <div className="sample-out">
        <p className="sample-out-head mono">
          {sample.excluded.length === 0
            ? 'nothing is out of this sample'
            : `${sample.excluded.length} episodes are out of this sample`}
        </p>
        {sample.excluded.length === 0 ? null : (
          <ul className="sample-exclusions">
            {sample.excluded.map((row) => (
              <li className="sample-exclusion" key={row.row} data-reason={row.reason}>
                <span className="sample-exclusion-id mono">{`episode ${row.episode}`}</span>
                <span className="sample-exclusion-reason">{sentenceFor(row.reason)}</span>
                <span className="sample-exclusion-actor mono">{`${row.actor} \u00b7 ${row.at}`}</span>
                <button
                  type="button"
                  className="sample-exclusion-open mono"
                  disabled={onOpenRecording === undefined}
                  onClick={() => onOpenRecording?.(row.episode)}
                >
                  {onOpenRecording === undefined ? 'no recording to open' : 'open recording'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
