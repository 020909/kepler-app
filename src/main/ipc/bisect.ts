import type { IpcMain } from 'electron';
import type { BisectReport, BisectRequest } from '../../shared/bisect.ts';
import { readBisect } from '../bisect/index.ts';

/** The bisect: one protocol across the members that bracket a change, pair-checked at each. */
export const BISECT_READ = 'kepler:bisect:read';

/**
 * The members arrive in the order they happened, because that order is the thing being bisected —
 * this handler does not sort them, and a caller that does has asked a different question.
 */
export function registerBisectIpc(ipcMain: IpcMain): void {
  ipcMain.handle(BISECT_READ, (_event, request: BisectRequest): Promise<BisectReport> => readBisect(request));
}
