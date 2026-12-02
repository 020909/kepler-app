/**
 * The two channels behind "Check for updates" and the manual install step.
 *
 * The check runs on demand and never on a timer: an unsigned beta that phones home on launch is a
 * different product from the one described in `docs/updates.md`, which says the fetch happens when a
 * person asks for it. The reveal channel takes a dmg path and refuses anything else, so a renderer
 * cannot aim Finder at an arbitrary file on the machine.
 */
import type { IpcMain } from 'electron';
import { checkForUpdate, type UpdateCheck } from './check.ts';
import { revealVerifiedUpdate, type RevealResult } from './reveal.ts';

export const UPDATE_CHECK = 'kepler:update:check';

export const UPDATE_REVEAL = 'kepler:update:reveal';

export interface UpdateDeps {
  /** The version this build is, from the same place the About panel reads it. */
  readonly currentVersion: string;
  /** Whether this build is signed, which decides the channel it may offer on. */
  readonly signed: boolean;
  /** The signed manifest's URL, or null when this build carries no feed. */
  readonly manifestUrl: string | null;
  /** The release key's public half, or null when this build ships none. */
  readonly publicKeyPem: string | null;
  readonly reveal: (path: string) => void;
}

export function registerUpdateIpc(ipcMain: IpcMain, deps: UpdateDeps): void {
  ipcMain.handle(UPDATE_CHECK, async (): Promise<UpdateCheck> => {
    return await checkForUpdate({
      currentVersion: deps.currentVersion,
      manifestUrl: deps.manifestUrl,
      publicKeyPem: deps.publicKeyPem,
      signed: deps.signed,
    });
  });

  ipcMain.handle(UPDATE_REVEAL, async (_event, request: { readonly version?: string; readonly path?: string }): Promise<RevealResult> => {
    const dmg = request?.path ?? '';
    if (!dmg.endsWith('.dmg')) {
      return { ok: false, sentence: `refusing to reveal ${dmg === '' ? 'nothing' : dmg}: an update is a dmg and nothing else` };
    }
    return revealVerifiedUpdate(request?.version ?? 'this beta', dmg, { reveal: deps.reveal });
  });
}
