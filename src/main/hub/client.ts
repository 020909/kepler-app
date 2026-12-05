/**
 * The Hub client: three reads and one door, all of them anonymous by default.
 *
 * The Hugging Face Hub serves public datasets to an unauthenticated `GET`, and every dataset this
 * product's first user wants is public. So the no-token path is the default rather than a fallback:
 * a person who has never made an account can list the Hub and inspect a dataset, and a token is
 * something they add only when they are reaching a gated or private repository.
 *
 * A token, when there is one, is read from the operating system's key store through the same module
 * the model key uses (`src/main/keychain/index.ts`) and never appears in an answer, a record, a log
 * line or an error message. `redact` is applied to everything the Hub says before it is shown,
 * because a service that echoes a request is a service that can echo a credential.
 *
 * The transport is injected so a test can drive the whole client against a local server, and so the
 * bytes each call reads are countable — which is what "inspect downloads no data" is proven with.
 */
import { isModelId, isRevision, type HubModelCard, type ModelInspection, type PolicyFeature } from '../../shared/model-test.ts';
import type { HubCard, HubDatasetInfo, HubFeature, HubFile } from '../../shared/hub.ts';
import { HUB_ENDPOINT, partOf, repoRefusal } from '../../shared/hub.ts';

/** One answer from the Hub: the status, the headers it matters for, and the bytes it cost. */
export interface HubAnswer {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Uint8Array;
  /** The bytes this call read off the wire, which is the number an inspection reports. */
  readonly bytesRead: number;
}

export interface HubRequest {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
}

/** The one thing this module cannot do without. Everything else here is arithmetic over its answers. */
export type HubTransport = (request: HubRequest) => Promise<HubAnswer>;

/**
 * `fetch`, with the body read whole and the bytes counted.
 *
 * A Hub answer is JSON of a few kilobytes or a metadata file of two, so buffering it is honest; the
 * file fetches that are not buffered go through `download.ts`, which streams into a `.part` file.
 */
export const nodeTransport: HubTransport = async (request) => {
  const answer = await fetch(request.url, {
    headers: request.headers,
    redirect: 'follow',
    ...(request.signal === undefined ? {} : { signal: request.signal }),
  });
  const buffer = new Uint8Array(await answer.arrayBuffer());
  const headers: Record<string, string> = {};
  answer.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  return { status: answer.status, headers, body: buffer, bytesRead: buffer.byteLength };
};

export interface HubClientOptions {
  readonly endpoint?: string;
  readonly transport?: HubTransport;
  /** The token, when there is one. Absent is the normal case and is not an error. */
  readonly token?: string | null;
  readonly signal?: AbortSignal;
}

/** What a client is: the endpoint it talks to and the credential it may carry. */
export interface HubClient {
  readonly endpoint: string;
  get(url: string, accept?: string): Promise<HubAnswer>;
  /** A Hub path joined to the endpoint, so every call in this module builds its URL the same way. */
  url(path: string): string;
  hasToken: boolean;
  /** The credential stripped out of anything the Hub echoes back, which everything shown goes through. */
  redact(text: string): string;
}

export function createHubClient(options: HubClientOptions = {}): HubClient {
  const endpoint = (options.endpoint ?? HUB_ENDPOINT).replace(/\/+$/, '');
  const transport = options.transport ?? nodeTransport;
  const token = options.token === undefined || options.token === null || options.token.trim() === '' ? null : options.token.trim();
  return {
    endpoint,
    hasToken: token !== null,
    url: (path: string) => `${endpoint}${path.startsWith('/') ? '' : '/'}${path}`,
    redact: (text: string) => redact(text, token),
    get: async (url, accept) => {
      const headers: Record<string, string> = { accept: accept ?? 'application/json', 'user-agent': 'kepler-hub-client' };
      /** The token rides in this one header, built here, and goes nowhere else. */
      if (token !== null) headers['authorization'] = `Bearer ${token}`;
      try {
        return await transport({
          url,
          headers,
          ...(options.signal === undefined ? {} : { signal: options.signal }),
        });
      } catch (error) {
        throw new HubUnreachable(error instanceof Error ? error.message : String(error));
      }
    },
  };
}

