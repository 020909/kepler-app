import { ModelRow } from './ModelRow';
import { Icon } from './kit/icons';
import { UpdatePanel } from './UpdatePanel';
import { AboutBuild, DiagnosticsPanel, type ChannelReading, type DiagnosticsProbe } from './DiagnosticsPanel';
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
  /**
   * Which update channel this build is on, read once.
   *
   * Once, because it is a property of the build and cannot change while the window is open: the
   * Updates row and About both print this reading, and a read keyed on the probe would re-run on
   * every render of the sheet this panel lives in.
   */
  const [channel, setChannel] = useState<ChannelReading>('unread');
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
    const read = typeof window === 'undefined' ? undefined : window.kepler?.updateChannel;
    if (read === undefined) {
      setChannel('failed');
      return undefined;
    }
    let live = true;
    void read()
      .then((answer) => {
        if (live) setChannel(answer);
      })
      .catch(() => {
        if (live) setChannel('failed');
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      ? 'Checking'
      : status.present
        ? `Connected as ${status.username ?? 'unknown'}`
        : 'Not connected';

  /**
   * The update row, wired to the two channels the preload exposes and nothing else.
   *
   * `downloaded` stays null because nothing in this beta fetches an update by itself: the check
   * verifies a signed manifest, the dmg is installed by hand, and a reveal button with no file
   * behind it would be a button that cannot act.
   */
  const update =
    bridge?.checkForUpdate === undefined
      ? undefined
      : {
          checkForUpdate: () => bridge.checkForUpdate(),
          revealUpdate: (request: { readonly version: string; readonly path: string }) => bridge.revealUpdate(request),
          downloaded: null,
        };

  /**
   * The diagnostics three, wired the same way: the channel read, the log folder, the bundle.
   *
   * `window.kepler` is the bridge's whole surface, and a method this build does not expose is
   * `undefined` here rather than a call that throws at the press — the panel stays mounted and its
   * buttons say why they cannot act.
   */
  const diagnostics: DiagnosticsProbe = {
    ...(bridge?.openLogsFolder === undefined ? {} : { openLogs: () => bridge.openLogsFolder() }),
    ...(bridge?.exportDiagnostics === undefined ? {} : { exportBundle: () => bridge.exportDiagnostics() }),
  };

  return (
    <div className="cred-scrim" onClick={onClose}>
      <div className="cred" role="dialog" aria-modal="true" aria-label="Settings" onClick={(event) => event.stopPropagation()}>
        <header className="cred-top">
          <h2 className="cred-top-title">Settings</h2>
          <button type="button" className="cred-x" aria-label="Close settings" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>

        <section className="cred-section" aria-label="Model">
          <h3 className="cred-section-title">Model</h3>
          <ModelRow open />
        </section>

        <header className="cred-head">
          <h3 className="cred-title">Kaggle</h3>
          <span className={`cred-state${status?.present === true ? ' cred-state-on' : ''}`}>{state}</span>
        </header>



        <form
          className="cred-form"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <label className="cred-field">
            <span>Username</span>
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="Username"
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
              placeholder="From kaggle.com/settings"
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



        {sentence === null ? null : <p className="cred-sentence">{sentence}</p>}

        {/* The second setting: whether a newer version exists, and what that build can do about it. */}
        <section className="cred-section" aria-label="Updates">
          <h3 className="cred-section-title">Updates</h3>
          <UpdatePanel probe={update} />
          <DiagnosticsPanel reading={channel} probe={diagnostics} />
        </section>

        {/* The third: the build this window is running, read from the same channel as the row above. */}
        <section className="cred-section" aria-label="About">
          <h3 className="cred-section-title">About</h3>
          <AboutBuild reading={channel} />
        </section>
      </div>
    </div>
  );
}
