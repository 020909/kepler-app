import { useMemo, type JSX } from 'react';
import type { RigRecord } from '../../../../shared/rig';
import { driftSentence, rigEquivalence } from '../../../../shared/rig-drift';

/**
 * Two rigs, one protocol: the same record's fields in two columns, with what differs marked.
 *
 * The pair this draws is whatever two records the panel holds. When both records are the same
 * machine seen twice it says so rather than pretending to compare two rigs, because a comparison of
 * a rig with itself would be a green verdict that means nothing — and a green verdict that means
 * nothing is worse than no verdict in the one surface a lab uses to decide whether to spend a week
 * on a cross-rig evaluation.
 */
export function RigEquivalence({
  left,
  right,
  now,
}: {
  readonly left: RigRecord;
  readonly right: RigRecord;
  /** Epoch milliseconds, named by the caller so the drift line's age is a fact and not a re-render. */
  readonly now: number;
}): JSX.Element {
  const comparison = useMemo(() => rigEquivalence(left, right), [left, right]);
  const sameRig = left.rigId === right.rigId;
  const divergent = comparison.rows.filter((row) => row.verdict === 'differs');

  return (
    <div className="rig-equivalence" data-rig-equivalence={sameRig ? 'one-rig' : comparison.verdict}>
      <div className="equivalence-head">
        <p className="equivalence-title mono">
          {sameRig ? `one rig, seen twice: ${left.rigId}` : `${left.rigId} against ${right.rigId}`}
        </p>
        <p className="equivalence-verdict" data-equivalence-verdict>
          {sameRig
            ? 'two records of the same rig cannot answer whether two machines are comparable; this is what changed between two moments on one'
            : comparison.sentence}
        </p>
      </div>

      <div className="equivalence-columns" data-equivalence-columns>
        <span className="equivalence-column mono">{left.rigId}</span>
        <span className="equivalence-column mono">{right.rigId}</span>
      </div>

      <ol className="equivalence-rows">
        {comparison.rows.map((row) => (
          <li
            key={row.key}
            className="equivalence-row"
            data-equivalence-row={row.key}
            data-equivalence-verdict={row.verdict}
            data-equivalence-matters={row.matters ? 'yes' : 'no'}
          >
            <span className="equivalence-label">{row.label}</span>
            <span className="equivalence-value mono" data-equivalence-left>
              {row.left ?? 'unknown'}
            </span>
            <span className="equivalence-value mono" data-equivalence-right>
              {row.right ?? 'unknown'}
            </span>
          </li>
        ))}
      </ol>

      <p className="equivalence-drift mono" data-equivalence-drift>
        {driftSentence(comparison, now)}
      </p>
      <p className="equivalence-count mono" data-equivalence-count>
        {comparison.same} of {comparison.rows.length} fields the same · {divergent.length} differ
        {comparison.divergent === divergent.length ? '' : ` · ${comparison.divergent} of them change what a score means`}
      </p>
    </div>
  );
}
