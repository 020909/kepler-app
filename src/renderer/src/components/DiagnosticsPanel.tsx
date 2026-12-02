import { useState, type JSX } from 'react';
import type { DiagnosticsExportView, LogsFolderView, UpdateChannelView } from '../../../shared/diagnostics.ts';
import { refusalSentence } from '../../../shared/refusal.ts';

/**
 * The diagnostics half of the Updates row: the channel this build is on, the log folder, and the
 * bundle, plus the About row that states the running build rather than a placeholder.
 *
 * Three rules, the same ones every surface in this build follows:
 *
 * - **A sentence a person reads, never a status word.** The channel line says what the build can do
 *   about an update ("installed by hand from its dmg") instead of printing `manual` and leaving the
 *   reader to look it up. The bundle's sentence names the file it wrote.
 * - **A control that acts.** Each of the two buttons calls a channel and prints the answer; neither
 *   is disabled to look tidy, and a refusal says which path it tried.
 * - **Nothing here reads a secret.** The bundle's contents are named, not shown: the surface never
 *   imports a log line or a crash body, so a screenshot of this panel cannot carry one.
 *
 * The channel itself is read once by the surface that mounts both parts, and handed down. Two
 * components reading one fact would be two reads of the same property, and the sheet this lives in
 * rebuilds its probe on every render.
 */
export type ChannelReading = UpdateChannelView | 'unread' | 'failed';

export interface DiagnosticsProbe {
  readonly openLogs?: () => Promise<LogsFolderView>;
  readonly exportBundle?: () => Promise<DiagnosticsExportView>;
}

export function DiagnosticsPanel(props: { readonly reading: ChannelReading; readonly probe?: DiagnosticsProbe | undefined }): JSX.Element {
  const probe = props.probe;
  const [logs, setLogs] = useState<LogsFolderView | null>(null);
  const [exported, setExported] = useState<DiagnosticsExportView | null>(null);
  const [busy, setBusy] = useState<'logs' | 'export' | null>(null);

  return (
    <div className="cred-diagnostics" data-diagnostics>
      <p className="cred-sentence" data-diagnostics-channel={typeof props.reading === 'string' ? props.reading : props.reading.channel} role="status">
        {channelLine(props.reading)}
      </p>

      <div className="cred-actions">
        <button
          type="button"
          className="cred-export"
          data-diagnostics-open-logs
          disabled={busy !== null || probe?.openLogs === undefined}
          onClick={() => {
            const open = probe?.openLogs;
            if (open === undefined) return;
            setBusy('logs');
            void open()
              .then((answer) => setLogs(answer))
              .catch((error: unknown) => setLogs({ ok: false, path: '', sentence: `the logs folder did not open: ${refusalSentence(error)}` }))
              .finally(() => setBusy(null));
          }}
        >
          Open logs folder
        </button>
        <button
          type="button"
          className="cred-export"
          data-diagnostics-export
          disabled={busy !== null || probe?.exportBundle === undefined}
          onClick={() => {
            const write = probe?.exportBundle;
            if (write === undefined) return;
            setBusy('export');
            void write()
              .then((answer) => setExported(answer))
              .catch((error: unknown) => setExported({ ok: false, path: null, bytes: 0, entries: [], sentence: `the bundle was not written: ${refusalSentence(error)}` }))
              .finally(() => setBusy(null));
          }}
        >
          {busy === 'export' ? 'Writing…' : 'Export diagnostics…'}
        </button>
      </div>

      {logs === null ? null : (
        <p className="cred-sentence" data-diagnostics-logs={logs.ok ? 'opened' : 'failed'} role="status">
          {logs.sentence}
        </p>
      )}
      {exported === null ? null : (
        <p className="cred-sentence" data-diagnostics-exported={exported.ok ? 'written' : 'failed'} role="status">
          {exported.ok ? `${exported.sentence} · ${exported.bytes} bytes · ${exported.entries.length} files` : exported.sentence}
        </p>
      )}
    </div>
  );
}

function channelLine(view: ChannelReading): string {
  if (view === 'unread') return 'Reading which update channel this build is on…';
  if (view === 'failed') return 'This window could not read its update channel, so it cannot say whether a newer version exists.';
  const what = view.channel === 'stable' ? 'the signed stable channel, which can receive a verified update' : 'the manual channel: a new version is installed by hand from its dmg';
  const feed = view.feed ? 'a feed is configured' : 'no feed is configured';
  return `Kepler ${view.version} (${view.commit.slice(0, 7)}) is on ${what} · ${feed}`;
}

/**
 * About: the build this window is actually running.
 *
 * It shows the same reading the row above shows, so the two cannot disagree, and it never falls
 * back to a placeholder version: a build that cannot say what it is says so.
 */
export function AboutBuild(props: { readonly reading: ChannelReading }): JSX.Element {
  const view = props.reading === 'unread' || props.reading === 'failed' ? null : props.reading;
  return (
    <dl className="cred-facts" data-about-build={view === null ? props.reading : view.channel}>
      <div className="cred-fact">
        <dt>Version</dt>
        <dd data-about-version>{view?.version ?? 'not read'}</dd>
      </div>
      <div className="cred-fact">
        <dt>Commit</dt>
        <dd data-about-commit>{view === null ? 'not read' : view.commit}</dd>
      </div>
      <div className="cred-fact">
        <dt>Channel</dt>
        <dd data-about-channel>{view === null ? 'not read' : view.channel}</dd>
      </div>
    </dl>
  );
}
