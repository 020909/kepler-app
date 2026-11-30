import type { IpcMain } from 'electron';
import type { Ledger } from '../ai/ledger.ts';
import type { TakeChip, TakeChipRequest, TakeTable } from '../../shared/takes.ts';
import { readTakeTable, type TakeQueryBook } from '../takes/index.ts';
import { tool, type AgentTool } from '../operation/tools.ts';

export const TAKES_TABLE = 'kepler:takes:table';

export const TAKES_CHIPS = 'kepler:takes:chips';

export const TAKES_SAVE_CHIP = 'kepler:takes:save-chip';

export const TAKES_REMOVE_CHIP = 'kepler:takes:remove-chip';

/**
 * The take table, read once for both doors.
 *
 * The button and the agent call the same function, because the agent's claim to be a surface is only
 * true if there is no second implementation behind it: two readers of one table is how a model ends
 * up seeing rows a person cannot.
 */
export function takeTableFor(ledger: Ledger, request: { root?: string; limit?: number }): Promise<TakeTable> {
  const root = typeof request.root === 'string' ? request.root : '';
  if (root.trim() === '') {
    return Promise.resolve({
      root: '',
      rows: [],
      read: 0,
      total: 0,
      complete: false,
      frames: 0,
      elapsedMs: 0,
      absence: 'no dataset is open, so there is no take table to query',
      keptRate: null,
    });
  }
  /** The folder's judgements, by episode. A ledger that cannot be read leaves every verdict `none`. */
  const verdicts = new Map<number, string>();
  for (const state of ledger.verdictsFor(root)) {
    if (state.target.kind === 'episode' && state.current !== null) verdicts.set(state.target.id, state.current.value);
  }
  return readTakeTable(root, request.limit === undefined ? { verdicts } : { limit: request.limit, verdicts });
}

export function registerTakesIpc(ipcMain: IpcMain, ledger: Ledger, book: TakeQueryBook): void {
  ipcMain.handle(TAKES_TABLE, (_event, request?: { root?: string; limit?: number }): Promise<TakeTable> =>
    takeTableFor(ledger, request ?? {}),
  );
  ipcMain.handle(TAKES_CHIPS, (): readonly TakeChip[] => book.list());
  ipcMain.handle(TAKES_SAVE_CHIP, (_event, request: TakeChipRequest): TakeChip => {
    if (request === null || typeof request !== 'object') {
      throw new Error('a saved question needs a name and the query it stands for');
    }
    return book.save({ name: String(request.name ?? ''), query: request.query });
  });
  ipcMain.handle(TAKES_REMOVE_CHIP, (_event, id: unknown): readonly TakeChip[] => book.remove(String(id)));
}

/**
 * The agent's door to the take table, which is the button in the takes panel.
 *
 * The refusal names the fact that would make the read work, because a model told "no dataset is
 * open" opens one and a model told "null" asks again.
 */
export function takeTools(ledger: Ledger): readonly AgentTool[] {
  return [
    tool({
      name: 'read_take_table',
      description:
        'Read the take table of the open dataset: one row per episode with its own measurements, lengths and verdicts. Use `limit` when only the first rows matter.',
      channel: TAKES_TABLE,
      surface: 'the takes panel over an open dataset',
      properties: {
        root: { type: 'string', description: 'the dataset folder to read, absolute' },
        limit: { type: 'number', description: 'how many takes to read, newest first' },
      },
      required: ['root'],
      call: async (args) => {
        const root = String(args['root']);
        const limit = typeof args['limit'] === 'number' ? args['limit'] : undefined;
        const table = await takeTableFor(ledger, limit === undefined ? { root } : { root, limit });
        if (table.absence !== null) throw new Error(table.absence);
        return table;
      },
      unexpected: (detail) =>
        `cannot read this folder: it holds no take table (${detail}). Open a dataset first, then ask again with its folder`,
    }),
  ];
}
