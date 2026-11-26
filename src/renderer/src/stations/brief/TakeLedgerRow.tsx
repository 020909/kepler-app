import { useEffect, useState, type JSX } from 'react';
import type { TakeLedgerView } from '../../../../main/take-ledger/index';
import { cadenceLine } from '../../../../shared/take-ledger';
import { useKeplerStore } from '@renderer/state/store';

/** The dataset the ledger is over, when the store holds one. */
function datasetRoot(): string | null {
  const state = useKeplerStore.getState();
  const dataset = state.dataset;
  return dataset.status === 'ready' ? dataset.index.root : null;
}

/**
 * The TAKES row: what this dataset's takes add up to, and what the refused ones were refused for.
 *
 * A rate with no ledger behind it is a number a person cannot argue with, so the brief carries the
 * count beside it — `50 takes · 41 kept · 9 rejected · 2 stalls` — and the rejection codes under it.
 * Every number comes from the ledger channel, which counts the same rows the take table shows and
 * joins the folder's own judgements, so this row and that table cannot disagree.
 *
 * A dataset nobody has judged says so: the row prints `unjudged` rather than reporting that every
 * take was kept, which would be the same number as a perfect dataset and mean the opposite.
 */
export function TakeLedgerRow(): JSX.Element | null {
  const dataset = useKeplerStore((state) => state.dataset);
  const root = dataset.status === 'ready' ? dataset.index.root : null;
  const [ledger, setLedger] = useState<TakeLedgerView | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  useEffect(() => {
    if (root === null) return undefined;
    const read = window.kepler?.takeLedger;
    if (typeof read !== 'function') {
      setRefusal('this build exposes no ledger channel');
      return undefined;
    }
    let live = true;
    void read(root)
      .then((result) => {
        if (live) {
          setLedger(result);
          setRefusal(null);
        }
      })
      .catch((reason: unknown) => {
        if (live) setRefusal(reason instanceof Error ? reason.message : String(reason));
      });
    return () => {
      live = false;
    };
  }, [root]);

  if (root === null) return null;

  return (
    <section
      className="brief-takes"
      data-take-ledger={ledger === null ? 'reading' : String(ledger.counts.started)}
    >
      <p className="brief-question">What the takes add up to</p>
      {refusal === null ? null : (
        <p className="brief-takes-line mono" data-take-ledger-refusal>
          {refusal}
        </p>
      )}
      {ledger !== null && ledger.absence !== null ? (
        <p className="brief-takes-line mono" data-take-ledger-absence>
          {ledger.absence}
        </p>
      ) : null}
      {ledger === null || ledger.absence !== null ? null : (
        <>
          <p className="brief-takes-line mono" data-take-ledger-line>
            {ledger.line}
          </p>
          <p className="brief-takes-detail mono" data-take-ledger-reasons>
            {ledger.reasonLine}
          </p>
          {ledger.cadence.map((reading) => (
            <p
              key={reading.channel}
              className="brief-takes-detail mono"
              data-take-ledger-channel={reading.channel}
            >
              {cadenceLine(reading)}
            </p>
          ))}
          {ledger.read < ledger.total ? (
            <p className="brief-takes-detail mono" data-take-ledger-partial>
              {`${ledger.read} of ${ledger.total} takes read, so these counts cover those`}
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

export { datasetRoot };
