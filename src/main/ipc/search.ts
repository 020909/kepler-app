import type { IndexAnswer, RigLine } from '../../shared/search.ts';
import { searchAttempts, type IndexRequest, type IndexSources } from '../search/service.ts';
import type { IpcMain } from 'electron';

export const INDEX_SEARCH = 'kepler:index:search';

export function registerSearchIpc(ipcMain: IpcMain, sources: IndexSources): void {
  ipcMain.handle(INDEX_SEARCH, async (_event, request?: IndexRequest): Promise<IndexAnswer & { readonly rigs: readonly RigLine[]; readonly written: number }> =>
    searchAttempts(sources, request ?? {}),
  );
}
