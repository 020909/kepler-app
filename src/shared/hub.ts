/**
 * The Hub, as this product sees it: a list a person can choose from, a card for one dataset, and a
 * fetch that declares every file before it writes any of them.
 *
 * The gap this fills is a plain one. Kepler reads a LeRobot dataset beautifully and cannot find one:
 * 195 LeRobot datasets exist on the Hugging Face Hub, including the LIBERO suite this repository
 * already has a reader for, and nothing in the application could list them. An agent asked to choose
 * a corpus is an agent choosing from a list it cannot see.
 *
 * Three decisions are types here rather than comments.
 *
 * 1. **A search answer carries a licence on every card, or says it does not.** A robotics corpus is
 *    shipped to a customer's robot; a dataset with no declared licence is a question, not a default,
 *    and a list that dropped the column would make it look like the others.
 * 2. **An inspection is a reading, not a download.** It fetches the metadata files and the size the
 *    Hub already publishes, and it reports how many bytes that cost, so "reads without fetching" is
 *    a number a test can hold rather than a claim in a comment.
 * 3. **A fetch is a manifest.** Every file is named with its byte length and, when the Hub declares
 *    one, its sha256 — the same discipline the artefact collector uses for a checkpoint, because a
 *    half-downloaded 50 GB corpus that opens is the worst outcome this path can produce.
 */
import { artefactPathRefusal } from './artefact.ts';

/** Where the Hub is. A test drives a local server through the same client by naming another one. */
export const HUB_ENDPOINT = 'https://huggingface.co';

/**
 * The record written beside a fetched dataset, and read back when a fetch resumes.
 *
 * `hub.json` rather than `artefact.json`: both are manifests, and a folder that carried the
 * checkpoint's record would be a folder two readers disagreed about.
 */
export const HUB_RECORD = 'hub.json';

export const HUB_RECORD_VERSION = 1;

/** The token's name in the key store, beside the provider keys and subject to the same four rules. */
export const HUB_TOKEN_SERVICE = 'kepler-hub-token';

/** The three parts of a LeRobot dataset, in the order a fetch needs them. */
export type HubPart = 'meta' | 'data' | 'videos';

export const HUB_PARTS: readonly HubPart[] = ['meta', 'data', 'videos'];

/** One dataset as a search returns it. */
export interface HubCard {
  readonly id: string;
  readonly author: string | null;
  /** The licence the card declares, or null when it declares none. Never guessed from the author. */
  readonly licence: string | null;
  readonly gated: boolean;
  readonly downloads: number;
  readonly likes: number;
  readonly lastModified: string | null;
}

/** What a search answered. */
export interface HubSearch {
  readonly query: string;
  readonly results: readonly HubCard[];
  /** How many of `results` declare a licence, so the count and the list cannot disagree. */
  readonly licensed: number;
  /** What the Hub said when it answered nothing usable, in its own words rather than ours. */
  readonly refusal: string | null;
  /** The bytes the search read to answer. A list of thirty cards is a few kilobytes, and it says so. */
  readonly bytesRead: number;
}

/** One file the Hub lists, with what it declares about it. */
export interface HubFile {
  /** Relative to the dataset root, with forward slashes. */
  readonly path: string;
  readonly bytes: number;
  /** `sha256:<hex>` when the Hub declares one, null when its only declaration is the length. */
  readonly digest: string | null;
  readonly part: HubPart | 'other';
}

/** One column a dataset declares, which is what the vocabulary join is later checked against. */
export interface HubFeature {
  readonly name: string;
  readonly dtype: string;
  readonly shape: readonly number[];
  readonly names: readonly string[] | null;
  readonly video: boolean;
}

/** A dataset's metadata, read without its data. */
export interface HubDatasetInfo {
  readonly id: string;
  readonly revision: string | null;
  readonly licence: string | null;
  readonly gated: boolean;
  readonly private: boolean;
  readonly robotType: string | null;
  readonly codebaseVersion: string | null;
  readonly totalEpisodes: number | null;
  readonly totalFrames: number | null;
  readonly fps: number | null;
  readonly totalTasks: number | null;
  readonly features: readonly HubFeature[];
  readonly parts: Readonly<Record<HubPart, { readonly files: number; readonly bytes: number }>>;
  /** The Hub's own storage figure for the repository, which is what a fetch is measured against. */
  readonly storageBytes: number | null;
  /** Every byte this inspection downloaded, which is the number that proves it read no data. */
  readonly bytesRead: number;
  /** What could not be read, named. A dataset with no `meta/info.json` is not a LeRobot dataset. */
  readonly notes: readonly string[];
}

