import { useEffect, useState, type JSX } from 'react';
import { stationById } from '@renderer/design/shell';
import { REFERENCE_EPISODES, entryFromHash, expectationFromHash } from './expectation-fixtures';
import { ExpectationBox } from './ExpectationBox';
import { ExpectationRow } from './ExpectationRow';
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

  useEffect(() => {
    setAnswer(expectationFromHash(window.location.hash));
    setSeed(entryFromHash(window.location.hash));
  }, []);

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

      <ExpectationRow answer={answer} />
    </section>
  );
}
