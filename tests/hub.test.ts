// @vitest-environment node
/**
 * The Hub client, held to the three claims its module makes.
 *
 * Every test here drives a server bound to 127.0.0.1 and closed with the test: nothing in this file
 * touches the real Hub, so the suite costs no quota and never depends on a repository still being
 * there. What the real Hub answers is proven by the script in `scripts/hub-proof.mjs`, which is run by
 * hand and reported with its numbers rather than asserted in a gate that a network outage would fail.
 */
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  HUB_RECORD,
  collectionSentence,
  cardLine,
  fetchLine,
  inspectLine,
  partOf,
  readHubRecord,
  repoRefusal,
  searchLine,
  sizeText,
  type HubEntry,
  type HubFile,
} from '../src/shared/hub.ts';
import { createHubClient, inspectDataset, licenceOf, listFiles, searchDatasets } from '../src/main/hub/client.ts';
import { fetchFiles } from '../src/main/hub/download.ts';
import { parquetWriteFile } from 'hyparquet-writer';
import { entriesFor, metadataEntries, narrowTo, selectEpisodes } from '../src/main/hub/plan.ts';
import { openHubDataset } from '../src/main/hub/index.ts';

let workspace: string | null = null;
const servers: Server[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (workspace !== null) await rm(workspace, { recursive: true, force: true });
  workspace = null;
});

async function folder(): Promise<string> {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-hub-'));
  return workspace;
}

interface Route {
  /** The bytes the route answers with. */
  readonly body: string | Buffer;
  readonly status?: number;
  /** Destroy the socket after this many body bytes, once. A killed download is a test, not a timing race. */
  readonly cutAfter?: number;
}

interface Asked {
  readonly path: string;
  readonly range: string | null;
}

/**
 * A Hub-shaped server: exact paths, Range support, and a record of what was asked for.
 *
 * The request log is half the proof. "Inspect downloads no data" is not a claim about a size, it is a
 * claim that no `resolve/...data/...` URL was ever requested, and the log is what says so.
 */
