import type { IpcMain } from 'electron';
import type { Ledger } from '../ai/ledger.ts';
import type { TakeChip, TakeChipRequest, TakeTable } from '../../shared/takes.ts';
import { readTakeTable, type TakeQueryBook } from '../takes/index.ts';

export const TAKES_TABLE = 'kepler:takes:table';

export const TAKES_CHIPS = 'kepler:takes:chips';

export const TAKES_SAVE_CHIP = 'kepler:takes:save-chip';

export const TAKES_REMOVE_CHIP = 'kepler:takes:remove-chip';

export function registerTakesIpc(ipcMain: IpcMain, ledger: Ledger, book: TakeQueryBook): void {
  ipcMain.handle(TAKES_TABLE, async (_event, request?: { root?: string; limit?: number }): Promise<TakeTable> => {
    const root = typeof request?.root === 'string' ? request.root : '';
    if (root.trim() === '') {
      return {
        root: '',
        rows: [],
        read: 0,
        total: 0,
        complete: false,
        frames: 0,
        elapsedMs: 0,
        absence: 'no dataset is open, so there is no take table to query',
        keptRate: null,
      };
    }
    /** The folder's judgements, by episode. A ledger that cannot be read leaves every verdict `none`. */
    const verdicts = new Map<number, string>();
    for (const state of ledger.verdictsFor(root)) {
      if (state.target.kind === 'episode' && state.current !== null) verdicts.set(state.target.id, state.current.value);
    }
    return readTakeTable(root, request?.limit === undefined ? { verdicts } : { limit: request.limit, verdicts });
  });
  ipcMain.handle(TAKES_CHIPS, (): readonly TakeChip[] => book.list());
  ipcMain.handle(TAKES_SAVE_CHIP, (_event, request: TakeChipRequest): TakeChip => {
    if (request === null || typeof request !== 'object') {
      throw new Error('a saved question needs a name and the query it stands for');
    }
    return book.save({ name: String(request.name ?? ''), query: request.query });
  });
  ipcMain.handle(TAKES_REMOVE_CHIP, (_event, id: unknown): readonly TakeChip[] => book.remove(String(id)));
}
