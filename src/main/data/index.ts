/**
 * The reference sets a folder has pinned, newest first.
 *
 * A pin is write-once and lives beside the dataset it was taken from, so this is a read of a
 * folder rather than a query of a database: the files are the record, and a folder with no pins
 * answers with an empty list rather than an error, because a folder nobody pinned is a folder
 * whose data diff has nothing to compare yet. A file that is not a pin is named in the answer
 * rather than skipped, because a reader that drops what it cannot parse reports a folder with a
 * broken pin as a folder with fewer pins.
 */
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import type { ReferenceSet } from '../../shared/pinning.ts';
import { PIN_DIRECTORY, readReferenceSet } from '../pinning/index.ts';

export interface ReferenceSetListing {
  /** The pins that read as pins, newest first. */
  readonly sets: readonly ReferenceSet[];
  /** Files in the pin folder that did not read as a pin, by name. */
  readonly unreadable: readonly string[];
}

export async function listReferenceSets(datasetRoot: string): Promise<ReferenceSetListing> {
  const directory = path.join(datasetRoot, PIN_DIRECTORY);
  const files = await readdir(directory).catch(() => [] as string[]);
  const sets: ReferenceSet[] = [];
  const unreadable: string[] = [];
  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    const set = await readReferenceSet(path.join(directory, file)).catch(() => null);
    if (set === null || !Array.isArray(set.entries)) {
      unreadable.push(file);
      continue;
    }
    sets.push(set);
  }
  return { sets: sets.sort((one, two) => (one.createdAt < two.createdAt ? 1 : -1)), unreadable };
}
