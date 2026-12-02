/**
 * The feedback channels: build the report, and hand a person the mail they already read.
 *
 * Nothing here sends anything. The bundle is built from the profile the app already writes, the mail
 * URL is composed by `send.ts`, and the renderer opens the person's own mail client — pressing send
 * there is the step that sends.
 */
import type { IpcMain } from 'electron';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { buildFeedbackBundle } from './bundle.ts';
import { prepareFeedback, type FeedbackSend } from './send.ts';

export const FEEDBACK_PREPARE = 'kepler:feedback:prepare';

export interface FeedbackDeps {
  /** The profile folder: the log tail and the last crash id are read from it. */
  readonly userData: string;
  readonly version: string;
  readonly commit: string;
  /** Where feedback goes. An owner decision; null means this build has not been given one. */
  readonly address: string | null;
}

export function registerFeedbackIpc(ipcMain: IpcMain, deps: FeedbackDeps): void {
  ipcMain.handle(FEEDBACK_PREPARE, async (): Promise<FeedbackSend> => {
    const crashes = (() => {
      try {
        return readdirSync(path.join(deps.userData, 'crashes')).filter((file) => file.endsWith('.txt')).sort();
      } catch {
        return [];
      }
    })();
    const lastCrashId = crashes.length === 0 ? null : crashes[crashes.length - 1]!.replace(/\.txt$/, '');
    const bundle = buildFeedbackBundle({
      version: deps.version,
      commit: deps.commit,
      platform: `${process.platform} ${process.arch}`,
      lastRunId: null,
      lastCrashId,
      logLines: readTail(path.join(deps.userData, 'kepler.log')),
    });
    return prepareFeedback(bundle.preview, { address: deps.address });
  });
}

/** The last 200 lines of the app's log, or none when the file is not there. */
function readTail(file: string): string[] {
  try {
    return readFileSync(file, 'utf8').split('\n').filter((line) => line !== '').slice(-200);
  } catch {
    return [];
  }
}
