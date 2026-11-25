import { useMemo, useState, type JSX } from 'react';
import {
  conditionLine,
  conditionSql,
  discriminate,
  numbersLine,
  powerLine,
  unmeasuredLine,
  type Condition,
  type CorpusRow,
} from '../../../../shared/discriminate';

export interface DiscriminateBarProps {
  /** The scored corpus, or null when nothing on this machine has scored an episode. */
  readonly corpus: readonly CorpusRow[] | null;
  readonly condition: Condition;
  readonly targetPoints?: number;
}

/**
 * The discriminating query: state a condition, and see whether the corpus can settle it.
 *
 * One line where the customer states the thing rather than a number, the compiled SQL
 * behind it for anyone who wants to check what was asked, and three numbers: how many
 * satisfy it and failed, how many outside it and failed, and the difference with its
 * interval. A four pixel strip of fifty ticks says what the difference does not — whether
 * the failures are together or scattered, and which episodes nobody measured.
 *
 * The refusal is the point of the surface. When the corpus cannot separate this, the bar
 * prints what it would take, what it has, and how many episodes are unmeasured, in the
 * one colour used for trouble. A wider interval and a shrug is how a twenty episode
 * evaluation becomes a claim, and this bar exists to be the thing that says no.
 */
export function DiscriminateBar({ corpus, condition, targetPoints }: DiscriminateBarProps): JSX.Element {
  const [sqlOpen, setSqlOpen] = useState(false);
  const answer = useMemo(
    () => (corpus === null ? null : discriminate(corpus, condition, targetPoints)),
    [corpus, condition, targetPoints],
  );

  return (
    <section className="discriminate" data-discriminate={answer === null ? 'unscored' : answer.power.canSeparate ? 'enough' : 'refused'} aria-label="Discriminating query">
      <header className="discriminate-head">
        <p className="discriminate-condition mono" data-condition>
          {conditionLine(condition)}
        </p>
        <button
          type="button"
          className="discriminate-sql-toggle mono"
          aria-expanded={sqlOpen}
          onClick={() => setSqlOpen((open) => !open)}
        >
          {sqlOpen ? 'hide sql' : 'sql'}
        </button>
      </header>

      {sqlOpen ? (
        <pre className="discriminate-sql mono" data-sql>
          {conditionSql(condition)}
        </pre>
      ) : null}

      {answer === null ? (
        <>
          <p className="discriminate-absent" data-absent>
            no run sheet is open, so nothing here has been scored against an outcome
          </p>
          <p className="discriminate-absent-note">
            a condition needs two things this build cannot produce yet: a measured variable per episode, and an
            outcome per episode
          </p>
        </>
      ) : (
        <>
          <p className="discriminate-numbers stat" data-numbers>
            {numbersLine(answer)}
          </p>

          <ol className="discriminate-ticks" data-ticks={answer.ticks.length} aria-hidden="true">
            {answer.ticks.map((tick, at) => (
              <li
                className={tick.state === 'fail' ? 'discriminate-tick is-fail' : tick.state === 'pass' ? 'discriminate-tick' : 'discriminate-tick is-unknown'}
                key={at}
              />
            ))}
          </ol>

          <footer className="discriminate-foot">
            <p className={answer.power.canSeparate ? 'discriminate-power' : 'discriminate-power is-short'} data-power={answer.power.canSeparate ? 'enough' : 'short'}>
              {powerLine(answer)}
            </p>
            <p className="discriminate-unmeasured mono" data-unmeasured>
              {unmeasuredLine(answer)}
            </p>
          </footer>
        </>
      )}
    </section>
  );
}
