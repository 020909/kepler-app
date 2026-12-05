import { useEffect, useState, type JSX } from 'react';
import type { SyncContract } from '../../../../shared/sync';
import { refusalSentence } from '../../../../shared/refusal';

/**
 * The simultaneity badge: what the playhead over this dataset actually has behind it.
 *
 * The contract is read from the dataset's own columns, and the weakest stream decides what the badge
 * may say — a picture that cannot be stamped makes the whole playhead *assumed* even when the
 * telemetry beside it is measured to the millisecond. `assumed` is amber and carries no number,
 * because a reassuring `0 ms` on a stream nobody measured is the failure this row exists to prevent;
 * `unknown` is muted, and only a measured contract prints a number.
 */
export function SyncBadge({ root }: { readonly root: string }): JSX.Element | null {
  const [contract, setContract] = useState<SyncContract | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  useEffect(() => {
    setContract(null);
    setRefusal(null);
    const read = window.kepler?.syncContract;
    if (read === undefined) return;
    let cancelled = false;
    void read(root)
      .then((answer) => {
        if (!cancelled) setContract(answer);
      })
      .catch((error: unknown) => {
        if (!cancelled) setRefusal(refusalSentence(error));
      });
    return () => {
      cancelled = true;
    };
  }, [root]);

  if (refusal !== null) {
    return (
      <p className="episode-sync" data-sync-basis="unread" data-sync-refusal>
        {refusal}
      </p>
    );
  }
  if (contract === null) return null;
  /** Beta: a shared frame index is the normal LeRobot case, not news; the line is kept for measured and unknown. */
  if (contract.basis === 'assumed') return null;

  /** The stream that decided the badge: the weakest basis, named when it is not the whole set. */
  const deciding = contract.basis === 'measured' ? null : contract.streams.find((stream) => stream.basis === contract.basis) ?? null;

  return (
    <p
      className="episode-sync"
      data-sync-basis={contract.basis}
      data-sync-badge={contract.badge}
      title={contract.sentence}
    >
      <span className="episode-sync-badge">{contract.badge}</span>
      {deciding === null ? null : (
        <span className="episode-sync-stream" data-sync-deciding-stream>
          {` ${deciding.stream} decided it`}
        </span>
      )}
    </p>
  );
}
