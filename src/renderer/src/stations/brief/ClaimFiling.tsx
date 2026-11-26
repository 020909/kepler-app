import { useEffect, useState, type JSX } from 'react';
import { useKeplerStore } from '@renderer/state/store';
import { useReports } from '@renderer/state/reports';
import { refusalSentence } from '../../../../shared/refusal';
import { claimFilingSentence, type ClaimWrite } from '../../../../shared/claim';

/**
 * Filing the claim, from the folder the number came from.
 *
 * The writer is strict on purpose — seven pins or no document — and until now nothing in the
 * window called it, so the last step of the product's own argument was a script. This is the way
 * in: a person presses one button about the open folder and reads what the ledger recorded.
 *
 * The pins are not asked for here. Every one of them is a fact about the folder (the config the
 * attempt ran, the evaluation file the number was read from, the newest pinned reference set, the
 * rig when this build wrote one), so a field that asked a person to type a hash would be a field
 * that let them type the wrong one. When the folder cannot prove a pin, the ledger records an
 * incomplete claim and the sentence names the pins by name — which is the claim being honest rather
 * than the surface hiding it.
 */
export function ClaimFiling(): JSX.Element | null {
  const root = useKeplerStore((state) => (state.fossils.status === 'ready' ? state.fossils.root : null));
  const [written, setWritten] = useState<ClaimWrite | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [filing, setFiling] = useState(false);
  /** The folder the last answer was about, so a sentence cannot appear under another folder. */
  const [askedAbout, setAskedAbout] = useState<string | null>(null);

  useEffect(() => {
    setWritten(null);
    setRefusal(null);
    setAskedAbout(null);
  }, [root]);

  const file = (): void => {
    if (root === null) return;
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.fileClaim !== 'function') {
      setRefusal('this build exposes no channel to file a claim');
      return;
    }
    setFiling(true);
    setRefusal(null);
    void bridge
      .fileClaim({ root })
      .then((answer) => {
        setFiling(false);
        setWritten(answer);
        setAskedAbout(root);
      })
      .catch((error: unknown) => {
        setFiling(false);
        setWritten(null);
        setRefusal(refusalSentence(error));
      });
  };

  if (root === null) {
    return (
      <section className="claim-filing" data-claim-filing="no-folder" aria-label="File the claim">
        <p className="claim-filing-title mono">Filing the claim</p>
        <p className="claim-filing-sentence" data-claim-absence>
          no folder is open, so there is no number to claim: a claim is about a measurement somebody
          else can go and look at
        </p>
      </section>
    );
  }

  const missing = written?.claim.missing ?? [];

  // An incomplete claim is the rail's "claim unsigned": the record holds the row and the document
  // was not written, so there is something here a person has to finish. Reported from the surface
  // that knows, and cleared when the claim is either written or the folder changes under it.
  const report = useReports((state) => state.report);
  useEffect(() => {
    report('evaluate', missing.length > 0 ? 'claim' : null);
    return () => report('evaluate', null);
  }, [report, missing.length]);

  return (
    <section
      className="claim-filing"
      data-claim-filing={written === null ? 'unfiled' : written.refused ? 'incomplete' : 'written'}
      aria-label="File the claim"
    >
      <p className="claim-filing-title mono">Filing the claim</p>
      <p className="claim-filing-sentence">
        every pin is a fact about this folder — the config the attempt ran, the evaluation the number
        was read from, the newest pinned reference set — so nothing here asks you to type a hash
      </p>
      <div className="claim-filing-acts">
        <button
          type="button"
          className="claim-filing-button"
          data-claim-file
          onClick={file}
          data-filing={filing ? 'yes' : 'no'}
        >
          {filing ? 'filing…' : 'file the claim about this folder'}
        </button>
        {written === null ? null : (
          <span className="claim-filing-where mono" data-claim-into>
            {written.ledger}
          </span>
        )}
      </div>

      {refusal === null ? null : (
        <p className="claim-filing-refusal mono" data-claim-refusal>
          {refusal}
        </p>
      )}

      {written === null ? null : (
        <p
          className="claim-filing-sentence mono"
          data-claim-result={written.refused ? 'incomplete' : 'written'}
          data-claim-folder={askedAbout ?? ''}
        >
          {claimFilingSentence(written)}
        </p>
      )}

      {missing.length === 0 ? null : (
        <p className="claim-filing-missing mono" data-claim-missing>
          missing: {missing.join(', ')}
        </p>
      )}
    </section>
  );
}
