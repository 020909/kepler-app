// @vitest-environment node
/**
 * A generated dataset, put on the service so a kernel can read it.
 *
 * The three calls here were read off the live API: `POST /blobs/upload` answers a token and a signed
 * URL, the bytes go to that URL, and `POST /datasets/create/new` names the files by token. What the
 * test pins is the part that is easy to get wrong and impossible to see afterwards: **a file's name
 * does not carry its path**, so `meta/info.json` lands at the dataset's root unless the recursive
 * `directories` tree says otherwise, and a dataset whose chunks are all at the root reads as a
 * dataset with no chunks.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { datasetFiles, directoryTree, uploadDataset } from '../src/main/remote/dataset.ts';

const KEY = 'KGAT_upload_probe_0123456789abcdef';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'kepler-dataset-'));
  await mkdir(path.join(root, 'meta'), { recursive: true });
  await mkdir(path.join(root, 'data/chunk-000'), { recursive: true });
  await writeFile(path.join(root, 'meta/info.json'), JSON.stringify({ kepler: { kind: 'generated' }, total_episodes: 2 }));
  await writeFile(path.join(root, 'meta/tasks.parquet'), 'parquet-bytes');
  await writeFile(path.join(root, 'data/chunk-000/file-000.parquet'), 'chunk-bytes');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('a folder as a dataset keeps its shape', () => {
  it('walks every file with the path it keeps on the service', async () => {
    const files = await datasetFiles(root);
    expect(files.map((file) => file.path)).toEqual(['data/chunk-000/file-000.parquet', 'meta/info.json', 'meta/tasks.parquet']);
    expect(files.map((file) => file.name)).toEqual(['file-000.parquet', 'info.json', 'tasks.parquet']);
  });

  it('turns those paths into the recursive tree the create call takes', () => {
    const tree = directoryTree([
      { path: 'meta/info.json', token: 'a' },
      { path: 'data/chunk-000/file-000.parquet', token: 'b' },
    ]);
    expect(tree.files).toEqual([]);
    const meta = tree.directories.find((directory) => directory.name === 'meta');
    const data = tree.directories.find((directory) => directory.name === 'data');
    expect(meta?.files).toEqual([{ token: 'a' }]);
    expect(data?.directories[0]?.name).toBe('chunk-000');
    expect(data?.directories[0]?.files).toEqual([{ token: 'b' }]);
  });
});

describe('the upload', () => {
  /** A service that answers each of the three calls and records what it was told. */
  function service(options: { readonly exists?: boolean; readonly createError?: string } = {}) {
    const seen: { url: string; body: string; auth: string | null }[] = [];
    /** A created dataset becomes readable a moment later, which is what the upload now waits for. */
    let created = false;
    const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
      const text = String(url);
      const body = typeof init?.body === 'string' ? init.body : '';
      seen.push({ url: text, body, auth: new Headers(init?.headers).get('authorization') });
      if (text.includes('/datasets/status/')) {
        return options.exists === true || created ? new Response('"ready"', { status: 200 }) : new Response('not found', { status: 404 });
      }
      if (text.includes('/blobs/upload')) {
        const name = (JSON.parse(body) as { name: string }).name;
        return new Response(JSON.stringify({ token: `token-${name}`, createUrl: `https://storage.example/${name}` }), { status: 200 });
      }
      if (text.startsWith('https://storage.example/')) return new Response('ok', { status: 200 });
      if (text.includes('/datasets/create/')) {
        if (options.createError !== undefined) return new Response(JSON.stringify({ error: options.createError }), { status: 200 });
        created = true;
        return new Response(JSON.stringify({ ref: `/datasets/aly/kepler-gen-1`, url: 'https://kaggle.example/d', status: 'Ok' }), { status: 200 });
      }
      return new Response('unexpected', { status: 500 });
    }) as unknown as typeof fetch;
    return { fetcher, seen };
  }

  it('uploads every file, then names them by token in a new dataset', async () => {
    const { fetcher, seen } = service();
    const uploaded = await uploadDataset({ root, credential: { username: 'aly', key: KEY }, slug: 'aly/kepler-gen-1', title: 'Kepler generated set', fetch: fetcher });
    expect(uploaded).toMatchObject({ ref: 'aly/kepler-gen-1', files: 3, newVersion: false, generated: true });
    const create = seen.find((call) => call.url.includes('/datasets/create/new'));
    expect(create).toBeDefined();
    const body = JSON.parse(create?.body ?? '{}') as { ownerSlug: string; slug: string; files: { token: string }[]; directories: { name: string; files: { token: string }[] }[] };
    expect(body.ownerSlug).toBe('aly');
    expect(body.slug).toBe('kepler-gen-1');
    expect(body.files).toEqual([]);
    expect(body.directories.map((directory) => directory.name)).toEqual(['data', 'meta']);
  });

  it('adds a version when the slug already exists, because a slug is permanent', async () => {
    const { fetcher, seen } = service({ exists: true });
    const uploaded = await uploadDataset({ root, credential: { username: 'aly', key: KEY }, slug: 'aly/kepler-gen-1', title: 'Kepler generated set', fetch: fetcher });
    expect(uploaded.newVersion).toBe(true);
    expect(seen.some((call) => call.url.includes('/datasets/create/version/aly/kepler-gen-1'))).toBe(true);
    expect(seen.some((call) => call.url.includes('/datasets/create/new'))).toBe(false);
  });

  it('carries the token in an Authorization header to Kaggle and in no body', async () => {
    const { fetcher, seen } = service();
    await uploadDataset({ root, credential: { username: 'aly', key: KEY }, slug: 'aly/kepler-gen-1', title: 'Kepler generated set', fetch: fetcher });
    for (const call of seen) {
      expect(call.body, `${call.url} carries the token in its body`).not.toContain(KEY);
      if (call.url.startsWith('https://www.kaggle.com/')) expect(call.auth, call.url).toBe(`Bearer ${KEY}`);
    }
  });

  it('does not hand the token to the storage host the bytes go to', async () => {
    const { fetcher, seen } = service();
    await uploadDataset({ root, credential: { username: 'aly', key: KEY }, slug: 'aly/kepler-gen-1', title: 'Kepler generated set', fetch: fetcher });
    const puts = seen.filter((call) => call.url.startsWith('https://storage.example/'));
    expect(puts).toHaveLength(3);
    for (const put of puts) expect(put.auth, 'the signed URL carries its own authorisation').toBeNull();
  });

  it('redacts the token out of a refusal the service quotes back', async () => {
    const { fetcher } = service({ createError: `the token ${KEY} is not allowed` });
    const said = await uploadDataset({ root, credential: { username: 'aly', key: KEY }, slug: 'aly/kepler-gen-1', title: 'Kepler generated set', fetch: fetcher }).catch((error: unknown) => String(error));
    expect(said).toContain('Kaggle refused the dataset');
    expect(said).not.toContain(KEY);
  });
});
