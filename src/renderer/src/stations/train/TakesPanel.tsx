import type { JSX } from 'react';
import { rollUp, rollupLine, takeLine, type Take, type TakeRefusal } from '../../../../shared/take';

export interface TakesPanelProps {
  readonly takes: readonly Take[];
  /** Lines that could not become takes, kept so the refusal is visible rather than swallowed. */
  readonly refusals?: readonly TakeRefusal[];
  /** Opens the episode a take is about. */
  readonly onOpenEpisode?: (episode: number) => void;
}

/**
 * What one attempt produced, at a glance.
 *
 * The line carries the four things a person needs before reading any row: how many takes,
 * how many of the measured ones succeeded, the rate with its interval, and which take took
 * longest. Under it, one row per take with its episode, its outcome, its reward and its
 * duration.
 *
 * `success not recorded` is a row of its own kind, in the ink used for what is unknown
 * rather than the ink used for trouble. A take nobody measured has not failed: folding it
 * into the failures publishes a worse rate than the run earned, which is the same class of
 * lie as a stale number shown as current.
 */
export function TakesPanel({ takes, refusals = [], onOpenEpisode }: TakesPanelProps): JSX.Element {
  const rollup = rollUp(takes);

  return (
    <section className="takes" aria-label="Takes" data-takes={takes.length === 0 ? 'empty' : 'found'}>
      <header className="takes-head">
        <p className="takes-line mono" data-rollup>
          {takes.length === 0 ? 'no takes yet: this attempt has finished no episode' : rollupLine(rollup)}
        </p>
        {rollup.attemptId === '' ? null : <p className="takes-attempt mono">{rollup.attemptId}</p>}
      </header>

      {takes.length === 0 ? null : (
        <ol className="takes-rows">
          {takes.map((take) => (
            <li
              className={take.success === null ? 'takes-row is-unrecorded' : 'takes-row'}
              key={take.id}
              data-outcome={take.success === null ? 'unrecorded' : take.success ? 'success' : 'failure'}
            >
              <span className="takes-row-line mono">{takeLine(take)}</span>
              <span className="takes-row-config mono">{`${take.policy ?? 'policy unknown'} \u00b7 ${take.config ?? 'config unknown'}`}</span>
              <button
                type="button"
                className="takes-open mono"
                disabled={onOpenEpisode === undefined}
                onClick={() => onOpenEpisode?.(take.episode)}
              >
                {onOpenEpisode === undefined ? 'no episode to open' : 'open episode'}
              </button>
            </li>
          ))}
        </ol>
      )}

      {refusals.length === 0 ? null : (
        <ul className="takes-refusals" data-refusals={refusals.length}>
          {refusals.map((refusal) => (
            <li className="takes-refusal" key={refusal.sentence} data-refusal={refusal.code}>
              {refusal.sentence}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
