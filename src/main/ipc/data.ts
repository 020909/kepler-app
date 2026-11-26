import type { IpcMain } from 'electron';
import { listReferenceSets, type ReferenceSetListing } from '../data/index.ts';

export const DATA_SETS_READ = 'kepler:data:sets';

export function registerDataIpc(ipcMain: IpcMain): void {
  ipcMain.handle(DATA_SETS_READ, (_event, root: unknown): Promise<ReferenceSetListing> => {
    if (typeof root !== 'string' || root.trim() === '') {
      throw new Error('Kepler needs a dataset folder to list reference sets for');
    }
    return listReferenceSets(root);
  });
}
