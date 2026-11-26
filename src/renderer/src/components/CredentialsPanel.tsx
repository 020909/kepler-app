import { useEffect, useState, type JSX } from 'react';
import type { CredentialStatus } from '../../../main/credentials/index.ts';
import './credentials.css';

/**
 * The person's own Kaggle credential.
 *
 * This exists because the environment variables were a developer's path: the number on the card
 * tonight came from a key that arrived through `KAGGLE_KEY`, which nobody who installs the dmg can
 * set. So the credential lives in the login keychain and this is where a person puts it there.
 *
 * The surface can state that a credential is present and whose it is. It cannot state the key, or
 * any part of it: a surface that can render four characters will render them into a screenshot, a
 * screen share or a bug report, and the only fix that holds is not having the value at all. That is
 * why the field clears on save and the status line carries a username and nothing else.
 */
export function CredentialsPanel({ onClose }: { readonly onClose: () => void }): JSX.Element {
  const [status, setStatus] = useState<CredentialStatus | null>(null);
  const [username, setUsername] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [sentence, setSentence] = useState<string | null>(null);

  useEffect(() => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge?.credentialStatus === undefined) {
      setSentence('nothing read: this build exposes no credential channel');
      return;
    }
    let live = true;
    void bridge
      .credentialStatus()
      .then((next) => {
        if (live) setStatus(next);
      })
      .catch((reason: unknown) => {
        if (live) setSentence(`no answer from the keychain: ${reason instanceof Error ? reason.message : String(reason)}`);
      });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const bridge = typeof window === 'undefined' ? undefined : window.kepler;

  const save = (): void => {
    if (bridge?.saveCredential === undefined) return;
    setBusy(true);
    setSentence(null);
    void bridge
      .saveCredential({ username, key })
      .then((next) => {
        setStatus(next);
        setKey('');
        setUsername('');
        setSentence(`Saved to this Mac's login keychain for ${next.username ?? 'you'}. The key is never written to a record or a report, and it is never shown again.`);
      })
      .catch((reason: unknown) => {
        setSentence(`the keychain kept nothing: ${reason instanceof Error ? reason.message : String(reason)}`);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const forget = (): void => {
    if (bridge?.forgetCredential === undefined) return;
    setBusy(true);
    setSentence(null);
    void bridge
      .forgetCredential()
      .then((next) => {
        setStatus(next);
        setSentence(next.present ? 'something still answers for a credential, so it was not the only source' : 'Forgotten. A fit now refuses before it touches the network, and says where it looked.');
      })
      .catch((reason: unknown) => {
        setSentence(`the keychain refused: ${reason instanceof Error ? reason.message : String(reason)}`);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const state =
    status === null
      ? 'reading the keychain'
      : status.present
        ? `A Kaggle credential is present for ${status.username ?? 'an unknown account'}${
            status.source === 'keychain' ? ', in this Mac’s login keychain' : status.source === 'environment' ? ', from this process’s environment' : ', from ~/.kaggle/kaggle.json'
          }.`
        : 'No Kaggle credential on this Mac. A fit refuses before it touches the network until one is added.';

  return (
    <div className="cred-scrim" onClick={onClose}>
      <div className="cred" role="dialog" aria-modal="true" aria-label="Kaggle credentials" onClick={(event) => event.stopPropagation()}>
        <header className="cred-head">
          <h2 className="cred-title">Kaggle credentials</h2>
          <span className={`cred-state${status?.present === true ? ' cred-state-on' : ''}`}>{state}</span>
        </header>

        <p className="cred-note">
          Submitted fits are Kaggle kernels, so Kepler needs your Kaggle API token. It is kept in the login keychain — not in a file this
          application writes, not in a run record, not in a report, and not on a command line where anything running as you could read it.
        </p>

        <form
          className="cred-form"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <label className="cred-field">
            <span>Kaggle username</span>
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="your Kaggle username"
            />
          </label>
          <label className="cred-field">
            <span>API key</span>
            <input
              type="password"
              value={key}
              onChange={(event) => setKey(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="the token from kaggle.com/settings"
            />
          </label>
          <div className="cred-actions">
            <button type="submit" className="cred-save" disabled={busy || username.trim() === '' || key.trim() === ''}>
              {status?.present === true ? 'Replace' : 'Save'}
            </button>
            {status?.present === true ? (
              <button type="button" className="cred-forget" disabled={busy} onClick={forget}>
                Forget
              </button>
            ) : null}
            <button type="button" className="cred-close" onClick={onClose}>
              Close
            </button>
          </div>
        </form>

        <p className="cred-why">
          A key this Mac cannot find is a refusal with the three places it looked, not a run that fails later inside a cloud job. A key
          Kaggle has revoked comes back as Kaggle’s own words, not a guess of ours.
        </p>

        {sentence === null ? null : <p className="cred-sentence">{sentence}</p>}
      </div>
    </div>
  );
}
