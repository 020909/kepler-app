/**
 * The Hub, from a sentence to a corpus on disk.
 *
 * Three operations, in the order a person uses them, and each one is a single call the agent and a
 * surface both make: `searchHub` lists what exists, `inspectHub` reads one dataset's metadata without
 * its data, and `fetchHub` brings home the part of it that was asked for.
 *
 * Everything a person would be misled by is answered here rather than left to the surface:
 *
 * - A gated or private repository without a token is refused before a file is asked for, in a sentence
 *   that says what would fix it.
 * - An episode selection that names episodes the dataset does not have says so, and fetches the rest.
 * - A folder whose record says `partial` cannot be opened, because half a corpus that loads is worse
 *   than no corpus at all: the gates would run over it and report on a robot that was never there.
 */
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  HUB_PARTS,
  HUB_TOKEN_SERVICE,
  fetchLine,
  folderNameFor,
  repoRefusal,
  type HubDatasetInfo,
  type HubFetchReport,
  type HubPart,
  type HubSearch,
} from '../../shared/hub.ts';
import { readDatasetIndex, verifyDataset } from '../lerobot/index.ts';
import type { DatasetIndex, DatasetVerifyResult } from '../../shared/lerobot.ts';
import { describeSecret, readSecret } from '../keychain/index.ts';
import { createHubClient, inspectDataset, listFiles, redact, resolveUrl, searchDatasets, type HubClient } from './client.ts';
import { fetchFiles, readHubRecordFile, type RangeRead } from './download.ts';
import { entriesFor, metadataEntries, narrowTo, selectEpisodes, type EpisodeSelection } from './plan.ts';
import { readHubRecord } from '../../shared/hub.ts';

/**
 * The Hub token, when this machine has one.
 *
 * It lives where the model key lives — the login keychain, through the one keychain module this build
 * has — so a person who has already been asked for a secret is not asked again for a different one in
 * a different place. Its absence is the normal case and is not an error: every public dataset on the
 * Hub is reachable without it.
 */
export async function readHubToken(): Promise<string | null> {
  const owner = await describeSecret(HUB_TOKEN_SERVICE).catch(() => null);
  if (owner === null) return null;
  const token = await readSecret(HUB_TOKEN_SERVICE, { account: owner.account }).catch(() => null);
  return token === null || token.trim() === '' ? null : token.trim();
}

export interface HubOptions {
  /** A test's local server, or a person's own mirror. Defaults to the Hub. */
  readonly endpoint?: string;
  readonly transport?: import('./client.ts').HubTransport;
  readonly read?: RangeRead;
  readonly token?: string | null;
  /** False to skip the key store, which is what a test does so it never reads a real secret. */
  readonly useStore?: boolean;
  readonly signal?: AbortSignal;
}

async function clientFor(options: HubOptions): Promise<HubClient> {
  const token = options.token !== undefined ? options.token : options.useStore === false ? null : await readHubToken();
  const client = createHubClient({
    ...(options.endpoint === undefined ? {} : { endpoint: options.endpoint }),
    ...(options.transport === undefined ? {} : { transport: options.transport }),
    token,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });
  return client;
}

export interface SearchRequest {
  readonly query: string;
  readonly limit?: number;
}

/** What exists, with a licence on every card that declares one. */
export async function searchHub(request: SearchRequest, options: HubOptions = {}): Promise<HubSearch> {
  const client = await clientFor(options);
  return searchDatasets({ query: request.query, client, ...(request.limit === undefined ? {} : { limit: request.limit }) });
}

export interface InspectRequest {
  readonly id: string;
}

/** One dataset's metadata, read without its data. */
export async function inspectHub(request: InspectRequest, options: HubOptions = {}): Promise<HubDatasetInfo> {
  const client = await clientFor(options);
  return inspectDataset(client, request.id);
}

export interface FetchRequest {
  readonly id: string;
  /** Where the dataset lands. A folder is made if it is not there, and a dataset is one folder. */
  readonly folder: string;
  readonly part?: readonly HubPart[];
  readonly episodes?: readonly number[];
}

export interface FetchResult {
  readonly report: HubFetchReport;
  /** What the episode selection found, when one was asked for. Null for a whole-part fetch. */
  readonly selection: EpisodeSelection | null;
  readonly sentence: string;
}

/** The parts a request asked for, defaulting to all three, in the canonical order. */
function partsOf(request: FetchRequest): HubPart[] {
  const asked = new Set(request.part ?? HUB_PARTS);
  return HUB_PARTS.filter((part) => asked.has(part));
}

/**
 * Bring home the part of a dataset that was asked for.
 *
 * The metadata is fetched first because the episode table decides what the rest of the fetch is: with
 * an episode selection the second pass names only the chunks and videos those episodes are stored in,
 * and with none it names every file of every part chosen. Either way the manifest is complete before
 * the files that matter are asked for, and one record describes the result.
 */