/** One file in a fetch's manifest. */
export interface HubEntry {
  readonly path: string;
  readonly bytes: number;
  readonly digest: string | null;
  readonly part: HubPart | 'other';
}

export type HubRefusalKind = 'missing' | 'size' | 'digest' | 'unreachable';

export interface HubRefusal {
  readonly path: string;
  readonly kind: HubRefusalKind;
  /** What a person reads: the file, the two numbers, and which one came from the manifest. */
  readonly sentence: string;
}

/** What the disk holds against what the manifest declared. */
export interface HubCollectedEntry extends HubEntry {
  readonly present: boolean;
  readonly bytesOnDisk: number | null;
}

export interface HubCollection {
  readonly id: string;
  readonly revision: string | null;
  readonly parts: readonly HubPart[];
  readonly state: 'complete' | 'partial';
  readonly entries: readonly HubCollectedEntry[];
  readonly refusals: readonly HubRefusal[];
}

/** What one fetch session did, which is the collection plus what it cost. */
export interface HubFetchReport extends HubCollection {
  readonly folder: string;
  /** Bytes this session actually received, resumed ones included. */
  readonly bytesFetched: number;
  /** Bytes that arrived before this session into a `.part` file and were continued rather than restarted. */
  readonly bytesResumed: number;
  /** Bytes that were already verified on disk, so the session did not ask for them again. */
  readonly bytesPresent: number;
}

export interface HubFetchRequest {
  readonly id: string;
  readonly folder: string;
  /** Which parts to fetch. Omitted means all three, which is what a whole corpus is. */
  readonly part?: readonly HubPart[];
  /**
   * Which episodes to fetch. When present, only the data chunk files and video files those episodes
   * are stored in are fetched — a 50 GB corpus on a laptop is not a download, it is a decision.
   */
  readonly episodes?: readonly number[];
}

/** A fetch in progress, in the shape every other ingest reports. */
export interface HubProgress {
  readonly step: 'list' | 'plan' | 'fetch' | 'verify';
  readonly label: string;
  readonly detail: string | null;
  readonly state: 'pending' | 'reading' | 'done' | 'skipped';
}

export const HUB_STEPS: readonly HubProgress[] = [
  { step: 'list', label: 'listing the dataset', detail: null, state: 'pending' },
  { step: 'plan', label: 'declaring the files', detail: null, state: 'pending' },
  { step: 'fetch', label: 'fetching and verifying', detail: null, state: 'pending' },
  { step: 'verify', label: 'opening what arrived', detail: null, state: 'pending' },
];

