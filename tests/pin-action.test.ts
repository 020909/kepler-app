// @vitest-environment node
/**
 * A second reference set, made on demand by the product's own action.
 *
 * The test exists because the data diff had never compared two pins the product wrote: one pin
 * lived on the machine and the second only ever existed inside another test. So this drives the
 * registry's own preview and perform against a copy of a real LeRobot folder, twice, with two
 * different slices of the table, and asserts the pins that land are content-hashed, distinct, and
 * carry movement in both directions per task.
 *
 * It copies the folder rather than pinning into the shared one, so a test run leaves the machine
 * exactly as it found it.
 */
import { copyFile, cp, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { perform, preview } from '../src/main/actions/index.ts';
import { listReferenceSets } from '../src/main/data/index.ts';
import { readDatasetIndex } from '../src/main/lerobot/index.ts';
import { dataDiff } from '../src/shared/data-diff.ts';
import { closeAll } from '../src/main/lerobot/parquet.ts';

const SOURCE = path.join(process.env['HOME'] ?? '', '.capy/work/kepler-datasets/libero');
/**
 * The pin is only possible where the files an episode is made of are present, and this machine's
 * copy of the fixture was pruned of them: `meta/info.json` declares two camera streams and the
 * `videos/` tree is gone, with one mp4 per camera left at the folder's root. So the test builds the
 * folder it needs — the rows, the metadata, and those two files at the paths the info declares —
 * instead of writing into the fixture, which is shared and is asserted to stay pruned.
 */
const RESTORED = [
  ['image-chunk000-file000.mp4', 'observation.images.image'],
  ['image2-chunk000-file000.mp4', 'observation.images.image2'],
] as const;
const hasSource =
  existsSync(path.join(SOURCE, 'meta', 'info.json')) &&
  RESTORED.every(([file]) => existsSync(path.join(SOURCE, file)));

let workspace: string;

beforeAll(async () => {
  if (!hasSource) return;
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-pin-'));
  // `meta` and `data` are all the hasher reads for an episode's rows, and the camera files are the
  // other half of its identity. This machine's copy of the folder was pruned to one chunk of video
  // per camera, so the copy carries the chunk the first episodes live in and no more; the last test
  // pins an episode past it and asserts the refusal.
  await cp(path.join(SOURCE, 'meta'), path.join(workspace, 'meta'), { recursive: true });
  await cp(path.join(SOURCE, 'data'), path.join(workspace, 'data'), { recursive: true });
  for (const [file, key] of RESTORED) {
    const into = path.join(workspace, 'videos', key, 'chunk-000');
    await mkdir(into, { recursive: true });
    await copyFile(path.join(SOURCE, file), path.join(into, 'file-000.mp4'));
  }
});

afterAll(async () => {
  await closeAll();
  if (workspace !== undefined) await rm(workspace, { recursive: true, force: true });
});

describe.skipIf(!hasSource)('pinning a second set through the registry', () => {
  it('previews without writing, then writes a pin over the episodes it was given', async () => {
    const index = await readDatasetIndex(workspace);
    // The episodes whose rows and camera files this copy actually holds. Naming more would be
    // pinning an identity over files that are not there.
    const slice = index.episodes.slice(0, 2).map((episode) => episode.index);

    const previewed = await preview('pin-episodes', { root: workspace, params: { episodes: slice } });
    expect(previewed.runnable).toBe(true);
    expect(previewed.result?.summary).toContain('2 episodes hashed and would pin to ');
    // A preview writes nothing: the pin folder does not exist yet.
    expect(await readdir(path.join(workspace, '.kepler', 'reference')).catch(() => [])).toEqual([]);

    const first = await perform('pin-episodes', {
      root: workspace,
      params: { episodes: slice, datasetRepo: 'lerobot/libero', datasetRevision: 'v0.1' },
    });
    expect(first.wrote).toHaveLength(1);
    expect(first.summary).toContain('2 episodes hashed and pinned to ');

    const listing = await listReferenceSets(workspace);
    expect(listing.sets).toHaveLength(1);
    // The entries are content roots — 64 hex characters over the files and the row range — and not
    // indices dressed up as hashes, which is what the demo's seeded pin carries.
    expect(listing.sets[0]!.entries.every((entry) => /^[0-9a-f]{64}$/.test(entry.hash))).toBe(true);
    expect(listing.sets[0]!.datasetRepo).toBe('lerobot/libero');
  }, 120_000);

  it('makes a second pin from a different slice, and the two diff in both directions per task', async () => {
    const index = await readDatasetIndex(workspace);
    // Two windows of the same folder, chosen the way a filtered table would choose them: they
    // share one recording and each holds one the other does not.
    const second = index.episodes.slice(1, 3).map((episode) => episode.index);

    const secondPin = await perform('pin-episodes', {
      root: workspace,
      params: { episodes: second, datasetRepo: 'lerobot/libero', datasetRevision: 'v0.2' },
    });
    expect(secondPin.wrote).toHaveLength(1);

    const listing = await listReferenceSets(workspace);
    expect(listing.sets).toHaveLength(2);
    expect(listing.sets[0]!.root).not.toBe(listing.sets[1]!.root);
    // The second pin was taken at another revision, so it is a different set even where the
    // episodes overlap — which is the honest identity of "the dataset last month".
    expect([listing.sets[0]!.datasetRevision, listing.sets[1]!.datasetRevision].sort()).toEqual(['v0.1', 'v0.2']);

    const tasks = new Map(index.episodes.map((episode) => [episode.index, episode.tasks]));
    const eldest = listing.sets.find((set) => set.datasetRevision === 'v0.1')!;
    const newest = listing.sets.find((set) => set.datasetRevision === 'v0.2')!;
    const diff = dataDiff({ left: eldest, right: newest, leftTasks: tasks, rightTasks: tasks });

    expect(diff.absence).toBeNull();
    expect(diff.counts.added).toBe(1);
    expect(diff.counts.removed).toBe(1);
    expect(diff.counts.same).toBe(1);
    expect(diff.counts.changed).toBe(0);
    // Movement in both directions in one table, which is the thing the drawer could never show
    // with one pin: rows that gained and rows that lost.
    expect(diff.tasks.some((row) => row.added > 0)).toBe(true);
    expect(diff.tasks.some((row) => row.removed > 0)).toBe(true);
    expect(diff.tasks.every((row) => row.task !== 'no task recorded')).toBe(true);
    // Every task row is over real task names from meta/tasks.parquet.
    expect(diff.tasks[0]!.task.length).toBeGreaterThan(0);
  }, 180_000);

  it('refuses a folder with no episode named rather than pinning an empty set', async () => {
    const refused = await perform('pin-episodes', { root: workspace, params: { episodes: [] } });
    expect(refused.refusal?.code).toBe('episodes-named');
  });

  it('refuses to pin an episode whose camera files are gone, and names the file', async () => {
    // Episode 100 sits in a chunk this copy does not hold, so its identity cannot be hashed. A pin
    // over its rows alone would carry a different identity wearing the same one.
    await expect(
      perform('pin-episodes', { root: workspace, params: { episodes: [100], datasetRepo: 'lerobot/libero' } }),
    ).rejects.toThrow(/nothing pinned: 1 of 1 episode could not be hashed because this folder is missing files/);
  }, 60_000);
});
