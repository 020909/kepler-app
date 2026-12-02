import type { IpcMain } from 'electron';

export const SAFE_MODE_STATUS = 'kepler:safe-mode:status';

export interface SafeModeStatus {
  readonly on: boolean;
  /** What this boot is doing without, in a sentence a person reads. Empty when nothing is off. */
  readonly sentence: string;
}

/**
 * What this boot decided about safe mode.
 *
 * The decision is made before the app is ready — the GPU process has to be turned off before it
 * starts — so the renderer cannot ask the module that decides it. This channel carries the answer
 * the boot already has, which is why it takes the value rather than computing one.
 */
export function registerCrashIpc(ipcMain: IpcMain, status: SafeModeStatus): void {
  ipcMain.handle(SAFE_MODE_STATUS, async (): Promise<SafeModeStatus> => status);
}
