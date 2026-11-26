import { useMemo, useState, type JSX } from 'react';
import type { RigStartDistribution } from '../../../../main/rig/agent';
import type { RigRecord } from '../../../../shared/rig';
import { refusalSentence } from '../../../../shared/refusal';
import { motionReference, wristGate, type GateBuffer, type MotionReference } from './wrist-gate';

/**
 * Nine squares under the capture strip, one amber, and a sentence naming the fix.
 *
 * The keep key is the point of the surface: it is coloured by the verdict, it works whatever the
 * verdict, and pressing it puts the rig back to its start so the next take begins where this one did.
 * A gate that blocked would be turned off within a week.
 */
export function WristGate({
  buffer,
  record,
  intervalMs,
  startDistribution = null,
  now,
}: {
  readonly buffer: GateBuffer;
  readonly record: RigRecord | null;
  readonly intervalMs: number | null;
  /** Where takes begin on this rig, or null when the rig did not say. */
  readonly startDistribution?: RigStartDistribution | null;
  /** Epoch milliseconds; the calibration's age is judged against it rather than against a render. */
  readonly now: number;
}): JSX.Element {
  const [reference, setReference] = useState<MotionReference | null>(null);
  const [kept, setKept] = useState<{ readonly at: number; readonly verdict: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const verdict = useMemo(
    () => wristGate({ buffer, record, intervalMs, reference, startDistribution, now }),
    [buffer, record, intervalMs, reference, startDistribution, now],
  );
  const firstAmber = verdict.cells.find((entry) => entry.state === 'warn') ?? null;
  const firstWaiting = verdict.cells.find((entry) => entry.state === 'wait') ?? null;

  const keep = async () => {
    const bridge = window.kepler;
    const motion = motionReference(buffer);
    if (motion !== null) setReference(motion);
    setKept({ at: Date.now(), verdict: verdict.verdict });
    if (bridge?.rigReset === undefined) {
      setError('this window has no bridge to the rig, so the arm was not put back');
      return;
    }
    try {
      // A rig that refuses the reset still kept the take, so the refusal is reported beside the
      // kept line rather than swallowed: the arm is where it was, and the person needs to know.
      const answer = await bridge.rigReset();
      setError(answer.ok ? null : answer.refusal);
    } catch (failure) {
      setError(refusalSentence(failure));
    }
  };

  return (
    <div className="strip-gate" data-wrist-gate={verdict.verdict}>
      <div className="gate-head">
        <p className="gate-title mono">at the wrist · nine checks over this take</p>
        <button
          type="button"
          className="gate-keep"
          data-gate-keep={verdict.verdict}
          data-gate-keep-tried={kept === null ? 'no' : 'yes'}
          onClick={() => void keep()}
        >
          keep the take and reset
        </button>
      </div>

      <ol className="gate-cells">
        {verdict.cells.map((entry) => (
          <li key={entry.id} className="gate-cell" data-gate-cell={entry.id} data-gate-state={entry.state} title={entry.fix ?? entry.label}>
            <span className="gate-cell-label">{entry.label}</span>
            <span className="gate-cell-reading mono">{entry.reading}</span>
          </li>
        ))}
      </ol>

      <p className="gate-sentence" data-gate-sentence>
        {verdict.sentence}
      </p>

      {firstAmber?.fix == null ? null : (
        <p className="gate-fix" data-gate-fix>
          {firstAmber.label}: {firstAmber.fix}
        </p>
      )}
      {firstAmber === null && firstWaiting?.fix != null ? (
        <p className="gate-wait" data-gate-wait>
          {firstWaiting.label}: {firstWaiting.fix}
        </p>
      ) : null}

      {kept === null ? null : (
        <p className="gate-kept mono" data-gate-kept={kept.verdict}>
          take kept at {new Date(kept.at).toISOString().slice(11, 19)} with a {kept.verdict} verdict
          {reference === null ? ', which leaves no reference for the next one' : ', and its motion is the reference for the next one'}
        </p>
      )}

      {error === null ? null : (
        <p className="capture-refusal" role="alert" data-gate-error>
          {error}
        </p>
      )}
    </div>
  );
}