/** The Hub did not answer at all, which is different from answering with a refusal. */
export class HubUnreachable extends Error {
  constructor(detail: string) {
    super(`the Hub did not answer (${detail})`);
    this.name = 'HubUnreachable';
  }
}

/** Strip the credential out of anything a service or an error may have echoed. */
export function redact(text: string, token: string | null | undefined): string {
  if (token === null || token === undefined || token.trim() === '') return text;
  return text.split(token.trim()).join('[redacted]');
}

function decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

/** What the Hub says when it refuses, in its own words, or the status when it says nothing. */
function hubComplaint(answer: HubAnswer): string {
  const text = decode(answer.body).trim();
  if (text !== '') {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const message = parsed['error'] ?? parsed['message'];
      if (typeof message === 'string' && message.trim() !== '') return message.trim();
    } catch {
      /** Not JSON: the first line of what it said is still more useful than the number. */
      return text.split('\n')[0]!.slice(0, 200);
    }
  }
  return `the Hub answered ${String(answer.status)}`;
}

interface RawCard {
  id?: unknown;
  author?: unknown;
  gated?: unknown;
  private?: unknown;
  downloads?: unknown;
  likes?: unknown;
  lastModified?: unknown;
  cardData?: unknown;
  tags?: unknown;
}

/**
 * The licence a card declares, from the one place the Hub keeps it.
 *
 * A card's licence is in `cardData.license` when the author filled the card in, and in a
 * `license:<spdx>` tag when they only tagged it. Only an explicit declaration counts: inferring one
 * from the author or from a sibling dataset is how a corpus ships under a licence nobody checked. A
 * gated dataset says so in the same field, because "gated" is a condition on use and belongs beside
 * the licence rather than in a footnote.
 */
export function licenceOf(card: RawCard): string | null {
  const data = card.cardData;
  if (data !== null && typeof data === 'object') {
    const declared = (data as Record<string, unknown>)['license'];
    if (typeof declared === 'string' && declared.trim() !== '') return declared.trim();
    if (Array.isArray(declared)) {
      const names = declared.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '');
      if (names.length > 0) return names.map((name) => name.trim()).join(', ');
    }
  }
  const tags = Array.isArray(card.tags) ? card.tags : [];
  for (const tag of tags) {
    if (typeof tag !== 'string') continue;
    const match = /^license:(.+)$/.exec(tag);
    if (match !== null && match[1] !== undefined && match[1].trim() !== '') return match[1].trim();
  }
  return null;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A card, from the Hub's own object. Anything missing is null rather than a plausible default. */
export function cardFrom(raw: unknown): HubCard | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const card = raw as RawCard;
  const id = card.id;
  if (typeof id !== 'string' || id.trim() === '') return null;
  const gated = card.gated;
  return {
    id: id.trim(),
    author: typeof card.author === 'string' && card.author.trim() !== '' ? card.author.trim() : null,
    licence: licenceOf(card),
    gated: gated === true || (typeof gated === 'string' && gated !== 'false'),
    downloads: numberOr(card.downloads, 0),
    likes: numberOr(card.likes, 0),
    lastModified: typeof card.lastModified === 'string' ? card.lastModified : null,
  };
}

export interface SearchOptions {
  readonly query: string;
  readonly limit?: number;
  readonly client: HubClient;
}

/**
 * A search over the Hub's dataset list.
 *
 * `full=true` is what makes the answer carry `cardData`, and the licence with it: the short form of
 * this endpoint returns ids with no licence at all, which is a list a person cannot choose from.
 * `filter=library:lerobot` narrows to the format this build reads; the caller decides whether to
 * narrow, so "search the whole Hub" stays possible.
 */
