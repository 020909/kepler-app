import type {IpcMain} from 'electron';
import type {RecomputeRequest} from '../../shared/loop.ts';

import {loopRecompute} from './helpers.ts';

/** The loop's own arithmetic, recomputed from the records rather than remembered. */
export const LOOP_RECOMPUTE = 'kepler:loop:recompute';

export function registerLoopIpc(ipcMain: IpcMain): void {
  ipcMain.handle(LOOP_RECOMPUTE, (_event, request: RecomputeRequest) => loopRecompute(request));
}
