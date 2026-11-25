import type { JSX } from 'react';
import type { ExpectationAnswer } from '../../../../shared/expectation';
import { isConfidentMiss, rowAsk } from './expectation';

export interface ExpectationRowProps {
  readonly answer: ExpectationAnswer | null;
  /**
   * Whether a person may close the iteration. It binds to the resolver's own
   * `acceptable`, so the surface cannot offer an accept the arithmetic refuses.
   */
  readonly onAccept?: () => void;
}

/**
 * One row at the top of the brief: the expectation beside the number that answered it.
 *
 * The sentence is the resolver's, printed verbatim, because it is already the row: the
 * expected band, the measured interval, the episodes and the verdict in one line.
 * Nothing here computes a winner from a delta — overlap reads `consistent, no action`,
 * and the product has to be willing to say that nothing happened.
 *
 * A confident miss is amber and is the most valuable row on the screen: it is the one
 * place where a person's own prediction is visibly on the record, wrong, and waiting.
 */
export function ExpectationRow({ answer, onAccept }: ExpectationRowProps): JSX.Element | null {
  const comparison = answer?.comparison ?? null;
  if (comparison === null) {
    return null;
  }

  const amber = isConfidentMiss(comparison);
  const ask = rowAsk(comparison);

  return (
    <section
      className="expectation-row"
      data-expectation-verdict={comparison.kind}
      data-amber={amber ? 'yes' : undefined}
      data-acceptable={comparison.acceptable ? 'yes' : 'no'}
      aria-label="The expectation against the result"
    >
      <p className="expectation-row-sentence mono">{comparison.sentence}</p>

      {ask === null ? null : <p className="expectation-row-ask">{ask}</p>}

      <button
        type="button"
        className="expectation-row-confirm mono"
        onClick={() => onAccept?.()}
        disabled={!comparison.acceptable}
      >
        {comparison.acceptable ? 'accept the iteration' : 'not yet'}
      </button>
    </section>
  );
}