export async function searchDatasets(options: SearchOptions): Promise<import('../../shared/hub.ts').HubSearch> {
  const limit = Math.max(1, Math.min(100, Math.trunc(options.limit ?? 20)));
  const query = options.query.trim();
  const parameters = new URLSearchParams({ search: query, limit: String(limit), full: 'true', sort: 'downloads', direction: '-1' });
  const answer = await options.client.get(options.client.url(`/api/datasets?${parameters.toString()}`));
  if (answer.status !== 200) {
    return {
      query,
      results: [],
      licensed: 0,
      refusal: options.client.redact(`the Hub would not search (${String(answer.status)}): ${hubComplaint(answer)}`),
      bytesRead: answer.bytesRead,
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decode(answer.body)) as unknown;
  } catch (error) {
    return {
      query,
      results: [],
      licensed: 0,
      refusal: `the Hub's answer to "${query}" was not JSON (${error instanceof Error ? error.message : String(error)})`,
      bytesRead: answer.bytesRead,
    };
  }
  if (!Array.isArray(parsed)) {
    return { query, results: [], licensed: 0, refusal: 'the Hub answered with something that is not a list of datasets', bytesRead: answer.bytesRead };
  }
  const results: HubCard[] = [];
  for (const raw of parsed) {
    const card = cardFrom(raw);
    if (card !== null) results.push(card);
  }
  return {
    query,
    results,
    licensed: results.filter((card) => card.licence !== null).length,
    refusal: null,
    bytesRead: answer.bytesRead,
  };
}

/** A path inside the tree API's page, so a listing of a folder larger than one page still completes. */
function nextPage(link: string | undefined): string | null {
  if (link === undefined) return null;
  for (const part of link.split(',')) {
    const match = /<([^>]+)>\s*;\s*rel="?next"?/.exec(part);
    if (match !== null && match[1] !== undefined) return match[1];
  }
  return null;
}

interface RawTreeEntry {
  type?: unknown;
  size?: unknown;
  path?: unknown;
  lfs?: unknown;
  oid?: unknown;
}

/**
 * A dataset's whole tree, as files with their declared length and digest.
 *
 * `recursive=true` in one paginated walk rather than a call per folder: LeRobot v3 packs many episodes
 * into one parquet file, so even the 95.7k-episode DROID repository lists 993 entries — 336 KB, which
 * is what an inspection spends on knowing what it is inspecting.
 *
 * The Hub declares a sha256 for everything it stores as LFS content — every parquet file and every
 * video — and only a git object id for a small file. This build verifies the sha256 where it exists
 * and the length where it does not, and says which, because a digest that was invented is worse than
 * a length that is honest.
 */
export async function listTree(client: HubClient, id: string, revision: string): Promise<{ files: HubFile[]; bytesRead: number }> {
  const files: HubFile[] = [];
  let bytesRead = 0;
  let page: string | null = client.url(`/api/datasets/${id}/tree/${encodeURIComponent(revision)}?recursive=true`);
  const seen = new Set<string>();
  while (page !== null && !seen.has(page)) {
    seen.add(page);
    const answer = await client.get(page);
    bytesRead += answer.bytesRead;
    if (answer.status !== 200) throw new HubUnreachable(client.redact(hubComplaint(answer)));
    let parsed: unknown;
    try {
      parsed = JSON.parse(decode(answer.body)) as unknown;
    } catch {
      throw new HubUnreachable(`${id}'s file listing was not JSON`);
    }
    if (!Array.isArray(parsed)) throw new HubUnreachable(`${id}'s file listing was not a list`);
    for (const raw of parsed) {
      const entry = raw as RawTreeEntry;
      if (entry.type !== 'file') continue;
      const path = entry.path;
      if (typeof path !== 'string') continue;
      const bytes = typeof entry.size === 'number' && Number.isFinite(entry.size) ? entry.size : null;
      if (bytes === null) continue;
      const lfs = entry.lfs;
      const declared =
        lfs !== null && typeof lfs === 'object' && typeof (lfs as Record<string, unknown>)['oid'] === 'string'
          ? String((lfs as Record<string, unknown>)['oid'])
          : null;
      files.push({
        path,
        bytes,
        digest: declared !== null && /^[0-9a-f]{64}$/.test(declared) ? `sha256:${declared}` : null,
        part: partOf(path),
      });
    }
    page = nextPage(answer.headers['link']);
  }
  return { files: files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)), bytesRead };
}

/** The revision a repository resolves to, and what the root listing needs to be asked for. */
export interface HubRevision {
  readonly sha: string | null;
  readonly storageBytes: number | null;
  readonly gated: boolean;
  readonly private: boolean;
  readonly licence: string | null;
}

