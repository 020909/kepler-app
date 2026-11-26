import type { IpcMain } from 'electron';
import type { ShelfReport } from '../../shared/shelf.ts';
import { readShelf } from '../shelf/index.ts';

/** The shelf: what a run left on disk, and what each checkpoint can do. */
export const SHELF_READ = 'kepler:shelf:read';

/**
 * Read only, and answered by name: the shelf a person wants to see is often the one belonging to a
 * run that has been moved or deleted, and "there is nothing there" is an answer they act on.
 */
export function registerShelfIpc(ipcMain: IpcMain): void {
  ipcMain.handle(SHELF_READ, (_event, request?: { attemptRoot?: string; budgetBytes?: number }): Promise<ShelfReport> => {
    const budget = request?.budgetBytes === undefined ? {} : { budgetBytes: request.budgetBytes };
    return readShelf(String(request?.attemptRoot ?? ''), budget);
  });
}
