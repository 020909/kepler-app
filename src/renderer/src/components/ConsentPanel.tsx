import { useCallback, useEffect, useState, type JSX } from 'react';
import type { PayloadClass } from '../../../shared/ai';
import type { ConsentPreview, ConsentStateView } from '../../../shared/consent';
import { coversSentence } from '../../../shared/consent';
import { refusalSentence } from '../../../shared/refusal';
import { useKeplerStore } from '@renderer/state/store';
import './consent.css';

/**
 * The consent surface: the bytes, and the one decision about them.
 *
 * It is deliberately not a settings toggle. A person is shown the body that would be posted — built by
 * the same wire builder the gateway uses, so it is the request and not a description of it — told what
 * in it is theirs, told where it would go, and asked once. Granting raises the ceiling for that class
 * and is written into the record with its time; withdrawing puts the ceiling back and writes that too.
 *
 * The class a grant can name is capped at `raw` on purpose: a credential found in the bytes is `secret`,
 * and no button here can cover it.
 */
type ConsentBridge =
  | {
      readonly consentState?: () => Promise<ConsentStateView>;
      readonly consentPreview?: () => Promise<ConsentPreview>;
      readonly consentGrant?: (request: { readonly class: PayloadClass }) => Promise<ConsentStateView>;
      readonly consentWithdraw?: () => Promise<ConsentStateView>;
    }
  | undefined;

function bridge(): ConsentBridge {
  return (typeof window === 'undefined' ? undefined : window.kepler) as ConsentBridge;
}

/** The classes a person can grant, in the order this surface offers them. There is no third button. */
const GRANT_STEPS: readonly PayloadClass[] = ['redacted', 'raw'];

export function ConsentPanel(): JSX.Element | null {
  const open = useKeplerStore((state) => state.consentOpen);
  const setOpen = useKeplerStore((state) => state.setConsentOpen);

  const [state, setState] = useState<ConsentStateView | null>(null);
  const [preview, setPreview] = useState<ConsentPreview | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const channel = bridge();
    if (channel === undefined) {
      setNote('this build exposes no consent surface, so nothing can be granted');
      return undefined;
    }
    let live = true;
    void Promise.all([channel.consentState?.(), channel.consentPreview?.()]).then(([read, peek]) => {
      if (!live) return;
      if (read !== undefined) setState(read);
      if (peek !== undefined) setPreview(peek);
    });
    return () => {
      live = false;
    };
  }, [open]);

  const grant = useCallback((klass: PayloadClass): void => {
    const channel = bridge();
    if (channel?.consentGrant === undefined) return;
    void channel
      .consentGrant({ class: klass })
      .then((next) => {
        setState(next);
        setNote(`granted for ${klass} payloads: the ceiling is now ${next.ceiling}`);
      })
      .catch((error: unknown) => setNote(refusalSentence(error)));
  }, []);

  const withdraw = useCallback((): void => {
    const channel = bridge();
    if (channel?.consentWithdraw === undefined) return;
    void channel
      .consentWithdraw()
      .then((next) => {
        setState(next);
        setNote(`withdrawn: the ceiling is back to ${next.ceiling}, and the next prose turn will be refused`);
      })
      .catch((error: unknown) => setNote(refusalSentence(error)));
  }, []);

  if (!open) return null;

  const granted = state?.granted ?? null;
  const ceiling = state?.ceiling ?? null;
  const isSecret = preview?.classification === 'secret';

  return (
    <div className="consent-scrim">
      <section
        className="consent"
        aria-label="Consent"
        data-consent="panel"
        data-consent-granted={granted ?? 'none'}
        data-consent-ceiling={ceiling ?? 'unknown'}
        data-consent-class={preview?.classification ?? 'unknown'}
      >
        <header className="consent-head">
          <h2 className="consent-title">What would leave this machine</h2>
          <span className="consent-fact" data-consent-destination={preview?.destination ?? 'none'}>
            {preview === null ? 'reading' : `to ${preview.destination} · classified ${preview.classification}`}
          </span>
          <button type="button" className="consent-secondary" onClick={() => setOpen(false)}>
            Close
          </button>
        </header>

        <p className="consent-lead" data-consent-sentence={preview?.sentence ?? ''}>
          {preview?.sentence ?? 'nothing has been read yet'}
        </p>

        {preview !== null && preview.found.length > 0 ? (
          <p className="consent-found" data-consent-found={preview.found.join(', ')}>
            {`Yours, and named: ${preview.found.join(', ')}.`}
          </p>
        ) : null}

        <pre className="consent-body" data-consent-bytes={preview?.body.length ?? 0}>
          {preview?.body ?? ''}
        </pre>

        <div className="consent-actions">
          {granted === null ? (
            GRANT_STEPS.map((klass) => (
              <button
                key={klass}
                type="button"
                className="consent-grant"
                onClick={() => grant(klass)}
                data-consent-grant={klass}
              >
                {klass === 'raw' ? 'Send prose from this machine' : 'Send paths and machine names'}
              </button>
            ))
          ) : (
            <button type="button" className="consent-withdraw" onClick={withdraw} data-consent-withdraw="true">
              {`Withdraw — permits ${granted} right now`}
            </button>
          )}
        </div>

        {isSecret ? (
          <p className="consent-secret" role="alert" data-consent-secret="true">
            The request carries a credential, and no consent covers a secret. Move it out of the folder rather than sending
            it: there is no button here that would make this turn leave.
          </p>
        ) : null}

        {note === null ? null : (
          <p className="consent-note" role="status" data-consent-note="true">
            {note}
          </p>
        )}

        <ol className="consent-history" data-consent-events={state?.events.length ?? 0}>
          {(state?.events ?? []).map((event) => (
            <li
              key={`${event.at}-${event.granted ? 'grant' : 'withdraw'}`}
              className="consent-event"
              data-consent-event={event.granted ? 'granted' : 'withdrawn'}
            >
              {`${event.at} · ${event.granted ? 'granted' : 'withdrawn'} ${event.class} · ${coversSentence(event.class)}`}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
