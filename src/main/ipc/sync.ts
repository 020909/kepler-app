import type { IpcMain } from 'electron';
import type { SyncContract } from '../../shared/sync.ts';
import { readSyncContract } from '../sync/index.ts';

/** The simultaneity contract: whether the playhead's streams are measured, assumed or unknown. */
export const SYNC_CONTRACT = 'kepler:sync:contract';

export function registerSyncIpc(ipcMain: IpcMain): void {
  ipcMain.handle(SYNC_CONTRACT, (_event, root: unknown): Promise<SyncContract> => readSyncContract(String(root)));
}
