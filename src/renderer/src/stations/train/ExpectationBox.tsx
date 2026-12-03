import { useEffect, useMemo, useState, type JSX } from 'react';
import type { ExpectationAnswer } from '../../../../shared/expectation';
import { answerFor, parseEpisodes, type EntryInput } from './expectation';

export interface ExpectationBoxProps {
  /** The attempt this expectation is for. Named, because a row must say what it is about. */
  readonly attemptId: string;
  /** Episode ids the dataset holds, offered as chips so nobody types an id that cannot exist. */
  readonly referenceEpisodes?: readonly number[];
  readonly value?: EntryInput | null;
  /** Called on every edit with the entry, and with the answer the shared arithmetic produced. */
  readonly onAnswer?: (answer: ExpectationAnswer) => void;
  /**
   * The entry as typed, which is what gets written to the attempt's record when the run starts.
   *
   * The record keeps three typed columns and the change line, so the box has to hand over the entry
   * rather than only the preview the arithmetic produced.
   */
  readonly onEntry?: (entry: EntryInput) => void;
  /**
   * Called when a person asks the record to check the entry against the dataset it names.
   *
   * The preview above is the same arithmetic run locally, which is what makes typing bearable;
   * this is the call that goes through the channel, over the dataset the run would actually read.
   */
  readonly onCheck?: (entry: EntryInput) => void;
  /** Why the last check did not answer, in the channel's words. */
  readonly checkRefusal?: string | null;
}

/**
 * The two-line box on the launch form: what you changed, and what you expect.
 *
 * Line one is the change, typed. Line two is three typed columns — an expected rate, the
 * band you would call agreement, and the episodes behind it — and the episodes are
 * offered from the dataset rather than typed from memory, because an expectation about
 * initial states that do not exist is a wish.
 *
 * This is the only place in the product where typing is allowed. The one sentence of
 * free prose belongs after the run, when a person says what surprised them.
 *
 * The refusal is the resolver's sentence, printed verbatim, and it arrives before the
 * launch: finding out after the run that an expectation could not be checked is how an
 * expectation becomes an excuse.
 */
export function ExpectationBox({
  attemptId,
  referenceEpisodes = [],
  value = null,
  onAnswer,
  onEntry,
  onCheck,
  checkRefusal = null,
}: ExpectationBoxProps): JSX.Element {
  const [change, setChange] = useState(value?.change ?? '');
  const [expected, setExpected] = useState(value === null ? '' : String(value.expectedRate));
  const [tolerance, setTolerance] = useState(value === null ? '' : String(value.tolerancePoints));
  const [episodes, setEpisodes] = useState((value?.episodes ?? []).join(', '));

  useEffect(() => {
    if (value === null) return;
    setChange(value.change ?? '');
    setExpected(String(value.expectedRate));
    setTolerance(String(value.tolerancePoints));
    setEpisodes(value.episodes.join(', '));
  }, [value]);

  const entry: EntryInput = {
    attemptId,
    change,
    expectedRate: Number(expected),
    tolerancePoints: Number(tolerance),
    episodes: parseEpisodes(episodes),
  };

  const answer = useMemo(
    () => answerFor({ entry, referenceEpisodes }),
    // The entry is rebuilt every render; its fields are what matter. The episodes are keyed by
    // their contents rather than by the array's identity: a caller that passes a fresh `[]` on
    // every render would otherwise rebuild the answer, fire the effect below, re-render, and go
    // round for ever — which is a hang, not a warning, and it took a hanging suite to find.
    [attemptId, expected, tolerance, episodes, referenceEpisodes.join(',')],
  );

  useEffect(() => {
    onAnswer?.(answer);
  }, [answer, onAnswer]);

  useEffect(() => {
    onEntry?.(entry);
  }, [attemptId, change, expected, tolerance, episodes, onEntry]);

  const named = new Set(entry.episodes);

  return (
    <section
      className="expectation"
      data-expectation={answer.refusal === null ? 'ready' : 'refused'}
      data-touched={change !== '' || expected !== '' || tolerance !== '' || episodes !== '' ? 'yes' : 'no'}
      aria-label="The expectation"
    >
      <header className="t-widget-head">
        <p className="t-widget-label">Hypothesis</p>
      </header>
      <label className="expectation-line" htmlFor="expectation-change">
        <span className="expectation-label">What changed</span>
        <input
          className="expectation-input"
          id="expectation-change"
          type="text"
          value={change}
          placeholder="retargeted the wrist camera to the recipe view"
          onChange={(event) => setChange(event.target.value)}
        />
      </label>

      <div className="expectation-line">
        <span className="expectation-label">Expected success</span>
        <div className="expectation-fields">
          <input
            className="expectation-number mono"
            aria-label="expected success rate, in points"
            type="number"
            min={0}
            max={100}
            value={expected}
            onChange={(event) => setExpected(event.target.value)}
          />
          <span className="expectation-unit mono">% ±</span>
          <input
            className="expectation-number mono"
            aria-label="the band you would call consistent, in points"
            type="number"
            min={0}
            max={100}
            value={tolerance}
            onChange={(event) => setTolerance(event.target.value)}
          />
          <span className="expectation-unit mono">·</span>
          <input
            className="expectation-episodes mono"
            aria-label="episode ids behind it"
            type="text"
            value={episodes}
            placeholder="episodes 401, 402, 588"
            onChange={(event) => setEpisodes(event.target.value)}
          />
        </div>
      </div>

      {referenceEpisodes.length === 0 ? null : (
        <div className="expectation-chips" role="group" aria-label="Episodes in the reference set">
          {referenceEpisodes.slice(0, 20).map((episode) => (
            <button
              type="button"
              className="expectation-chip mono"
              key={episode}
              aria-pressed={named.has(episode)}
              data-picked={named.has(episode) ? 'yes' : 'no'}
              onClick={() => {
                const next = named.has(episode)
                  ? entry.episodes.filter((candidate) => candidate !== episode)
                  : [...entry.episodes, episode];
                setEpisodes(next.join(', '));
              }}
            >
              {episode}
            </button>
          ))}
          {referenceEpisodes.length <= 20 ? null : (
            <span className="expectation-chip-note" data-chip-note>
              {`first 20 of ${referenceEpisodes.length} are offered; any id the set holds is accepted`}
            </span>
          )}
        </div>
      )}

      {answer.refusal === null ? null : (
        <p className="expectation-refusal" role="alert">
          {answer.refusal.sentence}
        </p>
      )}

      {onCheck === undefined ? null : (
        <div className="expectation-check">
          <button
            type="button"
            className="expectation-check-button mono"
            data-expectation-check
            onClick={() => onCheck(entry)}
          >
            Check against dataset
          </button>
          <span className="expectation-check-note">
            {attemptId === ''
              ? 'No run selected'
              : `about attempt ${attemptId}`}
          </span>
        </div>
      )}

      {checkRefusal === null ? null : (
        <p className="expectation-check-refusal mono" data-expectation-check-refusal>
          {checkRefusal}
        </p>
      )}
    </section>
  );
}
