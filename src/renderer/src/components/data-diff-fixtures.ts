/**
 * What a capture of the data diff shows, and why it is a fixture.
 *
 * A hidden window has no dataset folder open and no pins on disk, so a render of this drawer
 * would be the empty frame that proves nothing. The two sets here are built the way the real ones
 * are — entries of an episode index and a content hash — and they carry the four things a diff has
 * to survive: two episodes added, one removed, one whose bytes changed under the same index, and a
 * pair that swapped indices so the same recording sits somewhere else on each side.
 *
 * The hashes are synthetic strings of the right shape. Nothing here is a hash of real bytes, and
 * the frame's own summary says what the counts are so a reader can check the arithmetic.
 */
import type { ReferenceSet, ReferenceEntry } from '../../../shared/pinning';

function hash(seed: string): string {
  // A stable 64 character hex string of the shape a BLAKE3 digest has, so the shortened form on
  // screen is eight characters and the underlying value is as long as a real one.
  let out = '';
  let state = 0;
  for (const character of seed) state = (state * 31 + character.charCodeAt(0)) % 0xffffffff;
  for (let index = 0; index < 64; index += 1) {
    state = (state * 1103515245 + 12345) % 0x7fffffff;
    out += (state % 16).toString(16);
  }
  return out;
}

function entries(episodes: readonly number[], salt: string): ReferenceEntry[] {
  return episodes.map((episode) => ({ episode, hash: hash(`${salt}-${episode}`) }));
}

const LEFT_EPISODES = Array.from({ length: 24 }, (_, index) => index);

/**
 * The recordings both sets share, before either side's own history happened.
 *
 * Two copies are taken from here rather than one array shared and then edited: a swap applied to
 * the shared array would appear on both sides and the diff would report two identical sets, which
 * is exactly the bug this fixture exists to make visible.
 */
const base = entries(LEFT_EPISODES, 'v3.0');

// The left set, with two recordings swapped so the same bytes sit at a different index on the
// right, and nothing else touched.
const leftEntries = base.map((entry) => ({ ...entry }));
const [zero, one] = [leftEntries[0]!, leftEntries[1]!];
leftEntries[0] = { episode: zero.episode, hash: one.hash };
leftEntries[1] = { episode: one.episode, hash: zero.hash };

// The right set: one episode removed, one whose bytes changed under the same index, two added.
const rightEntries = base
  .filter((entry) => entry.episode !== 11)
  .map((entry) => (entry.episode === 7 ? { episode: 7, hash: hash('v3.1-7') } : { ...entry }));
rightEntries.push({ episode: 24, hash: hash('v3.1-24') }, { episode: 25, hash: hash('v3.1-25') });

export const LEFT_SET: ReferenceSet = {
  version: 1,
  root: `blake3-${hash('root-left')}`,
  datasetRepo: 'demo/kepler-lab',
  datasetRevision: 'codebase-v3.0',
  createdAt: '2026-11-25T16:08:55.651Z',
  entries: leftEntries,
};

export const RIGHT_SET: ReferenceSet = {
  version: 1,
  root: `blake3-${hash('root-right')}`,
  datasetRepo: 'demo/kepler-lab',
  datasetRevision: 'codebase-v3.1',
  createdAt: '2026-11-25T18:41:02.114Z',
  entries: rightEntries,
};

/** The tasks the open index holds, by episode. Two tasks, so the per-task table has two rows. */
function taskMap(episodes: readonly number[], byIndex: Readonly<Record<number, string>>): Map<number, readonly string[]> {
  const map = new Map<number, readonly string[]>();
  for (const episode of episodes) {
    const task = byIndex[episode] ?? 'put the cube in the box';
    map.set(episode, [task]);
  }
  return map;
}

export const LEFT_TASKS = taskMap(LEFT_EPISODES, { 6: 'stack the blocks', 7: 'stack the blocks' });
export const RIGHT_TASKS = taskMap(
  rightEntries.map((entry) => entry.episode),
  { 6: 'stack the blocks', 7: 'stack the blocks', 24: 'stack the blocks', 25: 'stack the blocks' },
);

export interface DataDiffFixture {
  readonly left: ReferenceSet;
  readonly right: ReferenceSet;
  readonly leftTasks: ReadonlyMap<number, readonly string[]>;
  readonly rightTasks: ReadonlyMap<number, readonly string[]>;
}

/** `datadiff=fixture`, or null when the hash says nothing about this drawer. */
export function dataDiffFromHash(hashText: string): DataDiffFixture | null {
  const spec = new URLSearchParams(hashText.replace(/^#/, ''));
  if (spec.get('datadiff') !== 'fixture') return null;
  return { left: LEFT_SET, right: RIGHT_SET, leftTasks: LEFT_TASKS, rightTasks: RIGHT_TASKS };
}
