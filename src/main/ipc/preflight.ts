import type { IpcMain } from 'electron';
import type { PreflightReport, PreflightRequest } from '../../shared/preflight.ts';
import { rehearse } from '../preflight/index.ts';

/** The rehearsal, on its own registration because it needs nothing but the folder. */
export const PREFLIGHT_REHEARSE = 'kepler:preflight:rehearse';

/**
 * It answers a report and never throws: a folder that will not resolve is a row that fails with the
 * reader's own sentence, so the surface has seven rows to show rather than an exception.
 */
export function registerPreflightIpc(ipcMain: IpcMain, environment: () => Promise<string | null>): void {
  ipcMain.handle(PREFLIGHT_REHEARSE, async (_event, request: PreflightRequest): Promise<PreflightReport> => {
    const python = request?.python ?? (await environment().catch(() => null));
    return rehearse(python === null ? request : { ...request, python });
  });
}
