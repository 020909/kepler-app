import type { IpcMain } from 'electron';
import type { AllocateRequest, BudgetReport } from '../shared/governor.ts';
import type { DatasetIndex } from '../shared/lerobot.ts';
import { allocate } from './governor/index.ts';
import { readDatasetIndex } from './lerobot/index.ts';

export const DATASET_OPEN = 'kepler:dataset:open';
export const GOVERNOR_ALLOCATE = 'kepler:governor:allocate';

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

/**
 * The wall asks the machine what it can decode, one call per layout or scrub. The
 * arithmetic is stateless: the request carries each tile's source size, rate and
 * when it was last scrubbed, and the answer names every tile that was demoted or
 * refused rather than silently rendering fewer pixels.
 */
export function allocateBudget(request: AllocateRequest): BudgetReport {
  const tiles = Array.isArray(request.tiles) ? request.tiles : [];
  return allocate(tiles, request.requestFull ? { requestFull: request.requestFull } : {});
}

export function registerDatasetIpc(ipcMain: IpcMain): void {
  ipcMain.handle(DATASET_OPEN, (_event, root: unknown) => openDataset(String(root)));
  ipcMain.handle(GOVERNOR_ALLOCATE, (_event, request: AllocateRequest) => allocateBudget(request));
}
