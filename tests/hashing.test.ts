// @vitest-environment node
import { mkdir, mkdtemp, rm, utimes, writeFile, appendFile, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { access } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readDatasetIndex } from '../src/main/lerobot/index.ts';
import { hashEpisode } from '../src/main/hashing/episode.ts';
import { hashFiles, hashTree, leafHash, merkleProof, merkleRoot, verifyProof } from '../src/main/hashing/manifest.ts';
import { canonicalLine } from '../src/main/hashing/manifest.ts';
import type { ManifestEntry } from '../src/shared/identity.ts';

let workspace: string;
let original: string;

async function writeFixture(root: string): Promise<void> {
  await mkdir(path.join(root, 'data/chunk-000'), { recursive: true });
  await mkdir(path.join(root, 'meta'), { recursive: true });
  await writeFile(path.join(root, 'data/chunk-000/file-000.parquet'), Buffer.from('frames one and two'));
  await writeFile(path.join(root, 'data/chunk-000/file-001.parquet'), Buffer.from('frames three'));
  await writeFile(path.join(root, 'meta/info.json'), JSON.stringify({ total_episodes: 2 }));
}

beforeAll(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-hash-'));
  original = path.join(workspace, 'dataset');
  await writeFixture(original);
});

afterAll(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('a tree identity', () => {
  it('is the same for two copies at different paths', async () => {
    const copy = path.join(workspace, 'somewhere', 'else', 'dataset');
    await writeFixture(copy);
    const [a, b] = await Promise.all([hashTree(original), hashTree(copy)]);
    expect(b.root).toBe(a.root);
    expect(b.entries).toEqual(a.entries);
  });

  it('does not move when a file is touched', async () => {
    const copy = path.join(workspace, 'touched', 'dataset');
    await writeFixture(copy);
    const before = await hashTree(copy);
    const past = new Date(Date.now() - 86_400_000);
    await utimes(path.join(copy, 'data/chunk-000/file-000.parquet'), past, past);
    const after = await hashTree(copy);
    expect(after.root).toBe(before.root);
  });

  it('changes when a byte flips', async () => {
    const copy = path.join(workspace, 'flipped', 'dataset');
    await writeFixture(copy);
    const before = await hashTree(copy);
    await appendFile(path.join(copy, 'data/chunk-000/file-001.parquet'), 'x');
    const after = await hashTree(copy);
    expect(after.root).not.toBe(before.root);
  });

  it('changes when a file is added', async () => {
    const copy = path.join(workspace, 'added', 'dataset');
    await writeFixture(copy);
    const before = await hashTree(copy);
    await writeFile(path.join(copy, 'meta/extra.txt'), 'extra');
    const after = await hashTree(copy);
    expect(after.root).not.toBe(before.root);
  });

  it('changes when a file is renamed, because the path is the identity', async () => {
    const copy = path.join(workspace, 'renamed', 'dataset');
    await writeFixture(copy);
    const before = await hashTree(copy);
    await rename(
      path.join(copy, 'meta/info.json'),
      path.join(copy, 'meta/info-renamed.json'),
    );
    const after = await hashTree(copy);
    expect(after.root).not.toBe(before.root);
  });

  it('names every file it read, with a size and a content hash', async () => {
    const tree = await hashTree(original);
    expect(tree.files).toBe(3);
    expect(tree.complete).toBe(true);
    expect(tree.entries.map((entry) => entry.path)).toEqual([
      'data/chunk-000/file-000.parquet',
      'data/chunk-000/file-001.parquet',
      'meta/info.json',
    ]);
    expect(tree.bytes).toBe(
      'frames one and two'.length + 'frames three'.length + JSON.stringify({ total_episodes: 2 }).length,
    );
  });

  it('gives two different trees different roots', async () => {
    const other = path.join(workspace, 'other', 'dataset');
    await mkdir(other, { recursive: true });
    await writeFile(path.join(other, 'a.txt'), 'a');
    const [a, b] = await Promise.all([hashTree(original), hashTree(other)]);
    expect(a.root).not.toBe(b.root);
  });

  it('has one root for an empty directory, and it is not the empty string', async () => {
    const empty = path.join(workspace, 'empty');
    await mkdir(empty, { recursive: true });
    const tree = await hashTree(empty);
    expect(tree.files).toBe(0);
    expect(tree.root).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('the merkle tree', () => {
  const entries: ManifestEntry[] = [
    { path: 'a', size: 1, hash: 'aa' },
    { path: 'b', size: 2, hash: 'bb' },
    { path: 'c', size: 3, hash: 'cc' },
    { path: 'd', size: 4, hash: 'dd' },
    { path: 'e', size: 5, hash: 'ee' },
  ];

  async function leaves(): Promise<string[]> {
    return Promise.all(entries.map((entry) => leafHash(entry)));
  }

  it('proves any file in it against the root', async () => {
    const hashes = await leaves();
    const root = await merkleRoot(hashes);
    for (let index = 0; index < hashes.length; index += 1) {
      const proof = {
        leaf: hashes[index]!,
        index,
        count: hashes.length,
        siblings: await merkleProof(hashes, index),
        root,
      };
      expect(await verifyProof(proof), `leaf ${index}`).toBe(true);
    }
  });

  it('refuses a proof whose leaf was changed', async () => {
    const hashes = await leaves();
    const root = await merkleRoot(hashes);
    const proof = {
      leaf: hashes[2]!,
      index: 2,
      count: hashes.length,
      siblings: await merkleProof(hashes, 2),
      root,
    };
    expect(await verifyProof({ ...proof, leaf: hashes[3]! })).toBe(false);
  });

  it('puts the path, the size and the content into the leaf', () => {
    expect(canonicalLine({ path: 'a', size: 1, hash: 'ff' })).toBe('a\u00001\u0000ff');
  });

  it('carries an odd leaf up rather than duplicating it', async () => {
    const three = await leaves().then((all) => all.slice(0, 3));
    const four = await leaves().then((all) => [...all.slice(0, 3), all[2]!]);
    expect(await merkleRoot(three)).not.toBe(await merkleRoot(four));
  });
});

describe('a chosen set of files', () => {
  it('separates two slices of the same files by their header', async () => {
    const data = path.join(original, 'data/chunk-000/file-000.parquet');
    const files = [{ name: 'data/chunk-000/file-000.parquet', absolutePath: data }];
    const first = await hashFiles(files, ['rows:0-10']);
    const second = await hashFiles(files, ['rows:10-20']);
    expect(first.root).not.toBe(second.root);
    expect(first.header).toEqual(['rows:0-10']);
  });

  it('is the same for the same files and the same header, whatever the order they were named in', async () => {
    const a = path.join(original, 'data/chunk-000/file-000.parquet');
    const b = path.join(original, 'data/chunk-000/file-001.parquet');
    const one = await hashFiles(
      [
        { name: 'a.parquet', absolutePath: a },
        { name: 'b.parquet', absolutePath: b },
      ],
      ['rows:0-10'],
    );
    const two = await hashFiles(
      [
        { name: 'b.parquet', absolutePath: b },
        { name: 'a.parquet', absolutePath: a },
      ],
      ['rows:0-10'],
    );
    expect(two.root).toBe(one.root);
  });

  it('refuses a file it cannot read rather than hashing around it', async () => {
    await expect(
      hashFiles([{ name: 'missing', absolutePath: path.join(workspace, 'nope') }]),
    ).rejects.toThrow(/could not read/);
  });
});

const DATASETS = path.join(process.env['HOME'] ?? '', '.capy/work/kepler-datasets');
const hasDatasets = await access(path.join(DATASETS, 'pusht')).then(
  () => true,
  () => false,
);
// An episode's identity covers its camera files, so it needs them on disk. E1
// owns that download; this test waits for it rather than hashing around it.
const hasVideos = await access(
  path.join(DATASETS, 'pusht/videos/observation.image/chunk-000/file-000.mp4'),
).then(
  () => true,
  () => false,
);

describe.skipIf(!hasDatasets || !hasVideos)('an episode identity', () => {
  it('separates two episodes that share one chunk and one camera file', async () => {
    const index = await readDatasetIndex(path.join(DATASETS, 'pusht'));
    const first = await hashEpisode(index, index.episodes[0]!);
    const second = await hashEpisode(index, index.episodes[1]!);
    expect(first.root).not.toBe(second.root);
    expect(first.header[0]).toBe(`rows:${index.episodes[0]!.datasetFrom}-${index.episodes[0]!.datasetTo}`);
  }, 60_000);

  it('is the same for the same episode read twice', async () => {
    const index = await readDatasetIndex(path.join(DATASETS, 'pusht'));
    const one = await hashEpisode(index, index.episodes[3]!);
    const two = await hashEpisode(index, index.episodes[3]!);
    expect(two.root).toBe(one.root);
  }, 60_000);
});
