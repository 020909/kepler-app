import { useState, type JSX } from 'react';

/**
 * Check for updates, and the sentence the check produced, unaltered.
 *
 * The sentence is printed verbatim rather than re-worded, because the check is where the difference
 * between `offline` and `up to date` lives and a surface that paraphrased it would be a surface that
 * can turn one into the other. That is the whole reason `checkForUpdate` returns a sentence.
 *
 * The reveal button exists only when this machine holds a dmg it has already downloaded and verified,
 * which today it never does: nothing in this beta downloads an update by itself. A button that cannot
 * act is worse than a line that says there is nothing to show, so the line is what a person gets until
 * a downloader exists.
 */
export interface UpdateProbe {
  readonly checkForUpdate?: () => Promise<{ readonly status: string; readonly sentence: string }>;
  readonly revealUpdate?: (update: { readonly version: string; readonly path: string }) => Promise<{ readonly ok: boolean; readonly sentence: string }>;
  /** A verified dmg already on this machine. Absent until a downloader lands. */
  readonly downloaded?: { readonly version: string; readonly path: string } | null;
  /**
   * The menu item's door: a subscription that fires when `Check for Updates…` is pressed, and returns
   * its own unsubscribe. The sheet answers it by opening this group, so the menu and the row reach
   * the same surface rather than two.
   */
  readonly onOpen?: (listener: () => void) => () => void;
}

export function UpdatePanel(props: { readonly probe?: UpdateProbe | undefined }): JSX.Element {
  const probe = props.probe;
  const [check, setCheck] = useState<{ readonly status: string; readonly sentence: string } | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = (): void => {
    const check0 = probe?.checkForUpdate;
    if (check0 === undefined) return;
    setBusy(true);
    void check0()
      .then((result) => setCheck({ status: result.status, sentence: result.sentence }))
      .catch((error: unknown) => {
        // A check that threw is not a statement about whether this build is current, and saying so
        // is the same rule the check itself follows one layer down.
        setCheck({ status: 'failed', sentence: `the update check did not finish: ${error instanceof Error ? error.message : String(error)}; that is not a statement about whether this version is current` });
      })
      .finally(() => setBusy(false));
  };

  if (probe?.checkForUpdate === undefined) {
    return (
      <div className="settings-check" data-settings-update>
        <p className="settings-note" data-settings-update-unavailable>
          This build has no update channel, so there is nothing to check. A new version is installed by hand from its dmg.
        </p>
      </div>
    );
  }

  const canReveal = probe.downloaded !== undefined && probe.downloaded !== null && probe.revealUpdate !== undefined;

  return (
    <div className="settings-check" data-settings-update>
      <button type="button" className="settings-row-action" data-settings-check-update disabled={busy} onClick={run}>
        {busy ? 'Checking…' : 'Check for updates'}
      </button>
      {check === null ? null : (
        <p className="settings-check-line" data-settings-update-status={check.status} role="status">
          {check.sentence}
        </p>
      )}
      {check === null || !canReveal ? null : (
        <button
          type="button"
          className="settings-row-action"
          data-settings-reveal-update
          onClick={() => {
            const downloaded = probe.downloaded;
            const reveal = probe.revealUpdate;
            if (downloaded === undefined || downloaded === null || reveal === undefined) return;
            void reveal({ version: downloaded.version, path: downloaded.path })
              .then((result: { readonly sentence: string }) => setRevealed(result.sentence))
              .catch((error: unknown) => setRevealed(`the dmg could not be shown: ${error instanceof Error ? error.message : String(error)}`));
          }}
        >
          Show the dmg in Finder
        </button>
      )}
      {revealed === null ? null : (
        <p className="settings-check-line" data-settings-update-reveal role="status">
          {revealed}
        </p>
      )}
      {check !== null && !canReveal && (check.status === 'available' || check.status === 'manual') ? (
        <p className="settings-note" data-settings-update-nodownload>
          Nothing is downloaded on this machine yet, so there is nothing to show in Finder.
        </p>
      ) : null}
    </div>
  );
}