export async function readRevision(client: HubClient, id: string): Promise<HubRevision> {
  const answer = await client.get(client.url(`/api/datasets/${id}`));
  if (answer.status === 404) throw new HubUnreachable(`there is no dataset ${id} on the Hub`);
  if (answer.status !== 200) throw new HubUnreachable(client.redact(hubComplaint(answer)));
  let parsed: unknown;
  try {
    parsed = JSON.parse(decode(answer.body)) as unknown;
  } catch {
    throw new HubUnreachable(`${id}'s card was not JSON`);
  }
  const record = (parsed ?? {}) as Record<string, unknown>;
  return {
    sha: typeof record['sha'] === 'string' ? record['sha'] : null,
    storageBytes: typeof record['usedStorage'] === 'number' ? record['usedStorage'] : null,
    gated: record['gated'] === true || (typeof record['gated'] === 'string' && record['gated'] !== 'false'),
    private: record['private'] === true,
    licence: licenceOf(record as RawCard),
  };
}

/**
 * Every file a dataset holds, with the lengths and digests the Hub declares, pinned to one revision.
 *
 * A gated dataset this client has no token for is named as such before a single file is fetched,
 * because the alternative is a 401 halfway through a fetch that reads as a network fault.
 */
export async function listFiles(
  client: HubClient,
  id: string,
): Promise<{ files: HubFile[]; revision: HubRevision; bytesRead: number }> {
  const revision = await readRevision(client, id);
  return listFilesAt(client, id, revision);
}

/** The listing itself, once the revision is known, so an inspection reads a dataset's card once. */
async function listFilesAt(
  client: HubClient,
  id: string,
  revision: HubRevision,
): Promise<{ files: HubFile[]; revision: HubRevision; bytesRead: number }> {
  const refused = repoRefusal(id);
  if (refused !== null) throw new HubUnreachable(`cannot fetch ${id}: ${refused}`);
  if ((revision.gated || revision.private) && !client.hasToken) {
    throw new HubUnreachable(
      `${id} is ${revision.gated ? 'gated' : 'private'}, so it needs a Hub token; everything else on the Hub is reachable without one`,
    );
  }
  const listed = await listTree(client, id, revision.sha ?? 'main');
  return { files: listed.files, revision, bytesRead: listed.bytesRead };
}

/** The URL a file is fetched from. `<revision>` is pinned so a listing and its fetch see one commit. */
export function resolveUrl(client: HubClient, id: string, revision: string, path: string): string {
  return client.url(`/datasets/${id}/resolve/${encodeURIComponent(revision)}/${path.split('/').map(encodeURIComponent).join('/')}`);
}

/** `meta/info.json`, parsed into the fields a person is choosing between. */
export function featuresFrom(raw: unknown): HubFeature[] {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const features: HubFeature[] = [];
  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === null || typeof value !== 'object') continue;
    const feature = value as Record<string, unknown>;
    const shape = Array.isArray(feature['shape']) ? feature['shape'].filter((entry): entry is number => typeof entry === 'number') : [];
    const names = Array.isArray(feature['names'])
      ? (feature['names'] as unknown[]).flat().filter((entry): entry is string => typeof entry === 'string')
      : [];
    features.push({
      name,
      dtype: typeof feature['dtype'] === 'string' ? feature['dtype'] : 'unknown',
      shape,
      names: names.length > 0 ? names : null,
      video: feature['dtype'] === 'video',
    });
  }
  return features;
}

function intOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * A dataset's card: the metadata it declares, the sizes of its three parts, and what reading it cost.
 *
 * Nothing here downloads a data file. The `meta/info.json` is a few kilobytes, the tree listing is
 * metadata the Hub publishes about itself, and the storage figure is the Hub's own. A test asserts
 * the byte count against the dataset's size rather than against a comment.
 */
