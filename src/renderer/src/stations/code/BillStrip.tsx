import type { JSX } from 'react';
import type { Bill } from '../../../../shared/bill';

export interface BillStripProps {
  readonly bill: Bill | null;
  /**
   * Opens the cheapest change that makes the question answerable. The amber cell is
   * the one that offers it: a rerecord a vocabulary change forces is the expensive
   * path, and pairing the rollouts is the cheap one.
   */
  readonly onUnblock?: () => void;
}

/**
 * The bill for knowing: what it costs to find out whether a change worked.
 *
 * Five cells, and none of them is a guess. A cell whose inputs the record does not
 * carry prints a sentence instead of a number, and below three finished attempts the
 * whole strip says `not enough history` at full ink rather than in the grey a
 * disabled thing wears: an unpriced decision is information, not an absence, and a
 * person must be able to read it without staring.
 *
 * The amber cell is the one that changes behaviour. A change that alters the
 * dataset's vocabulary forces a rerecord, and the cheapest way to make the question
 * answerable is to pair the rollouts rather than buy two separate sets, so that cell
 * offers the smaller number and the click that takes it.
 *
 * Five cells rather than the four the example strip draws, and the reason is
 * arithmetic: `gpu` is `wall × devices`, so a gpu cell without the wall clock behind it
 * can be misread by exactly the factor that makes it expensive — four GPU hours across
 * eight devices is twenty-five minutes of waiting. The spec asks for GPU hours and wall
 * clock as one item, and showing both is the only way to honour that sentence.
 */
export const BILL_CELLS = [
  { id: 'wall', label: 'the fit', unit: 'wall h' },
  { id: 'gpu', label: 'the compute', unit: 'gpu h' },
  { id: 'robot', label: 'the rig', unit: 'robot h' },
  { id: 'rerecord', label: 'the rerecord', unit: 'episodes' },
  { id: 'referenceSet', label: 'the reference set', unit: 'rollouts' },
] as const;

export function BillStrip({ bill, onUnblock }: BillStripProps): JSX.Element | null {
  if (bill === null) {
    return null;
  }

  /**
   * The reference set is the cell that changes behaviour, so it is emphasised when it
   * is the largest number on the strip, and it is the amber one: the cheapest way to
   * make the question answerable is to pair the rollouts rather than buy two sets.
   */
  const numbers = [bill.wall, bill.gpu, bill.robot, bill.rerecord, bill.referenceSet]
    .map((cell) => cell.value)
    .filter((value): value is number => value !== null);
  const largest = numbers.length === 0 ? null : Math.max(...numbers);
  const emphasised = bill.priced && bill.referenceSet.value !== null && bill.referenceSet.value === largest;
  // The paired alternative is offered only when the arithmetic produced one.
  const amber = emphasised && /paired, not \d+ unpaired/.test(bill.sentence);

  return (
    <section
      className="bill"
      data-bill={bill.priced ? 'priced' : 'unpriced'}
      data-history={bill.history}
      aria-label="The bill for knowing"
    >
      <header className="bill-head">
        <p className="bill-key mono">
          {bill.key.datasetRepo === null ? bill.key.target : `${bill.key.target} on ${bill.key.datasetRepo}`}
        </p>
        <p className="bill-history mono">
          {bill.history === 1 ? '1 finished attempt' : `${bill.history} finished attempts`}
        </p>
      </header>

      <ol className="bill-cells">
        {BILL_CELLS.map((cell) => {
          const entry = bill[cell.id];
          const empty = entry.value === null;
          const isAmber = amber && cell.id === 'referenceSet';
          const isEmphasised = emphasised && cell.id === 'referenceSet';
          return (
            <li
              className={isAmber ? 'bill-cell is-amber' : 'bill-cell'}
              key={cell.id}
              data-cell={cell.id}
              data-empty={empty ? 'yes' : 'no'}
              data-amber={isAmber ? 'yes' : undefined}
              data-emphasis={isEmphasised ? 'largest' : undefined}
            >
              <p className="bill-label mono">{cell.label}</p>
              {isAmber && onUnblock !== undefined ? (
                <button type="button" className="bill-value mono is-action" onClick={onUnblock}>
                  {entry.sentence}
                </button>
              ) : (
                <p className="bill-value mono">{entry.sentence}</p>
              )}
            </li>
          );
        })}
      </ol>

      <p className="bill-sentence">{bill.sentence}</p>
    </section>
  );
}