async function serve(routes: Record<string, Route>): Promise<{ base: string; asked: Asked[] }> {
  const asked: Asked[] = [];
  const cut = new Set<string>();
  const server = createServer((request, response) => {
    const key = request.url ?? '/';
    const target = routes[key];
    asked.push({ path: key, range: request.headers['range'] ?? null });
    if (target === undefined) {
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end('{"error":"no such file"}');
      return;
    }
    const body = Buffer.isBuffer(target.body) ? target.body : Buffer.from(target.body, 'utf8');
    const range = request.headers['range'];
    const from = range === undefined ? 0 : Number(/^bytes=(\d+)-$/.exec(range)?.[1] ?? '0');
    if (from > 0 && target.cutAfter === undefined) {
      response.writeHead(206, {
        'content-type': 'application/octet-stream',
        'content-range': `bytes ${String(from)}-${String(body.length - 1)}/${String(body.length)}`,
        'content-length': String(body.length - from),
      });
      response.end(body.subarray(from));
      return;
    }
    response.writeHead(target.status ?? 200, {
      'content-type': 'application/octet-stream',
      'content-length': String(body.length),
    });
    if (target.cutAfter !== undefined && !cut.has(key)) {
      cut.add(key);
      response.write(body.subarray(0, target.cutAfter));
      /** A socket killed mid-body is what a dropped wifi connection does to a stream. */
      setTimeout(() => response.destroy(), 5);
      return;
    }
    response.end(body);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${String(port)}`, asked };
}

const sha256 = (bytes: Buffer): string => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

/** The four answers an inspection needs, and no others. */
function catalogRoutes(files: readonly { path: string; body: Buffer }[]): Record<string, Route> {
  const tree = JSON.stringify(
    files.map((file) => ({
      type: 'file',
      path: file.path,
      size: file.body.length,
      ...(file.path.startsWith('meta/') ? {} : { lfs: { oid: sha256(file.body).slice('sha256:'.length), size: file.body.length } }),
    })),
  );
  const routes: Record<string, Route> = {
    '/api/datasets/owner/name': {
      body: JSON.stringify({ id: 'owner/name', sha: 'abc123', usedStorage: 4_000_000, gated: false, private: false, cardData: { license: 'mit' } }),
    },
    '/api/datasets/owner/name/tree/abc123?recursive=true': { body: tree },
  };
  for (const file of files) {
    routes[`/datasets/owner/name/resolve/abc123/${file.path}`] = { body: file.body };
  }
  return routes;
}

const INFO = JSON.stringify({
  codebase_version: 'v3.0',
  robot_type: 'so100_follower',
  total_episodes: 50,
  total_frames: 11939,
  total_tasks: 1,
  chunks_size: 1000,
  fps: 30,
  data_path: 'data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet',
  video_path: 'videos/{video_key}/chunk-{chunk_index:03d}/file-{file_index:03d}.mp4',
  features: {
    action: { dtype: 'float32', shape: [6] },
    'observation.state': { dtype: 'float32', shape: [6] },
    'observation.images.up': { dtype: 'video', shape: [480, 640, 3] },
    timestamp: { dtype: 'float32', shape: [1] },
  },
});

describe('what a card declares', () => {
  it('reads a licence from the card, from a tag, and says nothing when neither declares one', () => {
    expect(licenceOf({ cardData: { license: 'apache-2.0' } })).toBe('apache-2.0');
    expect(licenceOf({ tags: ['robotics', 'license:cc-by-4.0'] })).toBe('cc-by-4.0');
    expect(licenceOf({ cardData: { license: ['mit', 'cc-by-4.0'] } })).toBe('mit, cc-by-4.0');
    /** The absence is an answer: an author is not a licence, and this must never be inferred. */
    expect(licenceOf({ cardData: {}, tags: ['robotics'], author: 'lerobot' })).toBeNull();
  });

  it('carries the unlicensed count in the sentence rather than a column nobody reads', () => {
    const search = {
      query: 'so101',
      results: [
        { id: 'a/one', author: 'a', licence: 'mit', gated: false, downloads: 10, likes: 1, lastModified: null },
        { id: 'b/two', author: 'b', licence: null, gated: false, downloads: 4, likes: 0, lastModified: null },
      ],
      licensed: 1,
      refusal: null,
      bytesRead: 4096,
    };
    expect(searchLine(search)).toContain('2 datasets');
    expect(searchLine(search)).toContain('1 declare no licence');
    expect(cardLine(search.results[1]!)).toContain('no licence declared');
  });
});

describe('the repository id', () => {
  it('refuses an id that is not owner/name, because it becomes a URL path and a folder name', () => {
    expect(repoRefusal('lerobot/pusht')).toBeNull();
    expect(repoRefusal('pusht')).toContain('owner/name');
    expect(repoRefusal('a/b/c')).toContain('exactly owner/name');
    expect(repoRefusal('../etc')).not.toBeNull();
    expect(repoRefusal('owner/..')).not.toBeNull();
    expect(repoRefusal('')).toContain('no dataset');
  });

  it('files a dataset by its owner and its name, so two owners cannot merge', () => {
    expect(partOf('data/chunk-000/file-000.parquet')).toBe('data');
    expect(partOf('videos/observation.images.up/chunk-000/file-000.mp4')).toBe('videos');
    expect(partOf('meta/info.json')).toBe('meta');
    expect(partOf('README.md')).toBe('other');
  });
});

describe('a search with no account', () => {
  it('answers real results from ids to licences, and counts the bytes it read', async () => {
    const { base } = await serve({
      '/api/datasets?search=pusht&limit=20&full=true&sort=downloads&direction=-1': {
        body: JSON.stringify([
          { id: 'lerobot/pusht', author: 'lerobot', gated: false, downloads: 32713, likes: 81, cardData: { license: 'mit' }, lastModified: '2025-09-27' },
          { id: 'somebody/pusht-again', author: 'somebody', gated: false, downloads: 5, likes: 0, tags: ['robotics'] },
        ]),
      },
    });
    const search = await searchDatasets({ query: 'pusht', client: createHubClient({ endpoint: base }) });
    expect(search.refusal).toBeNull();
    expect(search.results.map((card) => card.id)).toEqual(['lerobot/pusht', 'somebody/pusht-again']);
    expect(search.results[0]!.licence).toBe('mit');
    expect(search.results[1]!.licence).toBeNull();
    expect(search.licensed).toBe(1);
    expect(search.bytesRead).toBeGreaterThan(0);
  });

  it('sends no authorization header when there is no token, and one when there is', async () => {
    const seen: (string | undefined)[] = [];
    const server = createServer((request, response) => {
      seen.push(request.headers['authorization']);
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('[]');
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${String(port)}`;
    await searchDatasets({ query: 'x', client: createHubClient({ endpoint: base }) });
    await searchDatasets({ query: 'x', client: createHubClient({ endpoint: base, token: 'hf_secret' }) });
    expect(seen[0]).toBeUndefined();
    expect(seen[1]).toBe('Bearer hf_secret');
  });

  it('never repeats the token in what the Hub echoes back', async () => {
    const { base } = await serve({
      '/api/datasets?search=x&limit=20&full=true&sort=downloads&direction=-1': {
        status: 401,
        body: '{"error":"bad token hf_leaked_please"}',
      },
    });
    const search = await searchDatasets({ query: 'x', client: createHubClient({ endpoint: base, token: 'hf_leaked_please' }) });
    expect(search.refusal).toContain('401');
    expect(search.refusal).not.toContain('hf_leaked_please');
    expect(search.refusal).toContain('[redacted]');
  });
});