export async function inspectDataset(client: HubClient, id: string): Promise<HubDatasetInfo> {
  const refused = repoRefusal(id);
  if (refused !== null) throw new HubUnreachable(`cannot inspect ${id}: ${refused}`);
  const revision = await readRevision(client, id);
  if ((revision.gated || revision.private) && !client.hasToken) {
    throw new HubUnreachable(
      `${id} is ${revision.gated ? 'gated' : 'private'}, so it needs a Hub token; everything else on the Hub is reachable without one`,
    );
  }
  const reference = revision.sha ?? 'main';
  const notes: string[] = [];
  let bytesRead = 0;

  const infoAnswer = await client.get(resolveUrl(client, id, reference, 'meta/info.json'));
  bytesRead += infoAnswer.bytesRead;
  let info: Record<string, unknown> | null = null;
  if (infoAnswer.status === 200) {
    try {
      const parsed = JSON.parse(decode(infoAnswer.body)) as unknown;
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) info = parsed as Record<string, unknown>;
    } catch {
      notes.push('meta/info.json is not JSON, so this dataset declares no schema this build can read');
    }
  } else {
    notes.push(`there is no meta/info.json at ${reference.slice(0, 7)}, so ${id} is not a LeRobot dataset`);
  }

  const listed = await listFilesAt(client, id, revision);
  bytesRead += listed.bytesRead;
  const parts = {
    meta: { files: 0, bytes: 0 },
    data: { files: 0, bytes: 0 },
    videos: { files: 0, bytes: 0 },
  };
  for (const file of listed.files) {
    if (file.part === 'other') continue;
    parts[file.part].files += 1;
    parts[file.part].bytes += file.bytes;
  }
  if (parts.meta.files === 0) notes.push('no meta/ folder is listed, so there is nothing to open this as a dataset with');

  const features = info === null ? [] : featuresFrom(info['features']);
  const codebase = info === null ? null : String(info['codebase_version'] ?? '') || null;
  if (codebase !== null && codebase.startsWith('v2')) {
    notes.push(`this dataset is LeRobot ${codebase}: Kepler opens it with its episodes, quality ranking, joint plots and videos; choosing episodes before download and reference sets need v3`);
  } else if (codebase !== null && !codebase.startsWith('v3')) {
    notes.push(`this dataset declares codebase_version ${codebase}, which Kepler does not read`);
  }
  if (info !== null && features.length === 0) notes.push('info.json declares no features, so the corpus has no schema to check against');
  const videos = features.filter((feature) => feature.video).map((feature) => feature.name);
  if (videos.length > 0 && parts.videos.files === 0) notes.push(`info.json declares ${videos.length} camera${videos.length === 1 ? '' : 's'} and the repository holds no video`);

  return {
    id,
    revision: revision.sha,
    licence: revision.licence,
    gated: revision.gated,
    private: revision.private,
    robotType: info === null ? null : typeof info['robot_type'] === 'string' ? info['robot_type'] : null,
    codebaseVersion: codebase,
    totalEpisodes: info === null ? null : intOrNull(info['total_episodes']),
    totalFrames: info === null ? null : intOrNull(info['total_frames']),
    fps: info === null ? null : intOrNull(info['fps']),
    totalTasks: info === null ? null : intOrNull(info['total_tasks']),
    features,
    parts,
    storageBytes: revision.storageBytes,
    bytesRead,
    notes,
  };
}

// Models (K31) -------------------------------------------------------------------------------

/**
 * A search over the Hub's models that LeRobot can load.
 *
 * `lerobot` is the Hub's own tag for a policy pushed by LeRobot, which is what `lerobot-eval`
 * can run; `full=true` carries the licence. Sorted by downloads, because the model a person is most
 * likely to mean is the one most people use.
 */
export async function searchModels(options: SearchOptions): Promise<{ results: HubModelCard[]; refusal: string | null }> {
  const limit = Math.max(1, Math.min(100, Math.trunc(options.limit ?? 20)));
  const parameters = new URLSearchParams({
    search: options.query.trim(),
    /** `filter=lerobot` is the tag LeRobot pushes; the Hub's `library=` parameter is ignored here (checked 4 Dec 2026). */
    filter: 'lerobot',
    limit: String(limit),
    full: 'true',
    sort: 'downloads',
    direction: '-1',
  });
  const answer = await options.client.get(options.client.url(`/api/models?${parameters.toString()}`));
  if (answer.status !== 200) {
    return { results: [], refusal: options.client.redact(`the Hub would not search models (${String(answer.status)}): ${hubComplaint(answer)}`) };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decode(answer.body)) as unknown;
  } catch {
    return { results: [], refusal: "the Hub's answer to a model search was not JSON" };
  }
  if (!Array.isArray(parsed)) return { results: [], refusal: 'the Hub answered a model search with something that is not a list' };
  const results: HubModelCard[] = [];
  for (const raw of parsed) {
    const card = cardFrom(raw);
    if (card === null) continue;
    results.push({ id: card.id, licence: card.licence, gated: card.gated, downloads: card.downloads, lastModified: card.lastModified });
  }
  return { results, refusal: null };
}

