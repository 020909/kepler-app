import type { JSX } from 'react';
import { iterationLine, rateLine, shortDate, type Iteration } from '../../../../shared/iteration';

/** How many runs a quiet Home shows before it stops being a strip and becomes a table. */
const LIMIT = 3;

export interface RecentWorkProps {
  /** Newest first, as the record builds them. */
  readonly iterations: readonly Iteration[];
  readonly onOpen: (iteration: Iteration) => void;
}

/**
 * The last few runs, under the composer, when Home has nothing in flight.
 *
 * A person who has run the loop before should not have to open Evaluate to find out what they
 * ran. This is the record's own rows, three of them, in the same words the strip uses: the rate
 * keeps its interval, the rollouts are the denominator, and a take count appears only when the
 * record actually joined one to the run. The full line lives in the row's title, because the
 * strip is a glance rather than a report.
 *
 * It renders nothing when the record holds nothing. An empty recent-work band would be a promise
 * that something is missing, and on a fresh machine nothing is.
 */
export function RecentWork({ iterations, onOpen }: RecentWorkProps): JSX.Element | null {
  const recent = iterations.slice(0, LIMIT);
  if (recent.length === 0) return null;

  return (
    <section className="loop-recent" aria-label="Recent work" data-recent-work={recent.length}>
      <p className="loop-recent-label">Recent</p>
      <ul className="loop-recent-rows">
        {recent.map((iteration) => (
          <li key={iteration.id}>
            <button
              type="button"
              className="loop-recent-row"
              data-recent-iteration={iteration.id}
              title={iterationLine(iteration)}
              onClick={() => onOpen(iteration)}
            >
              <span className="loop-recent-id">{iteration.id}</span>
              <span className="loop-recent-policy">{iteration.policy ?? 'policy unknown'}</span>
              <span className="loop-recent-rate">{rateLine(iteration.rate)}</span>
              <span className="loop-recent-meta">
                {`${new Intl.NumberFormat('en-US').format(iteration.rollouts)} rollouts`}
                {iteration.takes > 0 ? ` · ${iteration.takes} ${iteration.takes === 1 ? 'take' : 'takes'}` : ''}
                {` · ${shortDate(iteration.at)}`}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
