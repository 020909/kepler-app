/**
 * Pinning a reference set, and checking one later.
 *
 * The pin is write-once. Two people pinning the same episodes at the same revision
 * get the same root and the same file, and neither overwrites the other, because a
 * pin that can be rewritten is not a pin.
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { hashBytes } from '../hashing/blake3.ts';
import { merkleRoot } from '../hashing/manifest.ts';
import type { ReferenceEntry, ReferenceSet, ReferenceSetFile } from '../../shared/pinning.ts';

export const PIN_DIRECTORY = path.join('.kepler', 'reference');

function pinDirectory(datasetRoot: string): string {
  return path.join(datasetRoot, PIN_DIRECTORY);
}

/** Where a set's pin lives, so a reader holding only the root can find the file. */
export function pinFileFor(datasetRoot: string, root: string): string {
  return path.join(pinDirectory(datasetRoot), `${root.replace(/^blake3-/, '')}.json`);
}

/** One line per entry, so the root depends on order and on nothing else. */
export function leafLine(ordinal: number, entry: ReferenceEntry): string {
  return `${ordinal}\tepisode:${entry.episode}\t${entry.hash}`;
}

export async function referenceRoot(
  datasetRepo: string,
  datasetRevision: string,
  entries: readonly ReferenceEntry[],
): Promise<string> {
  const leaves: string[] = [];
  for (let ordinal = 0; ordinal < entries.length; ordinal += 1) {
    leaves.push(await hashBytes(new TextEncoder().encode(leafLine(ordinal, entries[ordinal]!))));
  }
  const header = [`dataset:${datasetRepo}`, `revision:${datasetRevision}`, `episodes:${entries.length}`];
  return merkleRoot([...(await Promise.all(header.map(async (line) => hashBytes(new TextEncoder().encode(line))))), ...leaves]);
}

export interface PinOptions {
  readonly datasetRoot: string;
  readonly datasetRepo: string;
  readonly datasetRevision: string;
  /** In the order the reference set is meant to have. */
  readonly entries: readonly ReferenceEntry[];
  /** Defaults to now; a caller passes one to keep a pin reproducible. */
  readonly createdAt?: string;
  /**
   * False computes the pin and writes nothing, which is what a preview is. A dry run that
   * wrote the file would make the real call report `reused` and do nothing.
   */
  readonly write?: boolean;
}

export async function pinReferenceSet(options: PinOptions): Promise<ReferenceSetFile> {
  const root = await referenceRoot(options.datasetRepo, options.datasetRevision, options.entries);
  const directory = pinDirectory(options.datasetRoot);
  const file = pinFileFor(options.datasetRoot, root);
  const set: ReferenceSet = {
    version: 1,
    root,
    datasetRepo: options.datasetRepo,
    datasetRevision: options.datasetRevision,
    createdAt: options.createdAt ?? new Date().toISOString(),
    entries: options.entries.map((entry) => ({ episode: entry.episode, hash: entry.hash })),
  };

  if (options.write === false) {
    return { set, path: file, reused: false };
  }
  await mkdir(directory, { recursive: true });
  try {
    await writeFile(file, `${JSON.stringify(set, null, 2)}\n`, { flag: 'wx' });
    return { set, path: file, reused: false };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    const existing = JSON.parse(await readFile(file, 'utf8')) as ReferenceSet;
    return { set: existing, path: file, reused: true };
  }
}

/**
 * The set a folder is looking at: the newest pin it holds.
 *
 * An action that needs a reference set and is given none uses this rather than inventing
 * one, because "the set you were last working over" is a fact about the folder while a
 * default constructed from the dataset now would be a set nobody pinned.
 */
export async function newestPin(datasetRoot: string): Promise<ReferenceSet | null> {
  const directory = pinDirectory(datasetRoot);
  const files = await readdir(directory).catch(() => [] as string[]);
  let newest: ReferenceSet | null = null;
  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    const set = await readReferenceSet(path.join(directory, file)).catch(() => null);
    if (set === null) continue;
    if (newest === null || set.createdAt > newest.createdAt) newest = set;
  }
  return newest;
}

export async function readReferenceSet(file: string): Promise<ReferenceSet> {
  return JSON.parse(await readFile(file, 'utf8')) as ReferenceSet;
}

export interface ReferenceCheck {
  readonly matches: boolean;
  readonly expected: string;
  readonly actual: string;
  /** Which entries differ, by position and episode. */
  readonly changed: readonly { readonly ordinal: number; readonly episode: number }[];
}

/** Recomputes a pin against the entries in hand, so a reader knows if the set moved. */
export async function checkReferenceSet(
  set: ReferenceSet,
  entries: readonly ReferenceEntry[],
): Promise<ReferenceCheck> {
  const actual = await referenceRoot(set.datasetRepo, set.datasetRevision, entries);
  const changed: { ordinal: number; episode: number }[] = [];
  for (let ordinal = 0; ordinal < Math.max(set.entries.length, entries.length); ordinal += 1) {
    const pinned = set.entries[ordinal];
    const current = entries[ordinal];
    if (!pinned || !current || pinned.episode !== current.episode || pinned.hash !== current.hash) {
      changed.push({ ordinal, episode: current?.episode ?? pinned!.episode });
    }
  }
  return { matches: actual === set.root, expected: set.root, actual, changed };
}
