import type { IpcMain } from 'electron';
import type { Launcher } from '../launch/index.ts';
import { readRigs } from '../rig/index.ts';
import { readRunSheet } from '../run-sheet/index.ts';
import { tool, type AgentTool } from '../operation/tools.ts';

/** The run sheet: the four keys one attempt carries, and every other attempt that shares each. */
export const RUN_SHEET_READ = 'kepler:run-sheet:read';

/**
 * The sheet reads the whole book rather than the takes folder alone, because the question it
 * answers is a comparison — two attempts share a policy only if the book holds both — and the rig
 * comes from each attempt's own rig file rather than from the record's columns.
 */
export function registerRunSheetIpc(ipcMain: IpcMain, launcher: Launcher, userData: string): void {
  ipcMain.handle(RUN_SHEET_READ, async (_event, id: unknown) => {
    const attemptId = String(id);
    const attempts = await launcher.list(500);
    const rigs = await readRigs(userData);
    return readRunSheet({ attempts, rigs, takesFor: (at: string) => launcher.takes(at) }, attemptId);
  });
}

/**
 * The agent's door to the run sheet, which is the five keys a run carries and who else shares them.
 * Read only: the sheet is a comparison of what the record proves, not a place to record anything.
 */
export function runSheetTools(launcher: Launcher, userData: string): readonly AgentTool[] {
  return [
    tool({
      name: 'read_run_sheet',
      description:
        'The sheet for one attempt: its policy, take set, rig, serving and protocol keys, each with every other attempt that shares it. A key the record cannot prove prints its absence.',
      channel: RUN_SHEET_READ,
      surface: 'the run sheet panel',
      properties: { attemptId: { type: 'string', description: 'the attempt id the sheet is about' } },
      required: ['attemptId'],
      call: async (args) => {
        const attemptId = String(args['attemptId']);
        const attempts = await launcher.list(500);
        const rigs = await readRigs(userData);
        return readRunSheet({ attempts, rigs, takesFor: (at: string) => launcher.takes(at) }, attemptId);
      },
      unexpected: (detail) => `cannot read a run sheet for that attempt (${detail}). The id is the one the queue lists`,
    }),
  ];
}
