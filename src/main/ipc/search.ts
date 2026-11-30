import type { IndexAnswer, RigLine } from '../../shared/search.ts';
import { searchAttempts, type IndexRequest, type IndexSources } from '../search/service.ts';
import type { IpcMain } from 'electron';
import { tool, type AgentTool } from '../operation/tools.ts';

export const INDEX_SEARCH = 'kepler:index:search';

export function registerSearchIpc(ipcMain: IpcMain, sources: IndexSources): void {
  ipcMain.handle(INDEX_SEARCH, async (_event, request?: IndexRequest): Promise<IndexAnswer & { readonly rigs: readonly RigLine[]; readonly written: number }> =>
    searchAttempts(sources, request ?? {}),
  );
}

/**
 * The agent's door to the attempt index (D1), which is `Cmd Shift F`.
 *
 * The drawer ranks by three named signals and prints the reason on each row; the tool returns the
 * same rows, so a model that reports a match reports the reason a person would read.
 */
export function searchTools(sources: IndexSources): readonly AgentTool[] {
  return [
    tool({
      name: 'search_attempts',
      description:
        'Search every attempt this profile has recorded, by free text over its defect vocabulary and record. Each row carries the reason it matched.',
      channel: INDEX_SEARCH,
      surface: 'Cmd Shift F, the attempt index drawer',
      properties: {
        query: { type: 'string', description: 'the words to search for' },
        root: { type: 'string', description: 'the lab folder to read alongside the book, absolute' },
        limit: { type: 'number', description: 'the most rows to return' },
      },
      required: ['query'],
      call: async (args) =>
        searchAttempts(sources, {
          text: String(args['query']),
          ...(typeof args['root'] === 'string' ? { root: args['root'] } : {}),
          ...(typeof args['limit'] === 'number' ? { limit: args['limit'] } : {}),
        }),
      unexpected: (detail) => `cannot search the attempt index (${detail}). The index needs words to search for`,
    }),
  ];
}
