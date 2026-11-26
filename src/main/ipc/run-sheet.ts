import type { IpcMain } from 'electron';
import type { Launcher } from '../launch/index.ts';
import { readRigs } from '../rig/index.ts';
import { readRunSheet } from '../run-sheet/index.ts';

/** The run sheet: the four keys one attempt carries, and every other attempt that shares each. */
export const RUN_SHEET_READ = 'kepler:run-sheet:read';

/**
 * The sheet reads the whole book rather than the takes folder alone, because the question it
 * answers is a comparison — two attempts share a policy only if the book holds both — and the rig
 * comes from each attempt's own rig file rather than from the record's columns.
 */
export function registerRunSheetIpc(ipcMain: IpcMain, launcher: Launcher, userData: string): void {
  ipcMain.handle(RUN_SHEET_READ, async (_event, id: unknown) => {
    const attemptId = String(id);
    const attempts = await launcher.list(500);
    const rigs = await readRigs(userData);
    return readRunSheet({ attempts, rigs, takesFor: (at: string) => launcher.takes(at) }, attemptId);
  });
}
