import { useState, type JSX } from 'react';
import { KeplerMark } from './KeplerMark';
import { Button } from './ui/button';
import { PRIVACY_URL, TERMS_URL, TERMS_VERSION, acceptTerms, termsAccepted } from '../../../shared/terms';

/** True once this Mac has accepted the current Terms version. A capture that names its frame skips the gate. */
export function useTermsAccepted(): [boolean, () => void] {
  const [accepted, setAccepted] = useState(() => {
    if (typeof window === 'undefined') return true;
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (params.get('terms') === 'none') return true;
    return termsAccepted(globalThis.localStorage);
  });
  const accept = (): void => {
    acceptTerms(globalThis.localStorage);
    setAccepted(true);
  };
  return [accepted, accept];
}

/**
 * The first screen of a new install, and of any install after the Terms change: the two documents,
 * one unticked box, and Continue. Nothing behind it can be reached until the box is ticked.
 */
export function TermsGate({ onAccept }: { readonly onAccept: () => void }): JSX.Element {
  const [agreed, setAgreed] = useState(false);
  return (
    <div className="shell-adopt terms-gate" data-terms-gate={TERMS_VERSION}>
      <section className="adopt-welcome" aria-labelledby="terms-title">
        <div className="adopt-welcome-card">
          <KeplerMark size={40} title="" className="adopt-welcome-mark" />
          <h1 className="adopt-welcome-title" id="terms-title">Before you start</h1>
          <p className="adopt-welcome-sub">
            Kepler is a free beta from Kyros Labs. Please read the{' '}
            <a href={TERMS_URL} target="_blank" rel="noreferrer">Terms</a> and the{' '}
            <a href={PRIVACY_URL} target="_blank" rel="noreferrer">Privacy Policy</a>.
          </p>
          <label className="terms-check">
            <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.currentTarget.checked)} data-terms-agree />
            <span>I agree to the Terms and the Privacy Policy.</span>
          </label>
          <Button type="button" className="terms-continue" disabled={!agreed} onClick={onAccept} data-terms-continue>
            Continue
          </Button>
        </div>
      </section>
    </div>
  );
}
