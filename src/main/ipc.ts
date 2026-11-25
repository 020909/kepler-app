import type { IpcMain } from 'electron';
import type { AllocateRequest, BudgetReport } from '../shared/governor.ts';
import type { DatasetIndex } from '../shared/lerobot.ts';
import type { FossilIndexView } from '../shared/fossil.ts';
import { ingestFossils } from './fossil/index.ts';
import { allocate } from './governor/index.ts';
import { readDatasetIndex } from './lerobot/index.ts';

export const DATASET_OPEN = 'kepler:dataset:open';
export const GOVERNOR_ALLOCATE = 'kepler:governor:allocate';
export const FOSSIL_INDEX = 'kepler:fossil:index';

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

/**
 * The fossil index as the stations read it: the attempts and evaluations the
 * walk found, which files carried them and their hashes, and every note about
 * what did not parse. The renderer parses no config and recomputes no statistic;
 * it reads this and renders it.
 */
export async function fossilIndex(root: string): Promise<FossilIndexView> {
  if (typeof root !== 'string' || root.trim() === '') {
    throw new Error('Kepler needs a folder to read history from');
  }
  const result = await ingestFossils({ root });
  return {
    root: result.root,
    indexFile: result.indexFile,
    attempts: result.attempts,
    evaluations: result.evaluations,
    files: result.files,
    notes: result.notes,
    totals: result.totals,
  };
}

export function registerDatasetIpc(ipcMain: IpcMain): void {
  ipcMain.handle(DATASET_OPEN, (_event, root: unknown) => openDataset(String(root)));
  ipcMain.handle(GOVERNOR_ALLOCATE, (_event, request: AllocateRequest) => allocateBudget(request));
  ipcMain.handle(FOSSIL_INDEX, (_event, root: unknown) => fossilIndex(String(root)));
}
