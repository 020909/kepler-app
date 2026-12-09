import { useEffect, useRef, useState, type JSX } from 'react';
import { ArrowLeft, Mail, X } from 'lucide-react';
import { ACCOUNT_HOST, isEmail, type AccountMethods } from '../../../shared/account';
import { useAccount } from '@renderer/state/account';
import { Avatar } from './AccountChip';
import { BrandIcon } from './BrandIcon';
import { KeplerMark } from './KeplerMark';
import { Button } from './ui/button';

import { SettingsRow, SettingsSection } from './ui/settings-layout';
import { ACCOUNT_DELETION_URL } from '../../../shared/feedback-links';

const RESEND_AFTER_MS = 60_000;

type Step =
  | { readonly kind: 'choose' }
  | { readonly kind: 'code'; readonly email: string }
  | { readonly kind: 'browser'; readonly provider: 'github' | 'google' | 'site' };

/**
 * Signing in to Kepler with a Kyros Labs account. The default is the browser, as Cursor and Linear
 * do it: kyroslabs.tech/signin signs the person in and hands the session back. Email, GitHub and
 * Google inside the app stay as the fallback. Used by first launch and by the sheet the sidebar opens.
 */
export function SignInPanel({ onDone, compact = false }: { readonly onDone?: () => void; readonly compact?: boolean }): JSX.Element {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const account = useAccount((state) => state.account);
  const setAccount = useAccount((state) => state.setAccount);
  const [methods, setMethods] = useState<AccountMethods | null>(null);
  const [step, setStep] = useState<Step>({ kind: 'choose' });
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [line, setLine] = useState<{ readonly ok: boolean; readonly text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [inApp, setInApp] = useState(false);
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const codeRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof bridge?.accountMethods !== 'function') {
      setMethods({ email: false, github: false, google: false, reachable: false });
      return;
    }
    let live = true;
    void bridge.accountMethods().then((next) => {
      if (live) setMethods(next);
    });
    return () => {
      live = false;
    };
  }, [bridge]);

  /** A link opened in the browser, or a provider, signs in through main; the change event lands here. */
  useEffect(() => {
    if (account?.state === 'signed-in' && step.kind !== 'choose') onDone?.();
  }, [account, step.kind, onDone]);

  useEffect(() => {
    if (step.kind === 'code') codeRef.current?.focus();
  }, [step.kind]);

  /** A new code may be asked for once a minute, the server's own limit per address. */
  const resendIn = Math.max(0, Math.ceil((sentAt + RESEND_AFTER_MS - now) / 1000));
  useEffect(() => {
    if (step.kind !== 'code' || resendIn === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [step.kind, resendIn]);

  const send = (): void => {
    if (typeof bridge?.accountEmail !== 'function') return;
    setBusy(true);
    setLine(null);
    void bridge
      .accountEmail({ email })
      .then((answer) => {
        setLine({ ok: answer.ok, text: answer.line });
        if (answer.ok) {
          setStep({ kind: 'code', email: email.trim() });
          setCode('');
          setSentAt(Date.now());
          setNow(Date.now());
        }
      })
      .finally(() => setBusy(false));
  };

  const verify = (): void => {
    if (step.kind !== 'code' || typeof bridge?.accountVerify !== 'function') return;
    setBusy(true);
    setLine(null);
    void bridge
      .accountVerify({ email: step.email, code })
      .then((answer) => {
        setLine({ ok: answer.ok, text: answer.line });
        if (answer.ok && answer.account !== undefined) {
          setAccount(answer.account);
          onDone?.();
        }
      })
      .finally(() => setBusy(false));
  };

  const oauth = (provider: 'github' | 'google'): void => {
    if (typeof bridge?.accountOAuth !== 'function') return;
    setBusy(true);
    setLine(null);
    void bridge
      .accountOAuth(provider)
      .then((answer) => {
        setLine({ ok: answer.ok, text: answer.line });
        if (answer.ok) setStep({ kind: 'browser', provider });
      })
      .finally(() => setBusy(false));
  };

  const viaBrowser = (): void => {
    if (typeof bridge?.accountBrowser !== 'function') return;
    setBusy(true);
    setLine(null);
    void bridge
      .accountBrowser()
      .then((answer) => {
        setLine({ ok: answer.ok, text: answer.line });
        if (answer.ok) setStep({ kind: 'browser', provider: 'site' });
      })
      .finally(() => setBusy(false));
  };

  const local = (): void => {
    void bridge?.accountLocal?.().then((next) => setAccount(next));
    onDone?.();
  };

  const offline = methods !== null && !methods.reachable;

  return (
    <div className="signin" data-signin-step={step.kind} data-signin-compact={compact ? 'yes' : 'no'}>
      {step.kind === 'choose' && !inApp ? (
        <>
          <Button type="button" className="signin-browser" disabled={busy || offline} onClick={viaBrowser} data-signin-browser>
            {busy ? 'Opening your browser…' : 'Sign in with your browser'}
          </Button>
          {offline ? (
            <p className="signin-line">You are offline, so only local use is open right now.</p>
          ) : (
            <button type="button" className="signin-resend-button signin-alt" onClick={() => setInApp(true)} data-signin-in-app>
              Use an email code here instead
            </button>
          )}
        </>
      ) : step.kind === 'choose' ? (
        <>
          <button type="button" className="signin-back" onClick={() => { setInApp(false); setLine(null); }}>
            <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
            Back
          </button>
          <div className="signin-providers">
            {methods?.github === true ? (
              <button type="button" className="signin-provider" data-signin-provider="github" disabled={busy} onClick={() => oauth('github')}>
                <BrandIcon brand="github" size={16} />
                Continue with GitHub
              </button>
            ) : null}
            {methods?.google === true ? (
              <button type="button" className="signin-provider" data-signin-provider="google" disabled={busy} onClick={() => oauth('google')}>
                <BrandIcon brand="google" size={16} />
                Continue with Google
              </button>
            ) : null}
          </div>
          {methods?.email !== false ? (
            <form
              className="signin-email"
              onSubmit={(event) => {
                event.preventDefault();
                send();
              }}
            >
              <label className="signin-field">
                <Mail size={15} strokeWidth={1.6} aria-hidden="true" />
                <input
                  type="email"
                  aria-label="Email"
                  placeholder="you@lab.org"
                  value={email}
                  autoComplete="email"
                  spellCheck={false}
                  onChange={(event) => setEmail(event.target.value)}
                  disabled={busy || offline}
                />
              </label>
              <Button type="submit" size="sm" disabled={busy || offline || !isEmail(email)} data-signin-email>
                {busy ? 'Sending…' : 'Email me a link'}
              </Button>
            </form>
          ) : null}
          {offline ? <p className="signin-line">You are offline, so only local use is open right now.</p> : null}
        </>
      ) : step.kind === 'code' ? (
        <form
          className="signin-code"
          onSubmit={(event) => {
            event.preventDefault();
            verify();
          }}
        >
          <button type="button" className="signin-back" onClick={() => { setStep({ kind: 'choose' }); setLine(null); setCode(''); }}>
            <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
            {step.email}
          </button>
          <p className="signin-line">Type the 6-digit code from the email, or open its link on this Mac.</p>
          <div className="signin-code-row">
            <input
              ref={codeRef}
              className="signin-code-input"
              inputMode="numeric"
              aria-label="Code from the email"
              placeholder="123456"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/[^\d]/g, ''))}
            />
            <Button type="submit" size="sm" disabled={busy || code.length !== 6} data-signin-verify>
              {busy ? 'Checking…' : 'Sign in'}
            </Button>
          </div>
          <p className="signin-resend">
            {resendIn > 0 ? (
              <span>Send a new code in {resendIn}s</span>
            ) : (
              <button type="button" className="signin-resend-button" disabled={busy} onClick={send} data-signin-resend>
                Send a new code
              </button>
            )}
          </p>
        </form>
      ) : (
        <div className="signin-code">
          <button type="button" className="signin-back" onClick={() => { setStep({ kind: 'choose' }); setLine(null); }}>
            <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
            Back
          </button>
          <p className="signin-line">
            <span className="signin-wait" aria-hidden="true" />
            {step.provider === 'site' ? 'Finish signing in in your browser…' : `Waiting for ${step.provider === 'github' ? 'GitHub' : 'Google'} in your browser…`}
          </p>
          {step.provider === 'site' ? (
            <button type="button" className="signin-resend-button signin-alt" disabled={busy} onClick={viaBrowser} data-signin-reopen>
              Open the browser again
            </button>
          ) : null}
        </div>
      )}
      {line === null || step.kind === 'browser' ? null : (
        <p className="signin-line" data-signin-ok={line.ok ? 'yes' : 'no'} role="status">
          {line.text}
        </p>
      )}
      <div className="signin-foot">
        <button type="button" className="signin-local" data-signin-local onClick={local}>
          Continue locally, no account
        </button>
        <span className="signin-host" title={`Signing in talks to ${ACCOUNT_HOST}. Your data, runs and keys stay on this Mac.`}>
          Your work stays on this Mac
        </span>
      </div>
    </div>
  );
}

