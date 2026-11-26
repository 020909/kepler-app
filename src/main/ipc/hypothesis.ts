import type { IpcMain } from 'electron';
import { testFolder } from '../hypothesis/index.ts';

export const HYPOTHESIS_TEST = 'kepler:hypothesis:test';

export function registerHypothesisIpc(ipcMain: IpcMain): void {
  ipcMain.handle(HYPOTHESIS_TEST, (_event, folder: unknown) => testFolder(String(folder)));
}
