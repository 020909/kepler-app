// @vitest-environment node
/**
 * The data diff, over pinned reference sets.
 *
 * The failure this guards is a diff by filename: an episode whose bytes changed under the same
 * index has to read as a change, and a recording that moved index has to read as the same
 * recording. Both are what a content hash buys, and both are asserted here against real pins
 * written and read back through the code that writes them.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NO_TASK, changedLine, dataDiff, movedLine } from '../src/shared/data-diff.ts';
import type { ReferenceEntry, ReferenceSet } from '../src/shared/pinning.ts';
import { listReferenceSets } from '../src/main/data/index.ts';
import { pinReferenceSet } from '../src/main/pinning/index.ts';

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-datadiff-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

function set(overrides: Partial<ReferenceSet> & Pick<ReferenceSet, 'root' | 'entries'>): ReferenceSet {
  return {
    version: 1,
    datasetRepo: 'demo/kepler-lab',
    datasetRevision: 'codebase-v3.0',
    createdAt: '2026-11-25T16:08:55.651Z',
    ...overrides,
  };
}

function entry(episode: number, hash: string): ReferenceEntry {
  return { episode, hash };
}

const LEFT = set({
  root: 'blake3-left',
  entries: [entry(0, 'h0'), entry(1, 'h1'), entry(2, 'h2'), entry(3, 'h3')],
});

describe('two reference sets', () => {
  it('counts added, removed, changed and identical by hash rather than by name', () => {
    const right = set({
      root: 'blake3-right',
      createdAt: '2026-11-25T18:00:00.000Z',
      datasetRevision: 'codebase-v3.1',
      entries: [entry(0, 'h0'), entry(1, 'h1-changed'), entry(2, 'h2'), entry(4, 'h4')],
    });
    const diff = dataDiff({ left: LEFT, right });
    expect(diff.counts).toEqual({ left: 4, right: 4, added: 1, removed: 1, changed: 1, moved: 0, same: 2 });
    expect(diff.added).toEqual([entry(4, 'h4')]);
    expect(diff.removed).toEqual([entry(3, 'h3')]);
    expect(diff.changed).toEqual([{ episode: 1, left: 'h1', right: 'h1-changed' }]);
    expect(diff.sentence).toBe('4 → 4 episodes · 1 added · 1 removed · 1 changed · 2 identical');
    expect(diff.datasetChange).toBe(
      'the two sets were pinned on different datasets: demo/kepler-lab at codebase-v3.0 → demo/kepler-lab at codebase-v3.1',
    );
    expect(diff.absence).toBeNull();
  });

  it('calls the same bytes at another index a moved recording, not a change', () => {
    const right = set({ root: 'blake3-right', entries: [entry(0, 'h1'), entry(1, 'h0'), entry(2, 'h2'), entry(3, 'h3')] });
    const diff = dataDiff({ left: LEFT, right });
    expect(diff.counts.changed).toBe(0);
    expect(diff.counts.added).toBe(0);
    expect(diff.counts.moved).toBe(2);
    expect(diff.sentence).toBe('4 → 4 episodes · 0 added · 0 removed · 0 changed · 4 identical · 2 episodes moved index');
    expect(diff.moved.map(movedLine)).toEqual([
      'the same recording sits at episode 0 on the left and 1 on the right',
      'the same recording sits at episode 1 on the left and 0 on the right',
    ]);
  });

  it('counts a task that gained and lost differently, because one number hides it', () => {
    const right = set({
      root: 'blake3-right',
      entries: [...LEFT.entries.slice(0, 3), entry(4, 'h4'), entry(5, 'h5')],
    });
    const leftTasks = new Map([
      [0, ['put the cube in the box']],
      [1, ['put the cube in the box']],
      [2, ['stack the blocks']],
      [3, ['put the cube in the box']],
    ]);
    const rightTasks = new Map([
      [0, ['put the cube in the box']],
      [1, ['put the cube in the box']],
      [2, ['stack the blocks']],
      [4, ['stack the blocks']],
      [5, ['stack the blocks']],
    ]);
    const diff = dataDiff({ left: LEFT, right, leftTasks, rightTasks });
    expect(diff.tasks).toEqual([
      { task: 'stack the blocks', added: 2, removed: 0, changed: 0 },
      { task: 'put the cube in the box', added: 0, removed: 1, changed: 0 },
    ]);
    expect(diff.taskAbsence).toBeNull();
  });

  it('counts an episode with no task under its own row rather than dropping it', () => {
    const right = set({ root: 'blake3-right', entries: [...LEFT.entries, entry(6, 'h6')] });
    const diff = dataDiff({ left: LEFT, right, leftTasks: new Map(), rightTasks: new Map() });
    expect(diff.tasks).toEqual([{ task: NO_TASK, added: 1, removed: 0, changed: 0 }]);
    expect(diff.taskAbsence).toBeNull();
  });

  it('says which tasks were unknown rather than showing a table that covers half the diff', () => {
    const right = set({ root: 'blake3-right', entries: [...LEFT.entries.slice(0, 3), entry(9, 'h9')] });
    const diff = dataDiff({ left: LEFT, right, leftTasks: null, rightTasks: null });
    // One added and one removed, both without a task, in the row that says so.
    expect(diff.tasks).toEqual([{ task: NO_TASK, added: 1, removed: 1, changed: 0 }]);
    expect(diff.taskAbsence).toBe('2 episodes have no task in the index this build holds, and are counted under "no task recorded" rather than left out');
  });

  it('refuses to diff a folder with no pin, or with one', () => {
    const none = dataDiff({ left: null, right: null });
    expect(none.absence).toBe('no reference set is pinned in this folder, so there is nothing to compare');
    const one = dataDiff({ left: LEFT, right: null });
    expect(one.absence).toBe('this folder holds one pinned reference set, so there is nothing to compare it with');
    expect(one.counts.left).toBe(0);
  });

  it('says both sides are one pin rather than inventing an empty diff', () => {
    const diff = dataDiff({ left: LEFT, right: LEFT });
    expect(diff.absence).toBeNull();
    expect(diff.sentence).toBe('both sides are the same pin: nothing was added, removed or changed');
    expect(diff.counts.changed).toBe(0);
  });

  it('draws one tick per episode in the union, coloured by what both sets say', () => {
    const right = set({ root: 'blake3-right', entries: [entry(0, 'h0'), entry(1, 'h1-changed'), entry(4, 'h4')] });
    const diff = dataDiff({ left: LEFT, right });
    expect(diff.ticks).toEqual([
      { episode: 0, membership: 'both' },
      { episode: 1, membership: 'changed' },
      { episode: 2, membership: 'left-only' },
      { episode: 3, membership: 'left-only' },
      { episode: 4, membership: 'right-only' },
    ]);
  });

  it('names a change with both hashes shortened, so two changes are told apart', () => {
    expect(changedLine({ episode: 7, left: 'blake3-a900b7081d62', right: 'blake3-b7c1d2e3f4a5' })).toBe(
      'episode 7  a900b708 → b7c1d2e3',
    );
  });
});

describe('the pins a folder holds', () => {
  it('writes two pins the way the product does and reads them back newest first', async () => {
    const first = await pinReferenceSet({
      datasetRoot: workspace,
      datasetRepo: 'demo/kepler-lab',
      datasetRevision: 'codebase-v3.0',
      entries: LEFT.entries,
      createdAt: '2026-11-25T16:08:55.651Z',
    });
    const second = await pinReferenceSet({
      datasetRoot: workspace,
      datasetRepo: 'demo/kepler-lab',
      datasetRevision: 'codebase-v3.1',
      entries: [entry(0, 'h0'), entry(1, 'h1-changed'), entry(4, 'h4')],
      createdAt: '2026-11-25T18:41:02.114Z',
    });

    const listing = await listReferenceSets(workspace);
    expect(listing.unreadable).toEqual([]);
    expect(listing.sets.map((set) => set.root)).toEqual([second.set.root, first.set.root]);

    // The diff over two pins written to disk is the same arithmetic as the diff over memory,
    // which is the whole claim: the comparison is exact because the hashes are content.
    const diff = dataDiff({ left: listing.sets[1]!, right: listing.sets[0]! });
    expect(diff.counts).toEqual({ left: 4, right: 3, added: 1, removed: 2, changed: 1, moved: 0, same: 1 });
  });

  it('names a file in the pin folder that is not a pin rather than counting fewer pins', async () => {
    await pinReferenceSet({
      datasetRoot: workspace,
      datasetRepo: 'demo/kepler-lab',
      datasetRevision: 'codebase-v3.0',
      entries: LEFT.entries,
    });
    const { writeFile, mkdir } = await import('node:fs/promises');
    await mkdir(path.join(workspace, '.kepler', 'reference'), { recursive: true });
    await writeFile(path.join(workspace, '.kepler', 'reference', 'broken.json'), 'not json');

    const listing = await listReferenceSets(workspace);
    expect(listing.sets).toHaveLength(1);
    expect(listing.unreadable).toEqual(['broken.json']);
  });

  it('answers an unpinned folder with an empty list rather than an error', async () => {
    const listing = await listReferenceSets(workspace);
    expect(listing).toEqual({ sets: [], unreadable: [] });
  });
});