/** The sign-in sheet the sidebar opens. */
export function AccountSheet(): JSX.Element | null {
  const open = useAccount((state) => state.sheetOpen);
  const close = useAccount((state) => state.closeSheet);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);
  if (!open) return null;
  return (
    <div className="account-scrim" onClick={close} data-account-sheet>
      <div className="account-dialog" role="dialog" aria-modal="true" aria-labelledby="account-title" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="account-x" aria-label="Close" onClick={close}>
          <X size={14} strokeWidth={1.75} />
        </button>
        <KeplerMark size={28} title="" className="account-mark" />
        <h2 className="account-title" id="account-title">
          Sign in to Kepler
        </h2>
        <p className="account-sub">A Kyros Labs account. Optional; everything works without one.</p>
        <SignInPanel onDone={close} />
      </div>
    </div>
  );
}

/** Settings › Profile: who is signed in, and the way out. */
export function AccountSection(): JSX.Element {
  const account = useAccount((state) => state.account);
  const refresh = useAccount((state) => state.refresh);
  const setAccount = useAccount((state) => state.setAccount);
  const openSheet = useAccount((state) => state.openSheet);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const signOut = (): void => {
    const bridge = window.kepler;
    if (typeof bridge?.accountSignOut !== 'function') return;
    setBusy(true);
    void bridge
      .accountSignOut()
      .then((next) => setAccount(next))
      .finally(() => setBusy(false));
  };
  const [deletion, setDeletion] = useState<string | null>(null);
  /**
   * Removes the account from this Mac (the keychain item and the cached name), then opens the
   * Privacy contact form: deleting the account on the server is a request Kyros Labs answers within
   * 30 days, as the Privacy Policy says, not something the app can do by itself.
   */
  const deleteAccountData = (): void => {
    const bridge = window.kepler;
    setBusy(true);
    const local = typeof bridge?.accountSignOut === 'function' ? bridge.accountSignOut().then((next) => setAccount(next)) : Promise.resolve();
    void local
      .then(() => setDeletion('Removed from this Mac. Finish the request in your browser; Kyros Labs answers within 30 days.'))
      .catch(() => setDeletion('Could not remove the account from this Mac; try again, or ask in your browser.'))
      .finally(() => {
        setBusy(false);
        window.open(ACCOUNT_DELETION_URL, '_blank', 'noreferrer');
      });
  };
  return (
    <SettingsSection id="settings-account" title="Kyros Labs account">
      {account?.state === 'signed-in' ? (
        <SettingsRow
          data-account-row="signed-in"
          leading={<Avatar name={account.user.name} email={account.user.email} avatar={account.user.avatar} size={36} />}
          title={
            <span className="flex items-center gap-2">
              {account.user.name ?? account.user.email ?? 'Signed in'}
              <span className="account-beta">Beta</span>
            </span>
          }
          description={account.offline ? `${account.user.email ?? ''} · offline` : (account.user.email ?? undefined)}
          control={
            <Button variant="outline" size="sm" type="button" disabled={busy} onClick={signOut} data-account-sign-out>
              Sign out
            </Button>
          }
        />
      ) : (
        <SettingsRow
          data-account-row={account?.state ?? 'reading'}
          title={account?.state === 'local' ? 'Using Kepler locally' : 'Not signed in'}
          description="Optional. Sign in to keep your name and early access across Macs."
          control={
            <Button size="sm" type="button" onClick={openSheet} data-account-sign-in>
              Sign in
            </Button>
          }
        />
      )}
      <SettingsRow
        data-account-row="delete"
        title="Delete local data / Request account deletion"
        description={deletion ?? 'Signs out and removes your sign-in and cached name from this Mac, then opens a Privacy request to delete your account on our servers. We answer within 30 days. Your projects are not touched.'}
        control={
          <Button variant="outline" size="sm" type="button" disabled={busy} onClick={deleteAccountData} data-account-delete>
            Delete and request
          </Button>
        }
      />
    </SettingsSection>
  );
}
