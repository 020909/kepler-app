import type { IpcMain } from 'electron';

export const SAFE_MODE_STATUS = 'kepler:safe-mode:status';
export const CRASH_NOTICE = 'kepler:crash:notice';

export interface SafeModeStatus {
  readonly on: boolean;
  /** What this boot is doing without, in a sentence a person reads. Empty when nothing is off. */
  readonly sentence: string;
}

/**
 * What the window is owed about a renderer it lost: a sentence saying so and the report it names.
 *
 * A renderer death does not take the main process with it, so the fact outlives the page that could
 * have shown it — the reload that follows asks this channel on mount, and a boot that followed a
 * crash the reload could not fix asks the same one. Empty when there is nothing to say.
 */
export interface CrashNotice {
  readonly on: boolean;
  readonly sentence: string;
  readonly report: string | null;
}

/**
 * What this boot decided about safe mode, and what it owes about a lost renderer.
 *
 * Both decisions are made before the app is ready — the GPU process has to be turned off before it
 * starts, and the crash directory is read while there is still no window to contradict it — so the
 * renderer cannot ask the modules that decide them. This carries the answer the boot already has,
 * which is why it takes the values rather than computing any.
 */
export function registerCrashIpc(ipcMain: IpcMain, status: SafeModeStatus, notice: () => CrashNotice): void {
  ipcMain.handle(SAFE_MODE_STATUS, async (): Promise<SafeModeStatus> => status);
  ipcMain.handle(CRASH_NOTICE, async (): Promise<CrashNotice> => notice());
}
