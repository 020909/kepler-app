// @vitest-environment node
import { access, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashEpisode } from '../src/main/hashing/episode.ts';
import { hashFiles } from '../src/main/hashing/manifest.ts';
import { closeAll, readDatasetIndex } from '../src/main/lerobot/index.ts';
import { checkReferenceSet, pinReferenceSet, readReferenceSet } from '../src/main/pinning/index.ts';
import type { ReferenceEntry } from '../src/shared/pinning.ts';

const PUSHT = path.join(process.env['HOME'] ?? '', '.capy/work/kepler-datasets/pusht');
const hasPusht =
  (await access(path.join(PUSHT, 'meta/info.json')).then(
    () => true,
    () => false,
  )) &&
  (await access(
    path.join(PUSHT, 'videos/observation.image/chunk-000/file-000.mp4'),
  ).then(
    () => true,
    () => false,
  ));

const REVISION = '7628202a2180972f291ba1bc6723834921e72c19';

function entries(seed: string): ReferenceEntry[] {
  return Array.from({ length: 3 }, (_, index) => ({
    episode: index,
    hash: `blake3-${seed}${index}`,
  }));
}

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-pin-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('pinning a reference set', () => {
  it('gives the same root and one file when it is pinned twice', async () => {
    const first = await pinReferenceSet({
      datasetRoot: workspace,
      datasetRepo: 'lerobot/pusht',
      datasetRevision: REVISION,
      entries: entries('a'),
      createdAt: '2026-11-25T00:00:00.000Z',
    });
    const second = await pinReferenceSet({
      datasetRoot: workspace,
      datasetRepo: 'lerobot/pusht',
      datasetRevision: REVISION,
      entries: entries('a'),
      createdAt: '2026-11-25T00:00:00.000Z',
    });

    expect(second.set.root).toBe(first.set.root);
    expect(second.path).toBe(first.path);
    expect(second.reused).toBe(true);
    expect(first.set.createdAt).toBe(second.set.createdAt);
    const pinned = await readdir(path.join(workspace, '.kepler', 'reference'));
    expect(pinned).toHaveLength(1);
  });

  it('gives a different root when one episode changed', async () => {
    const first = await pinReferenceSet({
      datasetRoot: workspace,
      datasetRepo: 'lerobot/pusht',
      datasetRevision: REVISION,
      entries: entries('a'),
    });
    const changed = entries('a');
    const second = await pinReferenceSet({
      datasetRoot: workspace,
      datasetRepo: 'lerobot/pusht',
      datasetRevision: REVISION,
      entries: [changed[0]!, { episode: 1, hash: 'blake3-changed' }, changed[2]!],
    });

    expect(second.set.root).not.toBe(first.set.root);
    const check = await checkReferenceSet(first.set, [changed[0]!, { episode: 1, hash: 'blake3-changed' }, changed[2]!]);
    expect(check.matches).toBe(false);
    expect(check.changed).toEqual([{ ordinal: 1, episode: 1 }]);
  });

  it('gives a different root when the same episodes are reordered', async () => {
    const ordered = entries('a');
    const first = await pinReferenceSet({
      datasetRoot: workspace,
      datasetRepo: 'lerobot/pusht',
      datasetRevision: REVISION,
      entries: ordered,
    });
    const second = await pinReferenceSet({
      datasetRoot: workspace,
      datasetRepo: 'lerobot/pusht',
      datasetRevision: REVISION,
      entries: [ordered[1]!, ordered[0]!, ordered[2]!],
    });
    expect(second.set.root).not.toBe(first.set.root);
  });

  it('gives a different root when the dataset revision moved', async () => {
    const first = await pinReferenceSet({
      datasetRoot: workspace,
      datasetRepo: 'lerobot/pusht',
      datasetRevision: REVISION,
      entries: entries('a'),
    });
    const second = await pinReferenceSet({
      datasetRoot: workspace,
      datasetRepo: 'lerobot/pusht',
      datasetRevision: 'deadbeef',
      entries: entries('a'),
    });
    expect(second.set.root).not.toBe(first.set.root);
  });

  it('matches when nothing moved', async () => {
    const pins = await pinReferenceSet({
      datasetRoot: workspace,
      datasetRepo: 'lerobot/pusht',
      datasetRevision: REVISION,
      entries: entries('a'),
    });
    const check = await checkReferenceSet(pins.set, entries('a'));
    expect(check.matches).toBe(true);
    expect(check.changed).toEqual([]);
    expect(check.actual).toBe(check.expected);
  });
});

/**
 * The full episode identity needs the video file, and E1 owns the download. This
 * test pins the data chunk's three row ranges instead, over real bytes, so the
 * pin's determinism and its write-once behaviour are proven on a real file rather
 * than on strings; the whole-episode pin runs as soon as the video is on disk.
 */
describe('a real pin over three row ranges of the published pusht chunk', () => {
  it('pins twice into one file and one root, and a changed slice changes the root', async () => {
    const chunk = path.join(PUSHT, 'data/chunk-000/file-000.parquet');
    const found = await access(chunk).then(
      () => true,
      () => false,
    );
    if (!found) return;
    const real: ReferenceEntry[] = [];
    for (let episode = 0; episode < 3; episode += 1) {
      const hash = await hashFiles([{ name: 'data/chunk-000/file-000.parquet', absolutePath: chunk }], [
        `rows:${episode * 25}-${episode * 25 + 24}`,
      ]);
      real.push({ episode, hash: hash.root });
    }

    const first = await pinReferenceSet({
      datasetRoot: workspace,
      datasetRepo: 'lerobot/pusht',
      datasetRevision: REVISION,
      entries: real,
    });
    const second = await pinReferenceSet({
      datasetRoot: workspace,
      datasetRepo: 'lerobot/pusht',
      datasetRevision: REVISION,
      entries: real,
    });
    expect(second.set.root).toBe(first.set.root);
    expect(second.reused).toBe(true);

    const moved = [...real];
    moved[1] = { episode: 1, hash: `${real[1]!.hash}-moved` };
    const third = await pinReferenceSet({
      datasetRoot: workspace,
      datasetRepo: 'lerobot/pusht',
      datasetRevision: REVISION,
      entries: moved,
    });
    expect(third.set.root).not.toBe(first.set.root);
    expect((await checkReferenceSet(first.set, moved)).changed).toEqual([{ ordinal: 1, episode: 1 }]);
  }, 60_000);
});

describe.skipIf(!hasPusht)('a real pin over three published episodes', () => {
  it('pins the same three episodes twice into one file and one root', async () => {
    const index = await readDatasetIndex(PUSHT);
    const chosen = index.episodes.slice(0, 3);
    const real: ReferenceEntry[] = [];
    for (const episode of chosen) {
      const hash = await hashEpisode(index, episode);
      real.push({ episode: episode.index, hash: hash.root });
    }
    await closeAll();

    const first = await pinReferenceSet({
      datasetRoot: workspace,
      datasetRepo: 'lerobot/pusht',
      datasetRevision: REVISION,
      entries: real,
    });
    const second = await pinReferenceSet({
      datasetRoot: workspace,
      datasetRepo: 'lerobot/pusht',
      datasetRevision: REVISION,
      entries: real,
    });

    expect(second.set.root).toBe(first.set.root);
    expect(second.reused).toBe(true);
    expect(first.set.entries.map((entry) => entry.episode)).toEqual(chosen.map((episode) => episode.index));
    expect((await readdir(path.join(workspace, '.kepler', 'reference'))).length).toBe(1);
    expect((await readReferenceSet(first.path)).root).toBe(first.set.root);
  }, 60_000);
});
