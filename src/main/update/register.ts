/**
 * The two channels behind "Check for updates" and the manual install step.
 *
 * The check runs on demand and never on a timer: an unsigned beta that phones home on launch is a
 * different product from the one `docs/updates.md` describes. The reveal channel takes a dmg path,
 * and the guard that refuses anything else lives in `reveal.ts`, so no caller can point Finder at an
 * arbitrary file.
 */
import type { IpcMain } from 'electron';
import { checkForUpdate, type UpdateCheck } from './check.ts';
import { revealVerifiedUpdate, type RevealResult } from './reveal.ts';

export const UPDATE_CHECK = 'kepler:update:check';
export const UPDATE_REVEAL = 'kepler:update:reveal';

export interface UpdateDeps {
  readonly currentVersion: string;
  /** True only when the build was signed; the check reports it so the answer says so. */
  readonly signed: boolean;
  readonly manifestUrl: string | null;
  readonly publicKeyPem: string | null;
  readonly reveal: (path: string) => void;
}

export function registerUpdateIpc(ipcMain: IpcMain, deps: UpdateDeps): void {
  ipcMain.handle(UPDATE_CHECK, async (): Promise<UpdateCheck> =>
    await checkForUpdate({
      currentVersion: deps.currentVersion,
      manifestUrl: deps.manifestUrl,
      publicKeyPem: deps.publicKeyPem,
      signed: deps.signed,
    }),
  );
  // Kept on one line on purpose: the channel test scans for a handler call whose first argument is
  // the constant, and a call split across lines reads as a channel with no handler at all.
  ipcMain.handle(UPDATE_REVEAL, async (_event, request: { readonly version?: string; readonly path?: string } | undefined): Promise<RevealResult> =>
    revealVerifiedUpdate(request?.version ?? 'this beta', request?.path ?? '', { reveal: deps.reveal }),
  );
}
