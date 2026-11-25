import type { IpcMain } from 'electron';
import type { DatasetIndex } from '../shared/lerobot.ts';
import { readDatasetIndex } from './lerobot/index.ts';

export const DATASET_OPEN = 'kepler:dataset:open';

/**
 * The seam the episode table reads through. The renderer never touches the file
 * system; it hands a path over and gets back an index in which every number was
 * computed from the dataset rather than trusted from its own summary.
 */
export async function openDataset(root: string): Promise<DatasetIndex> {
  if (typeof root !== 'string' || root.trim() === '') {
    throw new Error('Kepler needs a folder to open');
  }
  return readDatasetIndex(root);
}

export function registerDatasetIpc(ipcMain: IpcMain): void {
  ipcMain.handle(DATASET_OPEN, (_event, root: unknown) => openDataset(String(root)));
}
