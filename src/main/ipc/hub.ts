/**
 * The dataset hub's channels: the three calls a person makes before a corpus exists here.
 *
 * Named `dataset-hub` rather than `dataset`, because `dataset` is already the data layer's own group —
 * it opens a folder somebody picked and has done so since the first launch. This group is the step
 * before that one: it lists what exists on the Hub, reads one dataset's card, and brings part of it
 * home. Two groups, two names, so neither lane's pull request and the other's file ever meet.
 */
import type { IpcMain } from 'electron';
import type { HubDatasetInfo, HubFetchReport, HubPart, HubSearch } from '../../shared/hub.ts';
import { fetchHub, inspectHub, openHubDataset, searchHub, type HubOpenReading } from '../hub/index.ts';
import { forgetHubToken, hubTokenStatus, storeHubToken, type HubTokenStatus } from '../hub/token.ts';
import { tool, type AgentTool } from '../operation/tools.ts';

/** What a fetch asks for over the bridge: three scalars and two lists, so nothing is trusted as an object. */
export interface HubFetchRequestView {
  readonly id?: string;
  readonly folder?: string;
  readonly part?: readonly HubPart[];
  readonly episodes?: readonly number[];
}

export const HUB_SEARCH = 'kepler:hub:search';

export const HUB_INSPECT = 'kepler:hub:inspect';

export const HUB_FETCH = 'kepler:hub:fetch';

export const HUB_OPEN = 'kepler:hub:open';

/** The Hugging Face token's three: what is saved, save it, forget it. None of them answers with it. */
export const HUB_TOKEN_STATUS = 'kepler:hub:token-status';

export const HUB_TOKEN_SAVE = 'kepler:hub:token-save';

export const HUB_TOKEN_FORGET = 'kepler:hub:token-forget';

/**
 * The seven calls, each answered by the same function the agent's tool calls.
 *
 * The token's three are here rather than in the Kaggle group because the token is the Hub's: the
 * gated-dataset refusal says "it needs a Hub token", and a person reading that sentence in Settings
 * should find the field that answers it in the same section, not in a different credential's.
 */
export function registerHubIpc(ipcMain: IpcMain): void {
  ipcMain.handle(HUB_SEARCH, (_event, request: { query?: string; limit?: number }): Promise<HubSearch> =>
    searchHub({ query: String(request?.query ?? ''), ...(typeof request?.limit === 'number' ? { limit: request.limit } : {}) }),
  );
  ipcMain.handle(HUB_INSPECT, (_event, request: { id?: string }): Promise<HubDatasetInfo> =>
    inspectHub({ id: String(request?.id ?? '') }),
  );
  ipcMain.handle(HUB_FETCH, (_event, request: HubFetchRequestView): Promise<{ report: HubFetchReport; sentence: string }> =>
    fetchHub({
      id: String(request?.id ?? ''),
      folder: String(request?.folder ?? ''),
      ...(Array.isArray(request?.part) ? { part: request.part } : {}),
      ...(Array.isArray(request?.episodes) ? { episodes: request.episodes } : {}),
    }).then((result) => ({ report: result.report, sentence: result.sentence })),
  );
  ipcMain.handle(HUB_OPEN, (_event, request: { folder?: string }): Promise<HubOpenReading> =>
    openHubDataset(String(request?.folder ?? '')),
  );
  ipcMain.handle(HUB_TOKEN_STATUS, (): Promise<HubTokenStatus> => hubTokenStatus());
  ipcMain.handle(HUB_TOKEN_SAVE, (_event, request: { token?: string }): Promise<HubTokenStatus> =>
    storeHubToken(typeof request?.token === 'string' ? request.token : ''),
  );
  ipcMain.handle(HUB_TOKEN_FORGET, (): Promise<HubTokenStatus> => forgetHubToken());
}

/**
 * The agent's three doors onto the Hub, and the reason this group exists.
 *
 * A model asked to choose a corpus has to be able to see the list, read a card before committing
 * gigabytes to it, and fetch without a person writing a path. Each tool is the function its channel
 * calls, so what the model does is exactly what the button does.
 */
export function hubTools(): readonly AgentTool[] {
  return [
    tool({
      name: 'search_datasets',
      description:
        'Search the Hugging Face Hub for robot demonstration datasets. Each result names its licence, and a dataset with none says so, so a corpus cannot be chosen without the licence being visible. Reachable with no account and no token.',
      channel: HUB_SEARCH,
      surface: 'the dataset search field on the Collect station',
      properties: {
        query: { type: 'string', description: 'words to match, such as "so-101 pick place" or "lerobot"' },
        limit: { type: 'number', description: 'how many results, at most 100; omit for 20' },
      },
      required: ['query'],
      call: async (args) =>
        searchHub({
          query: String(args['query']),
          ...(typeof args['limit'] === 'number' ? { limit: args['limit'] } : {}),
        }),
      unexpected: (detail) =>
        `cannot reach the Hub to search (${detail}). The Hub is public and needs no key, so this is a network problem rather than an account one; try again and search a shorter query`,
    }),
    tool({
      name: 'inspect_dataset',
      description:
        'Read a Hub dataset\'s metadata — episode count, frames, fps, robot type, every feature and the size of each of its three parts — without downloading its data. Use it before fetching, because the answer is what decides whether a fetch is possible on this disk.',
      channel: HUB_INSPECT,
      surface: 'the dataset card on the Collect station, before a fetch',
      properties: {
        id: { type: 'string', description: 'the repository id, owner/name, such as lerobot/pusht' },
      },
      required: ['id'],
      call: async (args) => inspectHub({ id: String(args['id']) }),
      unexpected: (detail) =>
        `cannot read that dataset's card (${detail}). The id is owner/name, such as lerobot/pusht, and a gated dataset needs a Hub token in the key store`,
    }),
    tool({
      name: 'fetch_dataset',
      description:
        'Fetch part of a Hub dataset to a folder, verified file by file against the digests the Hub declares. Name the parts to bring (meta is a few MB, data is states and actions, videos are pixels) and, to avoid a tens-of-gigabytes download, the episodes you need; only the chunk files those episodes are stored in are fetched. A fetch resumes after a drop, and a partial one cannot be opened.',
      channel: HUB_FETCH,
      surface: 'the fetch button on the Collect station',
      properties: {
        id: { type: 'string', description: 'the repository id, owner/name' },
        folder: { type: 'string', description: 'the folder to fetch into, absolute' },
        part: { type: 'string', description: 'comma-separated parts: meta, data, videos; omit for all three' },
        episodes: { type: 'string', description: 'comma-separated episode indices to fetch instead of whole parts' },
      },
      required: ['id', 'folder'],
      call: async (args) => {
        const parts = listArg(args['part']).filter((name): name is 'meta' | 'data' | 'videos' => name === 'meta' || name === 'data' || name === 'videos');
        const episodes = listArg(args['episodes']).map((name) => Number(name)).filter((value) => Number.isInteger(value) && value >= 0);
        const result = await fetchHub({
          id: String(args['id']),
          folder: String(args['folder']),
          ...(parts.length > 0 ? { part: parts } : {}),
          ...(episodes.length > 0 ? { episodes } : {}),
        });
        return { report: result.report, selection: result.selection, sentence: result.sentence };
      },
      unexpected: (detail) =>
        `cannot fetch that dataset (${detail}). Name the repository as owner/name and a folder this machine can write; a gated dataset needs a Hub token in the key store`,
    }),
  ];
}

/** A comma-separated argument, because a tool's properties are strings and numbers and nothing else. */
function listArg(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  return value
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== '');
}
