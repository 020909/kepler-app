import type { JSX } from 'react';
import type { AcceptGate, ExpectationAnswer, ExpectationComparison, ExpectationRecord } from '../../../../shared/expectation';
import { isConfidentMiss, rowAsk } from './expectation';

export interface ExpectationRowProps {
  /** The comparison the shared arithmetic produced, or null when the entry was refused. */
  readonly answer: ExpectationAnswer | null;
  /** The row on the attempt's record, or null when nobody wrote one. */
  readonly record?: ExpectationRecord | null;
  /**
   * Whether an iteration may be closed, and what it waits for when it may not. It binds to
   * `acceptGate` in the shared contract, so the surface cannot offer an accept the record refuses.
   */
  readonly gate?: AcceptGate | null;
  /** The prose a confident miss requires before it can be accepted. */
  readonly surprise?: string;
  readonly onSurprise?: (text: string) => void;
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
 * It cannot be closed silently, so the box for the one sentence of free prose lives
 * here and the accept stays refused until the sentence exists.
 */
export function ExpectationRow({
  answer,
  record = null,
  gate = null,
  surprise = '',
  onSurprise,
  onAccept,
}: ExpectationRowProps): JSX.Element | null {
  const comparison: ExpectationComparison | null = answer?.comparison ?? null;
  if (comparison === null && record === null) {
    return null;
  }

  const amber = comparison !== null && isConfidentMiss(comparison);
  const ask = comparison === null ? null : rowAsk(comparison);
  const confirmed = record?.confirmedAt !== null && record?.confirmedAt !== undefined;

  return (
    <section
      className="expectation-row"
      data-expectation-verdict={comparison?.kind ?? 'none'}
      data-amber={amber ? 'yes' : undefined}
      data-acceptable={gate?.open === true ? 'yes' : 'no'}
      data-confirmed={confirmed ? 'yes' : 'no'}
      data-expectation-record={record === null ? 'absent' : 'present'}
      aria-label="The expectation against the result"
    >
      {comparison === null ? (
        <p className="expectation-row-sentence mono" data-expectation-absent>
          {`this attempt carries an expectation written at ${record?.writtenAt ?? 'an unrecorded time'} and no number to compare it with yet`}
        </p>
      ) : (
        <p className="expectation-row-sentence mono">{comparison.sentence}</p>
      )}

      {record === null ? null : (
        <p className="expectation-row-record mono" data-expectation-record-line>
          {`${record.change === '' ? 'no change was named' : record.change} \u00b7 ${record.expectedRate}% \u00b1 ${record.tolerancePoints} \u00b7 episodes ${record.episodes.join(', ') || 'none'}`}
        </p>
      )}

      {ask === null ? null : <p className="expectation-row-ask">{ask}</p>}

      {amber && !confirmed ? (
        <label className="expectation-row-surprise" htmlFor="expectation-surprise">
          <span className="expectation-row-surprise-label mono">what surprised you</span>
          <input
            className="expectation-row-surprise-input mono"
            id="expectation-surprise"
            type="text"
            value={surprise}
            data-expectation-surprise
            placeholder="the wrist camera saw the block, the grip closed on air"
            onChange={(event) => onSurprise?.(event.target.value)}
          />
        </label>
      ) : null}

      {record === null ? null : (
        <>
          <button
            type="button"
            className="expectation-row-confirm mono"
            data-expectation-accept
            onClick={() => onAccept?.()}
            disabled={gate === null || !gate.open}
          >
            {confirmed ? 'accepted' : gate?.open === true ? 'accept the iteration' : 'not yet'}
          </button>
          <p className="expectation-row-gate mono" data-expectation-gate={gate?.open === true ? 'open' : 'closed'}>
            {gate?.line ?? 'this row is not bound to the record, so it cannot accept anything'}
          </p>
        </>
      )}
    </section>
  );
}