/** A number with its thousands separated, written here because the ambient locale is not a format. */
export function separated(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Bytes as a person reads them at the sizes a corpus actually takes. */
export function sizeText(bytes: number): string {
  if (bytes >= 1024 ** 4) return `${(bytes / 1024 ** 4).toFixed(1)} TB`;
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/**
 * Which part of a dataset a path belongs to.
 *
 * The three LeRobot folders are the three things a person chooses between: the metadata is small and
 * always needed, the data is the states and actions, the videos are the pixels. Anything else
 * (README, `.gitattributes`, the licence file) is carried with the metadata because it is part of what
 * the corpus is and costs nothing.
 */
export function partOf(path: string): HubPart | 'other' {
  if (path.startsWith('meta/')) return 'meta';
  if (path.startsWith('data/')) return 'data';
  if (path.startsWith('videos/')) return 'videos';
  return 'other';
}

/** A card as one line: who made it, how big, and what its licence says. */
export function cardLine(card: HubCard): string {
  const licence = card.licence === null ? 'no licence declared' : card.licence;
  return `${card.id} \u00b7 ${licence} \u00b7 ${separated(card.downloads)} downloads`;
}

/**
 * What a search answered, in a sentence.
 *
 * The unlicensed count rides in the same line as the results on purpose. A list that says
 * `30 datasets` and leaves "four of them declare no licence" to a column nobody read is how a
 * corpus reaches a customer's robot under a licence nobody checked.
 */
export function searchLine(search: HubSearch): string {
  if (search.refusal !== null) return search.refusal;
  if (search.results.length === 0) return `the Hub has nothing matching "${search.query}"`;
  const count = search.results.length === 1 ? '1 dataset' : `${search.results.length} datasets`;
  const unlicensed = search.results.length - search.licensed;
  const licence = unlicensed === 0 ? 'every one declares a licence' : `${unlicensed} declare no licence`;
  return `${count} \u00b7 ${licence} \u00b7 read ${sizeText(search.bytesRead)}`;
}

/**
 * What an inspection read, in a sentence.
 *
 * The byte count is in the line rather than in a field a surface may forget to draw, because it is the
 * whole claim: this is a dataset's metadata, and the whole dataset is four orders of magnitude larger.
 */
export function inspectLine(info: HubDatasetInfo): string {
  if (info.notes.length > 0 && info.totalEpisodes === null) return info.notes[0]!;
  const episodes = info.totalEpisodes === null ? 'an unstated number of episodes' : `${separated(info.totalEpisodes)} episodes`;
  const frames = info.totalFrames === null ? '' : ` \u00b7 ${separated(info.totalFrames)} frames`;
  const robot = info.robotType === null ? '' : ` \u00b7 ${info.robotType}`;
  const licence = info.licence === null ? ' \u00b7 no licence declared' : ` \u00b7 ${info.licence}`;
  const read = ` \u00b7 read ${sizeText(info.bytesRead)} of ${info.storageBytes === null ? 'an unstated total' : sizeText(info.storageBytes)}`;
  return `${episodes}${frames}${robot}${licence}${read}`;
}

/** The sentence for one refusal, built where both numbers are known. */
export function hubRefusalSentence(
  kind: HubRefusalKind,
  entry: HubEntry,
  actual: { readonly bytes?: number | null; readonly digest?: string | null; readonly reason?: string } = {},
): string {
  if (kind === 'missing') {
    return `${entry.path} was listed at ${separated(entry.bytes)} bytes and the Hub no longer offers it, so this fetch is partial`;
  }
  if (kind === 'unreachable') {
    return `${entry.path} could not be fetched (${actual.reason ?? 'the Hub did not answer'}), so this fetch is partial`;
  }
  if (kind === 'size') {
    const got = actual.bytes ?? null;
    return got === null
      ? `${entry.path} could not be read back after it was written, so it cannot be verified`
      : `${entry.path} is ${separated(got)} bytes and the Hub listed ${separated(entry.bytes)}`;
  }
  const got = actual.digest ?? null;
  return got === null
    ? `${entry.path} has no digest this build could compute, so it cannot be verified against ${String(entry.digest)}`
    : `${entry.path} is not the file the Hub listed: it hashes to ${got} and the listing says ${String(entry.digest)}`;
}

/** The sentence a surface shows for a collection, which is a claim about what is on disk. */
export function collectionSentence(collected: HubCollection): string {
  const total = collected.entries.length;
  const present = collected.entries.filter((entry) => entry.present).length;
  const bytes = collected.entries.reduce((sum, entry) => sum + (entry.present ? (entry.bytesOnDisk ?? entry.bytes) : 0), 0);
  const head = `${present} of ${total} files verified \u00b7 ${sizeText(bytes)}`;
  if (collected.state === 'complete') return head;
  const first = collected.refusals[0];
  const rest = collected.refusals.length - 1;
  return `${head} \u00b7 partial: ${first === undefined ? 'nothing arrived as declared' : first.sentence}${rest > 0 ? ` (and ${rest} more)` : ''}`;
}

/** What a fetch did, in a sentence: what is on disk, and what this session had to move to get it. */
export function fetchLine(report: HubFetchReport): string {
  const head = collectionSentence(report);
  if (report.bytesFetched === 0 && report.bytesResumed === 0) return `${head} \u00b7 already on disk`;
  const parts = [`read ${sizeText(report.bytesFetched)}`];
  if (report.bytesResumed > 0) parts.push(`${sizeText(report.bytesResumed)} continued from a part file`);
  if (report.bytesPresent > 0) parts.push(`${sizeText(report.bytesPresent)} already verified`);
  return `${head} \u00b7 ${parts.join(' \u00b7 ')}`;
}

/** The record written beside a fetched dataset, as text: the manifest plus what is present. */
export function hubRecord(collected: HubCollection): string {
  return `${JSON.stringify(
    {
      version: HUB_RECORD_VERSION,
      id: collected.id,
      revision: collected.revision,
      parts: collected.parts,
      state: collected.state,
      entries: collected.entries,
      refusals: collected.refusals,
    },
    null,
    2,
  )}\n`;
}

/**
 * A record read back from disk, or null when it is not one.
 *
 * A record that says `complete` is only believed when every entry it lists is present: the two are
 * written together, and a record that disagreed with itself would be the exact failure this module
 * exists to make impossible. A record that says `partial` stays partial until a fetch proves
 * otherwise, which is what makes "refuses to open a partial" a fact rather than a hope.
 */
export function readHubRecord(text: string): HubCollection | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  if (record['version'] !== HUB_RECORD_VERSION) return null;
  const id = record['id'];
  if (typeof id !== 'string' || id.trim() === '') return null;
  const listed = record['entries'];
  if (!Array.isArray(listed) || listed.length === 0) return null;
  const entries: HubCollectedEntry[] = [];
  for (const raw of listed) {
    const entry = raw as Record<string, unknown> | null;
    if (entry === null || typeof entry !== 'object') return null;
    const { path, bytes, digest, part, present, bytesOnDisk } = entry as {
      path?: unknown;
      bytes?: unknown;
      digest?: unknown;
      part?: unknown;
      present?: unknown;
      bytesOnDisk?: unknown;
    };
    if (typeof path !== 'string' || typeof bytes !== 'number' || typeof present !== 'boolean') return null;
    if (digest !== null && typeof digest !== 'string') return null;
    entries.push({
      path,
      bytes,
      digest: typeof digest === 'string' ? digest : null,
      part: part === 'meta' || part === 'data' || part === 'videos' ? part : 'other',
      present,
      bytesOnDisk: typeof bytesOnDisk === 'number' ? bytesOnDisk : null,
    });
  }
  const refusals = Array.isArray(record['refusals']) ? (record['refusals'] as HubRefusal[]) : [];
  const allPresent = entries.every((entry) => entry.present);
  const declared = Array.isArray(record['parts']) ? (record['parts'] as string[]) : [];
  const parts = HUB_PARTS.filter((part) => declared.includes(part));
  return {
    id,
    revision: typeof record['revision'] === 'string' ? record['revision'] : null,
    parts,
    state: allPresent && record['state'] === 'complete' ? 'complete' : 'partial',
    entries,
    refusals: allPresent ? [] : refusals,
  };
}

/**
 * A repository id, held to the shape the Hub accepts.
 *
 * `owner/name` and nothing else, because the id ends up in a URL path and in a folder name: an id
 * with a `..` in it is a request to write outside the folder it was given.
 */
export function repoRefusal(id: string): string | null {
  const trimmed = id.trim();
  if (trimmed === '') return 'it names no dataset';
  if (trimmed.includes('/') === false) return `"${trimmed}" is not a repository id; the Hub wants owner/name, such as lerobot/pusht`;
  const segments = trimmed.split('/');
  if (segments.length !== 2) return `"${trimmed}" has ${segments.length} segments; the Hub wants exactly owner/name`;
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') return `"${trimmed}" has an empty or climbing segment`;
    if (artefactPathRefusal(`${segment}/x`) !== null) return `"${trimmed}" cannot be a folder name`;
  }
  return null;
}

/** A dataset's folder name, which is its id with the owner kept: two owners' pusht are not one corpus. */
export function folderNameFor(id: string): string {
  return id.trim().replace(/\//g, '__');
}
