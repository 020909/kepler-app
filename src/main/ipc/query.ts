import type { IpcMain } from 'electron';
import { scoreQuery, type ScoreRequest } from '../query/index.ts';

/** The discriminating query, scored over a folder's own record. */
export const QUERY_SCORE = 'kepler:query:score';

export function registerQueryIpc(ipcMain: IpcMain): void {
  ipcMain.handle(QUERY_SCORE, (_event, request: ScoreRequest) => scoreQuery(request));
}
