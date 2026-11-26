import type { IpcMain } from 'electron';
import { readLaunch, type LaunchReadRequest, type LaunchReading } from '../launch-file/index.ts';

/**
 * A launch file is a config with a worse dialect, so it gets the same kind of answer: diagnostics
 * with lines, from the main process, so one surface can underline both.
 */
export const LAUNCH_READ = 'kepler:launch:read';

export function registerLaunchReadIpc(ipcMain: IpcMain): void {
  ipcMain.handle(LAUNCH_READ, (_event, request: LaunchReadRequest): Promise<LaunchReading> => readLaunch(request));
}