/** LeRobot's `config.json` features, as a list; anything not shaped like one is skipped. */
export function policyFeaturesFrom(raw: unknown): PolicyFeature[] {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const features: PolicyFeature[] = [];
  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === null || typeof value !== 'object') continue;
    const record = value as Record<string, unknown>;
    const shape = Array.isArray(record['shape']) ? record['shape'].filter((entry): entry is number => typeof entry === 'number') : [];
    features.push({ name, kind: typeof record['type'] === 'string' ? record['type'] : 'UNKNOWN', shape });
  }
  return features;
}

/**
 * A model's card and `config.json`, read at one commit.
 *
 * The card says who may download it (gated, private), under what licence, and how heavy its weights
 * are; the config says what the policy reads and writes. A gated model's config is still asked for
 * with whatever token the client holds, and a refusal is recorded as the reason rather than thrown,
 * because "gated" is an answer the compatibility check turns into a sentence.
 */
export async function inspectModel(client: HubClient, id: string, revision: string | null): Promise<ModelInspection> {
  /** The id and commit become a URL path, so nothing but the Hub's own shapes gets that far. */
  if (!isModelId(id)) throw new HubUnreachable(`"${id}" is not a Hugging Face model id (owner/name)`);
  if (revision !== null && !isRevision(revision)) throw new HubUnreachable(`"${revision}" is not a Hub commit`);
  const where = revision === null ? `/api/models/${id}?blobs=true` : `/api/models/${id}/revision/${encodeURIComponent(revision)}?blobs=true`;
  const answer = await client.get(client.url(where));
  if (answer.status === 404) throw new HubUnreachable(`there is no model ${id} on the Hub`);
  if (answer.status === 401 || answer.status === 403) {
    throw new HubUnreachable(`${id} is private or gated and this Hub token cannot read it`);
  }
  if (answer.status !== 200) throw new HubUnreachable(client.redact(hubComplaint(answer)));
  let card: Record<string, unknown>;
  try {
    card = (JSON.parse(decode(answer.body)) ?? {}) as Record<string, unknown>;
  } catch {
    throw new HubUnreachable(`${id}'s card was not JSON`);
  }
  const sha = typeof card['sha'] === 'string' ? card['sha'] : null;
  if (sha === null) throw new HubUnreachable(`the Hub did not say which commit ${id} is at`);
  const siblings = Array.isArray(card['siblings']) ? (card['siblings'] as Record<string, unknown>[]) : [];
  const weightBytes = siblings
    .filter((entry) => typeof entry['rfilename'] === 'string' && String(entry['rfilename']).endsWith('.safetensors'))
    .reduce((sum, entry) => sum + (typeof entry['size'] === 'number' ? entry['size'] : 0), 0);
  const base = {
    id,
    revision: sha,
    gated: card['gated'] === true || (typeof card['gated'] === 'string' && card['gated'] !== 'false'),
    private: card['private'] === true,
    licence: licenceOf(card as RawCard),
    downloads: typeof card['downloads'] === 'number' ? card['downloads'] : 0,
    weightBytes,
  };
  const config = await client.get(client.url(`/${id}/resolve/${sha}/config.json`));
  if (config.status !== 200) {
    const problem =
      config.status === 404
        ? 'it has no config.json'
        : config.status === 401 || config.status === 403
          ? 'its files need a Hub token with access'
          : `the Hub answered ${String(config.status)} for its config.json`;
    return { ...base, policyType: null, inputs: [], outputs: [], configProblem: problem };
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = (JSON.parse(decode(config.body)) ?? {}) as Record<string, unknown>;
  } catch {
    return { ...base, policyType: null, inputs: [], outputs: [], configProblem: 'its config.json is not JSON' };
  }
  return {
    ...base,
    policyType: typeof parsed['type'] === 'string' ? parsed['type'] : null,
    inputs: policyFeaturesFrom(parsed['input_features']),
    outputs: policyFeaturesFrom(parsed['output_features']),
    configProblem: null,
  };
}
