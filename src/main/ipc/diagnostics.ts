/**
 * Updates and diagnostics: which channel this build is on, where the log lives, and the bundle.
 *
 * Four things a person needs when a beta misbehaves, and the row that owed them (K15.14): read the
 * channel, run a check, open the log, export a bundle. The check is `kepler:update:check`, which
 * already existed in `update/register.ts` and is adopted here rather than rebuilt — one owner per
 * verb, and the same owner that verifies the signed manifest.
 *
 * The three channels here are shaped for a surface, not for a shell: each answers with a sentence
 * a person reads and the path it acted on, so nothing has to parse a status word to say what
 * happened. The two that touch the file system take their effects as injected dependencies, which
 * is what lets `tests/diagnostics-bundle.test.ts` run the real handlers without Electron and
 * without writing into anybody's Downloads folder.
 */
import type { IpcMain } from 'electron';
import { writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { channelFor } from '../update/manifest.ts';
import { logDirectory } from '../log/index.ts';
import { buildDiagnostics } from '../diagnostics/bundle.ts';
import { zipOf } from '../diagnostics/zip.ts';
import type { DiagnosticsExportView, LogsFolderView, UpdateChannelView } from '../../shared/diagnostics.ts';

export const UPDATE_CHANNEL = 'kepler:update:channel';
export const DIAGNOSTICS_OPEN_LOGS = 'kepler:diagnostics:open-logs';
export const DIAGNOSTICS_EXPORT = 'kepler:diagnostics:export';

export interface DiagnosticsDeps {
  /** The profile: the log and the crash reports are read from it. */
  readonly userData: string;
  readonly version: string;
  readonly commit: string;
  /** Whether this build was signed, which decides the channel. Not a preference. */
  readonly signed: boolean;
  /** Whether the build was given an update feed at all. */
  readonly feed: boolean;
  readonly safeMode: { readonly on: boolean; readonly sentence: string };
  readonly platform: string;
  readonly runtime: { readonly electron: string | null; readonly chrome: string | null; readonly node: string };
  /** Show a folder in the person's file manager. Injected so this module runs without Electron. */
  readonly openFolder: (directory: string) => void;
  /**
   * Ask the person where the bundle goes.
   *
   * Null is a real answer — they closed the dialog — and the surface says so rather than writing a
   * file they did not choose. The default name is passed in so the dialog starts somewhere known.
   */
  readonly choosePath: (suggestedName: string, startIn: string) => Promise<string | null>;
  readonly now?: () => number;
  /** The home folder, for `~/Kepler Reports` and for writing `~` in place of it. Defaults to the OS's. */
  readonly home?: string;
}

/** `path` names the zip; `quick` writes to ~/Kepler Reports with no dialog; `note` and `station` are the tester's. */
export interface DiagnosticsExportRequest {
  readonly path?: string;
  readonly quick?: boolean;
  readonly note?: string;
  readonly station?: string;
}

/** `kepler-diagnostics-2026-12-02-1735.zip`, from the instant the export was asked for. */
export function diagnosticsName(at: number): string {
  const iso = new Date(at).toISOString();
  const stamp = `${iso.slice(0, 10)}-${iso.slice(11, 13)}${iso.slice(14, 16)}`;
  return `kepler-diagnostics-${stamp}.zip`;
}

export function registerDiagnosticsIpc(ipcMain: IpcMain, deps: DiagnosticsDeps): void {
  const now = deps.now ?? Date.now;

  ipcMain.handle(UPDATE_CHANNEL, async (): Promise<UpdateChannelView> => ({
    channel: channelFor(deps.signed),
    signed: deps.signed,
    version: deps.version,
    commit: deps.commit,
    feed: deps.feed,
  }));

  ipcMain.handle(DIAGNOSTICS_OPEN_LOGS, async (): Promise<LogsFolderView> => {
    const directory = logDirectory(deps.userData);
    try {
      mkdirSync(directory, { recursive: true });
      deps.openFolder(directory);
      return { ok: true, path: directory, sentence: `opened ${directory} in the file manager` };
    } catch (error) {
      // A file manager that would not open is not a missing folder: the path is still the answer,
      // and a person can open it by hand from the sentence.
      return {
        ok: false,
        path: directory,
        sentence: `the logs are at ${directory}; the file manager did not open (${error instanceof Error ? error.message : String(error)})`,
      };
    }
  });

  ipcMain.handle(DIAGNOSTICS_EXPORT, async (_event, request?: DiagnosticsExportRequest): Promise<DiagnosticsExportView> => {
    const at = now();
    const quick = request?.quick === true;
    const note = typeof request?.note === 'string' ? request.note.slice(0, 4000) : undefined;
    const station = typeof request?.station === 'string' ? request.station.slice(0, 40) : undefined;
    const bundle = buildDiagnostics({
      userData: deps.userData,
      version: deps.version,
      commit: deps.commit,
      channel: channelFor(deps.signed),
      signed: deps.signed,
      platform: deps.platform,
      runtime: deps.runtime,
      safeMode: deps.safeMode,
      now: at,
      home: deps.home ?? homedir(),
      ...(note === undefined ? {} : { note }),
      ...(station === undefined ? {} : { station }),
    });
    const entries = bundle.entries.map((entry) => entry.name);

    const named = typeof request?.path === 'string' && request.path.trim() !== '' ? request.path.trim() : null;
    // Beta, Report a problem: no dialog; the report goes to ~/Kepler Reports and that folder opens.
    const reports = path.join(deps.home ?? homedir(), 'Kepler Reports');
    const chosen = named ?? (quick ? path.join(reports, diagnosticsName(at).replace('kepler-diagnostics-', 'kepler-report-')) : await deps.choosePath(diagnosticsName(at), homedir()));
    if (chosen === null) {
      return { ok: false, path: null, bytes: 0, entries, sentence: 'no bundle was written: the save dialog was closed' };
    }
    const target = chosen.toLowerCase().endsWith('.zip') ? chosen : `${chosen}.zip`;
    try {
      const bytes = zipOf(bundle.entries, new Date(at));
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, bytes, { mode: 0o600 });
      if (quick) {
        try {
          deps.openFolder(path.dirname(target));
        } catch {
          // The file is written either way; the sentence names where.
        }
      }
      const crashNote = bundle.crashReports.length === 0 ? 'no crash report in this profile' : `${bundle.crashReports.length} crash report${bundle.crashReports.length === 1 ? '' : 's'}`;
      return {
        ok: true,
        path: target,
        bytes: bytes.length,
        entries,
        sentence: `wrote ${target}: ${bundle.logLines} log line${bundle.logLines === 1 ? '' : 's'}, ${crashNote}, and the build info`,
      };
    } catch (error) {
      return {
        ok: false,
        path: target,
        bytes: 0,
        entries,
        sentence: `the bundle could not be written to ${target} (${error instanceof Error ? error.message : String(error)})`,
      };
    }
  });
}
