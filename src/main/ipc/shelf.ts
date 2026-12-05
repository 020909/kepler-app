import type { IpcMain } from 'electron';
import type { ShelfReport } from '../../shared/shelf.ts';
import { readShelf } from '../shelf/index.ts';
import { tool, type AgentTool } from '../operation/tools.ts';

/** The shelf: what a run left on disk, and what each checkpoint can do. */
export const SHELF_READ = 'kepler:shelf:read';
export const SHELF_ACT = 'kepler:shelf:act';

/**
 * Beta pre-launch: the shelf's export and delete did nothing ("not wired in this build"). Export
 * shows the checkpoint in Finder; delete moves it to the Trash (recoverable). Either acts only on a
 * cell the shelf itself lists for that run folder, so a renderer cannot name any other path.
 */
export async function shelfAct(
  request: { attemptRoot?: unknown; cell?: unknown; action?: unknown },
  os: { readonly reveal: (file: string) => void; readonly trash: (file: string) => Promise<void> },
): Promise<{ readonly ok: boolean; readonly sentence: string }> {
  const action = request.action;
  if (action !== 'export' && action !== 'delete') return { ok: false, sentence: 'only export and delete are done here' };
  const report = await readShelf(String(request.attemptRoot ?? ''), {});
  const cell = report.cells.find((one) => one.path === request.cell);
  if (cell === undefined) return { ok: false, sentence: 'that checkpoint is not on this run\'s shelf' };
  if (action === 'export') {
    os.reveal(cell.path);
    return { ok: true, sentence: `shown in Finder: ${cell.name}` };
  }
  await os.trash(cell.path);
  return { ok: true, sentence: `moved ${cell.name} to the Trash; put it back from there if needed` };
}

/**
 * Read only, and answered by name: the shelf a person wants to see is often the one belonging to a
 * run that has been moved or deleted, and "there is nothing there" is an answer they act on.
 */
export function registerShelfIpc(ipcMain: IpcMain, os?: { readonly reveal: (file: string) => void; readonly trash: (file: string) => Promise<void> }): void {
  if (os !== undefined) ipcMain.handle(SHELF_ACT, (_event, request?: { attemptRoot?: unknown; cell?: unknown; action?: unknown }) => shelfAct(request ?? {}, os));
  ipcMain.handle(SHELF_READ, (_event, request?: { attemptRoot?: string; budgetBytes?: number }): Promise<ShelfReport> => {
    const budget = request?.budgetBytes === undefined ? {} : { budgetBytes: request.budgetBytes };
    return readShelf(String(request?.attemptRoot ?? ''), budget);
  });
}

/**
 * The agent's door to the checkpoint shelf (2.10), which is the cell list on the Train station.
 *
 * A cell that cannot resume says which file it is missing; the tool passes that through rather than
 * summarising it, because the sentence is what tells a model to stop asking for a resume.
 */
export function shelfTools(): readonly AgentTool[] {
  return [
    tool({
      name: 'read_checkpoints',
      description:
        'Read a run\'s checkpoint shelf: one cell per checkpoint with its step, bytes, parameter count, the metric at that step, and whether it can resume. `last` is a link, not a second cell.',
      channel: SHELF_READ,
      surface: 'the checkpoint shelf on the Train station',
      properties: {
        attemptRoot: { type: 'string', description: 'the run output folder holding checkpoints/, absolute' },
        budgetBytes: { type: 'number', description: 'the byte budget to measure the shelf against' },
      },
      required: ['attemptRoot'],
      call: async (args) => {
        const budgetBytes = typeof args['budgetBytes'] === 'number' ? args['budgetBytes'] : undefined;
        return readShelf(String(args['attemptRoot']), budgetBytes === undefined ? {} : { budgetBytes });
      },
      unexpected: (detail) =>
        `cannot read a shelf at that path: it holds no checkpoints/ folder (${detail}). Name the run output folder, not the checkpoint inside it`,
    }),
  ];
}
