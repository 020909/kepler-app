import { useEffect, useState, type JSX } from 'react';
import { stationById } from '@renderer/design/shell';
import { REFERENCE_EPISODES, entryFromHash, expectationFromHash } from './expectation-fixtures';
import { ExpectationBox } from './ExpectationBox';
import { ExpectationRow } from './ExpectationRow';
import { LaunchPanel } from './LaunchPanel';
import { LAUNCH_FIXTURES, launchFromHash } from './launch-fixtures';
import type { AttemptView } from './launch';
import { BillStrip } from '../code/BillStrip';
import { BILL_FIXTURES } from '../code/bill-fixtures';
import type { ExpectationAnswer } from '../../../../shared/expectation';

const STATION = stationById('train');

/**
 * The launch surface, for the one thing a launch has to ask first.
 *
 * Kepler asks for three things in one field before a fit exists: what you changed,
 * what you expect the number to be, and which episodes are behind it. Only a surface
 * that owns the launch can ask, which is why this is here rather than in a tracker.
 *
 * The box is the only place in the product where typing is allowed, and it is two
 * lines. When a run has answered, the same expectation comes back as one computed row
 * above the brief; this station shows it too, because the person who wrote it is
 * still standing here.
 */
export function TrainStation(): JSX.Element {
  const [answer, setAnswer] = useState<ExpectationAnswer | null>(null);
  // A run can name what a person typed as well as what came back, so the refused state
  // is lookable too: an expectation that rests on an absent episode has a face.
  const [seed, setSeed] = useState<ReturnType<typeof entryFromHash>>(null);
  const [attempt, setAttempt] = useState<AttemptView>(LAUNCH_FIXTURES.ready);
  // What the surface says when a start could not become an attempt. Kept as the sentence
  // rather than a flag, so the thing a person reads is the thing that was decided.
  const [unstarted, setUnstarted] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setAnswer(expectationFromHash(window.location.hash));
    setSeed(entryFromHash(window.location.hash));
    setAttempt(launchFromHash(window.location.hash) ?? LAUNCH_FIXTURES.ready);
  }, []);

  // A running attempt says how long it has been running, and that number has to move: a
  // clock stopped at the moment the page loaded is a stale number wearing a live face.
  useEffect(() => {
    if (attempt.state !== 'running') return undefined;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [attempt.state]);

  // The launcher is E2's half of step 26. Until it exists nothing here can create an
  // attempt, and this is where the surface says so rather than painting a running
  // attempt with no process behind it. When the launcher lands, this handler is the
  // single call that changes.
  const onStart = (candidate: AttemptView): void => {
    setUnstarted(`nothing started: this build has no launcher, so ${candidate.plan.attemptId} does not exist yet`);
  };

  return (
    <section className="station train" aria-labelledby="station-title" data-station-body="train">
      <div className="station-head">
        <h1 className="station-title" id="station-title">
          {STATION.title}
        </h1>
        <p className="station-statement">{STATION.statement}</p>
      </div>

      <ExpectationBox
        attemptId="413"
        referenceEpisodes={REFERENCE_EPISODES}
        value={seed}
        onAnswer={setAnswer}
      />

      <div className="train-launch">
        <LaunchPanel attempt={attempt} onStart={onStart} nowMs={nowMs} />
        <div className="train-beside">
          <BillStrip bill={BILL_FIXTURES.priced} />
          <ExpectationRow answer={answer} />
        </div>
      </div>

      {unstarted === null ? null : (
        <p className="launch-unstarted mono" data-unstarted>
          {unstarted}
        </p>
      )}
    </section>
  );
}
