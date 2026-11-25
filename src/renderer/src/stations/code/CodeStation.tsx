import { useCallback, useEffect, useMemo, useState, type JSX } from 'react';
import { stationById } from '@renderer/design/shell';
import { ProposalSlot } from './ProposalSlot';
import { DEMO_DIAGNOSTIC, DEMO_ROUTE, cannedFor } from './canned';
import type { Disposition, RepairOutcome } from './proposal';

const STATION = stationById('code');

function proposalFromHash(hash: string): string | null {
  const name = new URLSearchParams(hash.replace(/^#/, '')).get('proposal');
  return name && name.length > 0 ? name : null;
}

/**
 * The Code station's repair card.
 *
 * A live answer arrives over the bridge once the action exists; until then the
 * demo's beat renders a recorded answer through exactly the same component, so
 * the surface being shown is the surface being tested. The diagnostic stays on
 * screen above the slot, because a card that outlives its diagnostic is how a
 * product convinces someone a change worked.
 */
export function CodeStation(): JSX.Element {
  const [name, setName] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<RepairOutcome | null>(null);
  const [disposition, setDisposition] = useState<Disposition | null>(null);
  const [anchored, setAnchored] = useState(false);

  useEffect(() => {
    const requested = proposalFromHash(typeof window === 'undefined' ? '' : window.location.hash);
    setName(requested);
    setOutcome(requested === null ? null : cannedFor(requested));
    setDisposition(requested === 'accepted' ? 'accepted' : null);
  }, []);

  const onAnchor = useCallback(() => {
    const retargeted = cannedFor('retargeted');
    if (retargeted !== null) {
      setOutcome(retargeted);
      setAnchored(true);
      setDisposition(null);
    }
  }, []);

  const onAccept = useCallback(() => {
    setDisposition('accepted');
  }, []);

  const onReject = useCallback(() => {
    setDisposition('rejected');
  }, []);

  const citedBy = useMemo(
    () => (disposition === 'accepted' ? { changes: 1, at: new Date() } : null),
    [disposition],
  );

  return (
    <section className="station code" aria-labelledby="station-title" data-station-body="code">
      <div className="station-head">
        <h1 className="station-title" id="station-title">
          {STATION.title}
        </h1>
        <p className="station-statement">{STATION.statement}</p>
      </div>

      {outcome === null ? (
        <div className="standing">
          <p className="standing-label">Nothing here yet</p>
          <p className="standing-reason">
            A repair card appears where a diagnostic has a value to change. Nothing has been opened,
            so nothing has been proposed.
          </p>
        </div>
      ) : (
        <>
          <p className="code-diagnostic mono">
            {anchored ? 'training.device: cuda:0 \u00b7 no CUDA device on this machine' : DEMO_DIAGNOSTIC}
          </p>
          <ProposalSlot
            outcome={outcome}
            route={DEMO_ROUTE}
            disposition={disposition}
            onAccept={onAccept}
            onReject={onReject}
            onAnchor={onAnchor}
            citedBy={citedBy}
          />
          {name === null ? null : <span className="code-source" data-canned={name} hidden />}
        </>
      )}
    </section>
  );
}
