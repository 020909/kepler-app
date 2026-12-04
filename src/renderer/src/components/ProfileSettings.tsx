import { useEffect, useState, type JSX } from 'react';
import { useWorkbench } from '@renderer/state/workbench';
import { refusalSentence } from '../../../shared/refusal';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { SettingsRow, SettingsSection } from './ui/settings-layout';

/** The phrase main checks again; the button stays off until it is typed. */
const PHRASE = 'delete my profile';

type OrgLine = { readonly line: string; readonly problem: string | null; readonly signature: string };

/**
 * K31 (M9): the organisation's policy for the open project, and the local profile.
 *
 * One line each; the full sentence is on hover. Export copies Kepler's records with a manifest and
 * never a key; delete removes them and Kepler's Keychain items after the typed phrase, then restarts.
 */
export function ProfileSection(): JSX.Element {
  const root = useWorkbench((state) => state.root);
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [org, setOrg] = useState<OrgLine | null>(null);
  const [exported, setExported] = useState<{ line: string; sentence: string } | null>(null);
  const [phrase, setPhrase] = useState('');
  const [deleted, setDeleted] = useState<{ line: string; sentence: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (typeof bridge?.orgRead !== 'function') return;
    let live = true;
    void bridge
      .orgRead({ root })
      .then((next) => { if (live) setOrg(next); })
      .catch(() => { if (live) setOrg(null); });
    return () => { live = false; };
  }, [bridge, root]);

  const run = <T extends { line: string; sentence: string } | null>(call: () => Promise<T>, set: (value: { line: string; sentence: string } | null) => void): void => {
    setBusy(true);
    void call()
      .then((answer) => set(answer === null ? null : { line: answer.line, sentence: answer.sentence }))
      .catch((error: unknown) => set({ line: 'Did not finish', sentence: refusalSentence(error) }))
      .finally(() => setBusy(false));
  };

  return (
    <SettingsSection id="settings-profile" title="Profile and organisation">
      <SettingsRow
        title="Organisation policy"
        description={
          <span className="clamp-1" data-org-line title={org?.problem ?? (org?.signature === 'none' ? 'Add .kepler/org.json to a project to limit providers, models, remote compute and who may arm hardware.' : org?.line)}>
            {root === null ? 'Open a project to read its policy' : (org?.line ?? 'Reading…')}
          </span>
        }
      />
      <SettingsRow
        title="Export my profile"
        description={
          <span className="clamp-1" title={exported?.sentence ?? "Kepler's records on this Mac, with a SHA-256 manifest; keys stay in the Keychain."}>
            {exported?.line ?? 'Records only, never a key'}
          </span>
        }
        control={
          <Button variant="outline" size="sm" type="button" data-profile-export disabled={busy || typeof bridge?.profileExport !== 'function'} onClick={() => run(() => bridge!.profileExport(), setExported)}>
            Export…
          </Button>
        }
      />
      <SettingsRow
        title="Delete my profile"
        description={
          <span className="clamp-1" title={deleted?.sentence ?? `Removes Kepler's records and its Keychain items on this Mac; your projects stay. Type "${PHRASE}" to enable.`}>
            {deleted?.line ?? 'Records and keys; projects stay'}
          </span>
        }
        control={
          <span className="tools-actions">
            <Input aria-label={`Type ${PHRASE}`} placeholder={PHRASE} value={phrase} onChange={(event) => setPhrase(event.target.value)} spellCheck={false} autoComplete="off" className="w-40" />
            <Button
              variant={phrase.trim().toLowerCase() === PHRASE ? 'destructive' : 'outline'}
              size="sm"
              type="button"
              data-profile-delete
              disabled={busy || phrase.trim().toLowerCase() !== PHRASE || typeof bridge?.profileDelete !== 'function'}
              onClick={() => run(() => bridge!.profileDelete({ confirmation: phrase }), setDeleted)}
            >
              Delete
            </Button>
          </span>
        }
      />
    </SettingsSection>
  );
}