describe('an inspection reads metadata and no data', () => {
  it('answers the card and never asks for a data or video file', async () => {
    const parts = [
      { path: 'meta/info.json', body: Buffer.from(INFO) },
      { path: 'meta/tasks.parquet', body: Buffer.alloc(64, 1) },
      { path: 'data/chunk-000/file-000.parquet', body: Buffer.alloc(3_000_000, 7) },
      { path: 'videos/observation.images.up/chunk-000/file-000.mp4', body: Buffer.alloc(900_000, 9) },
    ];
    const { base, asked } = await serve(catalogRoutes(parts));
    const info = await inspectDataset(createHubClient({ endpoint: base }), 'owner/name');

    expect(info.totalEpisodes).toBe(50);
    expect(info.fps).toBe(30);
    expect(info.robotType).toBe('so100_follower');
    expect(info.licence).toBe('mit');
    expect(info.parts.data.bytes).toBe(3_000_000);
    expect(info.parts.videos.files).toBe(1);
    expect(info.features.find((feature) => feature.name === 'observation.images.up')?.video).toBe(true);

    /** The claim, as a number: what was read is metadata-sized, and the dataset is not. */
    expect(info.bytesRead).toBeLessThan(64 * 1024);
    expect(info.storageBytes).toBe(4_000_000);
    const dataRequests = asked.filter((entry) => /resolve\/[^/]+\/(data|videos)\//.test(entry.path));
    expect(dataRequests, `inspect fetched data: ${dataRequests.map((entry) => entry.path).join(', ')}`).toEqual([]);
    expect(inspectLine(info)).toContain('read');
  });

  it('names what is missing instead of inventing a dataset', async () => {
    const routes: Record<string, Route> = {
      '/api/datasets/owner/empty': { body: JSON.stringify({ id: 'owner/empty', sha: 'abc123', gated: false, private: false }) },
      '/api/datasets/owner/empty/tree/abc123?recursive=true': { body: JSON.stringify([{ type: 'file', path: 'README.md', size: 10 }]) },
    };
    const { base } = await serve(routes);
    const info = await inspectDataset(createHubClient({ endpoint: base }), 'owner/empty');
    expect(info.totalEpisodes).toBeNull();
    expect(info.notes.join(' ')).toContain('not a LeRobot dataset');
    expect(inspectLine(info)).toContain('not a LeRobot dataset');
  });
});

describe('a fetch declares every file before it writes one', () => {
  const payload = (size: number, seed: number): Buffer => Buffer.alloc(size, seed);

  function manifest(bytes: Buffer[], names: readonly string[]): HubEntry[] {
    return names.map((name, index) => ({
      path: name,
      bytes: bytes[index]!.length,
      digest: sha256(bytes[index]!),
      part: partOf(name),
    }));
  }

  it('verifies each file before it takes its name, and refuses a file whose digest is wrong', async () => {
    const parts = await folder();
    const good = payload(2048, 1);
    const bad = payload(2048, 2);
    const entries = manifest([good, bad], ['meta/info.json', 'data/chunk-000/file-000.parquet']);
    const { base } = await serve({
      '/datasets/owner/name/resolve/abc/meta/info.json': { body: good },
      /** The right length and the wrong content, which is the case a size check cannot see. */
      '/datasets/owner/name/resolve/abc/data/chunk-000/file-000.parquet': { body: payload(2048, 3) },
    });
    const report = await fetchFiles({
      folder: parts,
      id: 'owner/name',
      revision: 'abc',
      parts: ['meta', 'data'],
      entries,
      url: (file) => `${base}/datasets/owner/name/resolve/abc/${file}`,
    });

    expect(report.state).toBe('partial');
    expect(report.entries.map((entry) => entry.present)).toEqual([true, false]);
    expect(report.refusals[0]!.kind).toBe('digest');
    expect(report.refusals[0]!.sentence).toContain('is not the file the Hub listed');
    /** The wrong file never took the name the reader looks for. */
    await expect(readFile(path.join(parts, 'data/chunk-000/file-000.parquet'))).rejects.toThrow();
    expect(collectionSentence(report)).toContain('partial');
    expect(bad.length).toBe(2048);
  });

  it('resumes a killed download from where it stopped and does not restart it', async () => {
    const parts = await folder();
    const body = payload(4096, 5);
    const entries = manifest([body], ['data/chunk-000/file-000.parquet']);
    const route = '/datasets/owner/name/resolve/abc/data/chunk-000/file-000.parquet';
    const first = await serve({ [route]: { body, cutAfter: 1536 } });
    const url = (file: string): string => `${first.base}/datasets/owner/name/resolve/abc/${file}`;

    const killed = await fetchFiles({ folder: parts, id: 'owner/name', revision: 'abc', parts: ['data'], entries, url });
    expect(killed.state).toBe('partial');
    expect(killed.refusals[0]!.kind).toBe('unreachable');
    expect(killed.bytesFetched).toBeLessThan(body.length);

    /** What the drop left behind: a part file, named as one, and no file under its declared name. */
    const leftovers = await readdir(path.join(parts, 'data/chunk-000'));
    expect(leftovers).toEqual(['file-000.parquet.part']);
    const partSize = (await readFile(path.join(parts, 'data/chunk-000/file-000.parquet.part'))).length;
    expect(partSize).toBeGreaterThan(0);
    expect(partSize).toBeLessThan(body.length);

    const second = await serve({ [route]: { body } });
    const resumed = await fetchFiles({
      folder: parts,
      id: 'owner/name',
      revision: 'abc',
      parts: ['data'],
      entries,
      url: (file) => `${second.base}/datasets/owner/name/resolve/abc/${file}`,
    });

    expect(resumed.state).toBe('complete');
    expect(resumed.bytesResumed).toBe(partSize);
    /** It asked for the rest, not the whole file: the resumed byte count is what proves it. */
    expect(resumed.bytesFetched).toBe(body.length - partSize);
    expect(second.asked[0]!.range).toBe(`bytes=${String(partSize)}-`);
    const written = await readFile(path.join(parts, 'data/chunk-000/file-000.parquet'));
    expect(written.length).toBe(body.length);
    expect(written.equals(body)).toBe(true);
  });

  it('refuses to open a partial fetch, and names the file that did not arrive', async () => {
    const parts = await folder();
    const good = payload(256, 4);
    const entries = manifest([good, good], ['meta/info.json', 'meta/stats.json']);
    const { base } = await serve({ '/datasets/owner/name/resolve/abc/meta/info.json': { body: good } });
    await fetchFiles({
      folder: parts,
      id: 'owner/name',
      revision: 'abc',
      parts: ['meta'],
      entries,
      url: (file) => `${base}/datasets/owner/name/resolve/abc/${file}`,
    });
    const record = readHubRecord(await readFile(path.join(parts, HUB_RECORD), 'utf8'));
    expect(record?.state).toBe('partial');
    const opened = await openHubDataset(parts);
    expect(opened.ok).toBe(false);
    if (!opened.ok) {
      expect(opened.reason).toContain('cannot be opened');
      expect(opened.reason).toContain('meta/stats.json');
    }
  });

  it('refuses a folder with no record at all, rather than scanning whatever is there', async () => {
    const parts = await folder();
    await mkdir(path.join(parts, 'meta'), { recursive: true });
    await writeFile(path.join(parts, 'meta/info.json'), INFO);
    const opened = await openHubDataset(parts);
    expect(opened.ok).toBe(false);
    if (!opened.ok) expect(opened.reason).toContain('holds no hub.json');
  });

  it('refuses to open a fetch that left the metadata out, in a sentence rather than a reader error', async () => {
    const parts = await folder();
    const body = payload(128, 8);
    const entries = manifest([body], ['data/chunk-000/file-000.parquet']);
    const { base } = await serve({ '/datasets/owner/name/resolve/abc/data/chunk-000/file-000.parquet': { body } });
    const report = await fetchFiles({
      folder: parts,
      id: 'owner/name',
      revision: 'abc',
      parts: ['data'],
      entries,
      url: (file) => `${base}/datasets/owner/name/resolve/abc/${file}`,
    });
    /** Complete as a fetch of the data part, and not a corpus: the metadata is what makes rows episodes. */
    expect(report.state).toBe('complete');
    const opened = await openHubDataset(parts);
    expect(opened.ok).toBe(false);
    if (!opened.ok) expect(opened.reason).toContain('without its metadata');
  });

  it('does not ask again for a file already on disk that matches its declaration', async () => {
    const parts = await folder();
    const body = payload(1024, 6);
    const entries = manifest([body], ['meta/info.json']);
    const { base, asked } = await serve({ '/datasets/owner/name/resolve/abc/meta/info.json': { body } });
    const url = (file: string): string => `${base}/datasets/owner/name/resolve/abc/${file}`;
    await fetchFiles({ folder: parts, id: 'owner/name', revision: 'abc', parts: ['meta'], entries, url });
    const again = await fetchFiles({ folder: parts, id: 'owner/name', revision: 'abc', parts: ['meta'], entries, url });
    expect(again.state).toBe('complete');
    expect(again.bytesFetched).toBe(0);
    expect(again.bytesPresent).toBe(1024);
    expect(asked.length).toBe(1);
    expect(fetchLine(again)).toContain('already on disk');
  });
});

describe('a selection is the manifest', () => {
  const files: HubFile[] = [
    { path: 'README.md', bytes: 10, digest: null, part: 'other' },
    { path: 'meta/info.json', bytes: 20, digest: null, part: 'meta' },
    { path: 'data/chunk-000/file-000.parquet', bytes: 30, digest: null, part: 'data' },
    { path: 'videos/up/chunk-000/file-000.mp4', bytes: 40, digest: null, part: 'videos' },
  ];

  it('takes the parts asked for and carries the readme with the metadata', () => {
    expect(entriesFor(files, ['meta']).map((entry) => entry.path)).toEqual(['README.md', 'meta/info.json']);
    expect(entriesFor(files, ['data']).map((entry) => entry.path)).toEqual(['data/chunk-000/file-000.parquet']);
    expect(metadataEntries(files).map((entry) => entry.path)).toEqual(['README.md', 'meta/info.json']);
  });

  it('refuses a path the listing does not hold instead of fetching something nobody declared', () => {
    const { entries, missing } = narrowTo(files, ['data/chunk-000/file-000.parquet', 'videos/up/chunk-000/file-009.mp4']);
    expect(entries.map((entry) => entry.path)).toEqual(['data/chunk-000/file-000.parquet']);
    expect(missing).toEqual(['videos/up/chunk-000/file-009.mp4']);
  });

  it('reads which files an episode lives in from the dataset\'s own table', async () => {
    const parts = await folder();
    await mkdir(path.join(parts, 'meta', 'episodes', 'chunk-000'), { recursive: true });
    await writeFile(path.join(parts, 'meta/info.json'), INFO);
    parquetWriteFile({
      filename: path.join(parts, 'meta/tasks.parquet'),
      columnData: [{ name: 'task', data: ['pick up the cube'], type: 'STRING' }],
    });
    parquetWriteFile({
      filename: path.join(parts, 'meta/episodes/chunk-000/file-000.parquet'),
      columnData: [
        { name: 'episode_index', data: Int32Array.from([0, 1]) },
        { name: 'length', data: Int32Array.from([10, 10]) },
        { name: 'dataset_from_index', data: Int32Array.from([0, 10]) },
        { name: 'dataset_to_index', data: Int32Array.from([9, 19]) },
        { name: 'data/chunk_index', data: Int32Array.from([0, 0]) },
        { name: 'data/file_index', data: Int32Array.from([0, 0]) },
        { name: 'videos/observation.images.up/chunk_index', data: Int32Array.from([0, 0]) },
        { name: 'videos/observation.images.up/file_index', data: Int32Array.from([0, 0]) },
        { name: 'videos/observation.images.up/from_timestamp', data: Float64Array.from([0, 10]) },
        { name: 'videos/observation.images.up/to_timestamp', data: Float64Array.from([10, 20]) },
      ],
    });
    const selection = await selectEpisodes(parts, [1, 2]);
    expect(selection.paths).toContain('data/chunk-000/file-000.parquet');
    expect(selection.paths).toContain('videos/observation.images.up/chunk-000/file-000.mp4');
    expect(selection.absent).toEqual([2]);
    expect(selection.notes.join(' ')).toContain('not in this dataset');
  });
});

describe('the Hub is the only host this half can reach', () => {
  it('names no host under src/main/hub other than the Hub itself', async () => {
    /**
     * `tests/ai-sockets.test.ts` lets these two files open a socket because a dataset fetch is egress
     * by definition. This is the bound that makes the exception safe: a second destination cannot
     * appear in the hub's own code without this failing, and every call takes an injectable transport,
     * so the suite never opens one.
     */
    const sources = [
      path.join(process.cwd(), 'src/shared/hub.ts'),
      ...(await readdir(path.join(process.cwd(), 'src/main/hub'))).map((name) => path.join(process.cwd(), 'src/main/hub', name)),
    ];
    const hosts = new Set<string>();
    for (const file of sources) {
      const text = await readFile(file, 'utf8');
      for (const match of text.matchAll(/https?:\/\/([a-z0-9.\-]+)/gi)) hosts.add(match[1]!.toLowerCase());
    }
    expect([...hosts].sort()).toEqual(['huggingface.co']);
  });
});

describe('sizes', () => {
  it('reads the sizes a corpus actually takes, without the ambient locale', () => {
    expect(sizeText(512)).toBe('512 B');
    expect(sizeText(2048)).toBe('2 KB');
    expect(sizeText(5 * 1024 ** 2)).toBe('5 MB');
    expect(sizeText(2.5 * 1024 ** 3)).toBe('2.5 GB');
  });
});