export async function fetchHub(request: FetchRequest, options: HubOptions = {}): Promise<FetchResult> {
  const refused = repoRefusal(request.id);
  if (refused !== null) throw new Error(`cannot fetch ${request.id}: ${refused}`);
  const client = await clientFor(options);
  const folder = path.resolve(request.folder);
  await mkdir(folder, { recursive: true });

  const listed = await listFiles(client, request.id);
  const revision = listed.revision.sha ?? 'main';
  const parts = partsOf(request);
  const url = (file: string): string => resolveUrl(client, request.id, revision, file);

  if (request.episodes === undefined || request.episodes.length === 0) {
    const entries = entriesFor(listed.files, parts);
    const report = await fetchFiles({
      folder,
      id: request.id,
      revision: listed.revision.sha,
      parts,
      entries,
      url,
      ...(options.read === undefined ? {} : { read: options.read }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    return { report, selection: null, sentence: fetchLine(report) };
  }

  /** The metadata, without a record: a table of contents is not a corpus. */
  await fetchFiles({
    folder,
    id: request.id,
    revision: listed.revision.sha,
    parts: ['meta'],
    entries: metadataEntries(listed.files),
    url,
    commit: false,
    ...(options.read === undefined ? {} : { read: options.read }),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });

  const selection = await selectEpisodes(folder, request.episodes);
  const wanted = new Set<HubPart>(parts);
  const episodePaths = selection.paths.filter((file) => {
    const part = file.startsWith('videos/') ? 'videos' : file.startsWith('data/') ? 'data' : 'meta';
    return wanted.has(part);
  });
  const narrowed = narrowTo(listed.files, episodePaths);
  const merged = new Map<string, ReturnType<typeof metadataEntries>[number]>();
  for (const entry of [...metadataEntries(listed.files), ...narrowed.entries]) merged.set(entry.path, entry);
  const report = await fetchFiles({
    folder,
    id: request.id,
    revision: listed.revision.sha,
    parts,
    entries: [...merged.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
    url,
    ...(options.read === undefined ? {} : { read: options.read }),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });
  return { report, selection, sentence: fetchLine(report) };
}

/** What a fetched folder can be opened as. */
export type HubOpenReading =
  | { readonly ok: true; readonly index: DatasetIndex; readonly verify: DatasetVerifyResult }
  | { readonly ok: false; readonly reason: string };

/**
 * Open a fetched dataset, which is the only test of a fetch that matters.
 *
 * A folder with no record is refused rather than scanned, and a folder whose record says `partial` is
 * refused with the sentence naming the first file that did not arrive. Both refusals exist because the
 * alternative — opening whatever happens to be there — makes the manifest decorative, and a corpus
 * opened short reads exactly like a corpus that is whole.
 */
export async function openHubDataset(folder: string): Promise<HubOpenReading> {
  const root = path.resolve(folder);
  const text = await readHubRecordFile(root);
  if (text === null) {
    return {
      ok: false,
      reason: `${root} holds no hub.json, so nothing here can be shown to be one whole fetched dataset`,
    };
  }
  const record = readHubRecord(text);
  if (record === null) return { ok: false, reason: `${path.join(root, 'hub.json')} is not a fetch record this build can read` };
  if (record.state !== 'complete') {
    const first = record.refusals[0];
    return {
      ok: false,
      reason: `this dataset cannot be opened: it was fetched as ${record.entries.filter((entry) => entry.present).length} of ${record.entries.length} files${first === undefined ? '' : `, and ${first.sentence}`}`,
    };
  }
  /**
   * A complete fetch of the data alone is complete and is not a corpus: the metadata is what says how
   * the rows are episodes. It is refused by name here rather than by the reader's own error, because
   * "no meta/info.json" is the wrong sentence for a folder that was asked not to have one.
   */
  if (!record.parts.includes('meta')) {
    return {
      ok: false,
      reason: `this dataset cannot be opened: it was fetched without its metadata (${record.parts.join(', ') || 'nothing'}), and meta/info.json is what makes rows into episodes. Fetch it again with the meta part`,
    };
  }
  try {
    const index = await readDatasetIndex(root);
    const verify = await verifyDataset(root);
    return { ok: true, index, verify };
  } catch (error) {
    return { ok: false, reason: `this dataset cannot be opened: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** The folder a dataset lands in under a parent, named for the id so two owners' corpora cannot merge. */
export function folderFor(parent: string, id: string): string {
  return path.join(path.resolve(parent), folderNameFor(id));
}

/** The record a folder holds, for a surface that wants to show what arrived before opening it. */
export async function readFetch(folder: string): Promise<string | null> {
  const text = await readFile(path.join(folder, 'hub.json'), 'utf8').catch(() => null);
  return text === null ? null : redact(text, null);
}
