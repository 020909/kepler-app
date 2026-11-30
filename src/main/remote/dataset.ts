/**
 * A generated dataset, put on Kaggle so a kernel can read it.
 *
 * The fit kernel used to generate its own episodes because there was no way to get the person's
 * dataset onto the service. This is that way, and it is the path a real folder takes: the LeRobot
 * v3 folder the scene generator wrote is uploaded file by file and becomes a Kaggle Dataset, which
 * the kernel mounts under `/kaggle/input/`.
 *
 * **Three calls, read off the live API rather than from the documentation**, because the documented
 * shape and the wire disagreed: a multipart `POST /api/v1/datasets/create/{owner}/{slug}` answers
 * `404` with an HTML page, while the flow the current client uses is
 *
 * 1. `POST /api/v1/blobs/upload` with `{type: 1, name, contentLength}` — `1` is `DATASET` — which
 *    answers a `token` and a signed `createUrl`;
 * 2. `PUT {createUrl}` with the bytes;
 * 3. `POST /api/v1/datasets/create/new` with the metadata and one `{token}` per file, plus a
 *    recursive `directories` tree, because a file's **name** does not carry its path: uploading
 *    `meta/info.json` lands an object called `info.json` at the dataset root unless the directory
 *    tree says otherwise.
 *
 * The credential rule is the driver's: the token travels in an `Authorization` header and nowhere
 * else, and every sentence this module can raise is passed through `redact` before it is thrown,
 * because a service's error message is exactly where a key leaks.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { KaggleCredential } from '../credentials/index.ts';
import { redact } from '../../shared/remote.ts';

/** The dataset API's own host, and the only one this module reaches. */
const DATASET_HOSTS: readonly string[] = ['www.kaggle.com'];

export function datasetHosts(): readonly string[] {
  return DATASET_HOSTS;
}

/** One file in the folder, with the path it keeps on the service. */
export interface DatasetFile {
  /** Relative to the folder's root, with forward slashes. */
  readonly path: string;
  /** The folder's own name for it, which is what the blob upload carries. */
  readonly name: string;
  readonly bytes: number;
}

/**
 * Every file in a folder, as the paths the dataset keeps.
 *
 * Directories are walked rather than listed from the metadata, because the point of an upload is to
 * send what is on the disk: a dataset whose `info.json` promises a chunk that was not sent is a
 * dataset that reads as complete and is not.
 */
export async function datasetFiles(root: string): Promise<DatasetFile[]> {
  const files: DatasetFile[] = [];
  const walk = async (at: string, prefix: string): Promise<void> => {
    const entries = await readdir(at, { withFileTypes: true });
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      const full = path.join(at, entry.name);
      const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        await walk(full, relative);
        continue;
      }
      const size = await stat(full);
      files.push({ path: relative, name: entry.name, bytes: size.size });
    }
  };
  await walk(root, '');
  return files;
}

/** A directory in the create request, with the files directly in it and the directories below. */
interface DirectoryNode {
  name: string;
  directories: DirectoryNode[];
  files: { token: string }[];
}

/**
 * The tree a flat list of paths becomes.
 *
 * The service takes the structure, not the paths, so this is the only place a relative path is
 * turned back into a folder. It is returned rather than sent so a test can read the shape the
 * request will carry without a network.
 */
export function directoryTree(paths: readonly { readonly path: string; readonly token: string }[]): DirectoryNode {
  const root: DirectoryNode = { name: '', directories: [], files: [] };
  for (const entry of paths) {
    const parts = entry.path.split('/').filter((part) => part !== '');
    let at = root;
    for (const part of parts.slice(0, -1)) {
      let next = at.directories.find((directory) => directory.name === part);
      if (next === undefined) {
        next = { name: part, directories: [], files: [] };
        at.directories.push(next);
      }
      at = next;
    }
    at.files.push({ token: entry.token });
  }
  return root;
}

/** What the upload knows afterwards, and what the push needs to mount it. */
export interface DatasetUpload {
  /** `owner/slug`, the form `datasetDataSources` takes. */
  readonly ref: string;
  readonly slug: string;
  readonly url: string | null;
  readonly files: number;
  readonly bytes: number;
  /** True when the slug already existed and this added a version to it. */
  readonly newVersion: boolean;
  /** The dataset's own provenance, read from its `meta/info.json`. */
  readonly generated: boolean;
}

export interface UploadOptions {
  readonly root: string;
  readonly credential: KaggleCredential;
  /** `owner/slug`. A slug without an owner is the credential's own. */
  readonly slug: string;
  readonly title: string;
  readonly fetch?: typeof fetch;
  readonly endpoint?: string;
  /** The licence the metadata has to name, because Kaggle refuses a dataset without exactly one. */
  readonly license?: string;
}

const API = 'https://www.kaggle.com/api/v1';

/**
 * Whether the dataset's own metadata says it was generated.
 *
 * Read from the file rather than passed in, because the label that matters is the one travelling with
 * the data: a kernel that says `generated` because a JavaScript caller said so is a kernel whose
 * statement is about the caller.
 */
async function readsAsGenerated(root: string): Promise<boolean> {
  const text = await readFile(path.join(root, 'meta', 'info.json'), 'utf8').catch(() => null);
  if (text === null) return false;
  const parsed = JSON.parse(text) as { kepler?: { provenance?: { kind?: unknown }; kind?: unknown } };
  const kind = parsed.kepler?.provenance?.kind ?? parsed.kepler?.kind;
  return kind === 'generated';
}

/**
 * Upload a folder as a Kaggle Dataset, or as a new version of one that exists.
 *
 * A dataset's slug is permanent once created: a second run with the same slug is a **new version**,
 * which is what makes the second run of a scene land on the same dataset rather than failing with
 * "slug already in use".
 */
export async function uploadDataset(options: UploadOptions): Promise<DatasetUpload> {
  const download = options.fetch ?? fetch;
  const endpoint = options.endpoint ?? API;
  const secret = options.credential.key;
  const auth = { authorization: `Bearer ${secret}` };
  const owner = options.slug.includes('/') ? (options.slug.split('/')[0] as string) : options.credential.username;
  const slug = options.slug.split('/').pop() as string;

  const files = await datasetFiles(options.root);
  if (files.length === 0) {
    throw new Error(`${options.root} holds no files, so there is no dataset to upload`);
  }
  const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
  const tokens: { path: string; token: string }[] = [];
  for (const file of files) {
    const content = await readFile(path.join(options.root, file.path));
    const started = await download(`${endpoint}/blobs/upload`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ type: 1, name: file.name, contentLength: content.length, lastModifiedEpochSeconds: Math.floor(Date.now() / 1000) }),
    }).catch((error: unknown) => {
      throw new Error(redact(`the dataset upload could not start for ${file.path}: ${String(error)}`, [secret]));
    });
    if (!started.ok) {
      const text = redact(await started.text().catch(() => ''), [secret]);
      throw new Error(`Kaggle answered ${started.status} starting the upload of ${file.path}: ${text.slice(0, 300)}`);
    }
    const ticket = (await started.json()) as { token?: unknown; createUrl?: unknown };
    if (typeof ticket.token !== 'string' || typeof ticket.createUrl !== 'string') {
      throw new Error(`Kaggle's upload ticket for ${file.path} names no token and no URL`);
    }
    const put = await download(ticket.createUrl, { method: 'PUT', body: content }).catch((error: unknown) => {
      throw new Error(redact(`the bytes of ${file.path} could not be sent: ${String(error)}`, [secret]));
    });
    if (!put.ok) {
      throw new Error(`the storage service answered ${put.status} for ${file.path}, so the dataset is incomplete and was not created`);
    }
    tokens.push({ path: file.path, token: ticket.token });
  }

  const tree = directoryTree(tokens);
  const generated = await readsAsGenerated(options.root);
  const existing = await download(`${endpoint}/datasets/status/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}`, { headers: auth }).catch(() => null);
  const newVersion = existing !== null && existing.ok;
  const body = newVersion
    ? { versionNotes: `${options.title} · ${files.length} files`, files: tree.files, directories: tree.directories }
    : {
        ownerSlug: owner,
        slug,
        title: options.title,
        licenseName: options.license ?? 'CC-BY-4.0',
        isPrivate: true,
        subtitle: 'A generated Kepler demonstration set, uploaded so a GPU fit can read it',
        description: 'Written by the Kepler scene generator. Every episode is labelled generated in its own metadata.',
        files: tree.files,
        directories: tree.directories,
      };
  const created = await download(`${endpoint}/datasets${newVersion ? `/create/version/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}` : '/create/new'}`, {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).catch((error: unknown) => {
    throw new Error(redact(`the dataset could not be created: ${String(error)}`, [secret]));
  });
  const text = redact(await created.text().catch(() => ''), [secret]);
  if (!created.ok) {
    throw new Error(`Kaggle answered ${created.status} creating the dataset: ${text.slice(0, 300)}`);
  }
  const receipt = JSON.parse(text) as { ref?: unknown; url?: unknown; error?: unknown; hasError?: unknown };
  if (receipt.hasError === true || (typeof receipt.error === 'string' && receipt.error !== '')) {
    throw new Error(`Kaggle refused the dataset: ${String(receipt.error ?? 'no reason given')}`);
  }
  /**
   * A dataset that exists is not yet a dataset a kernel can attach.
   *
   * The create call returns before the service has indexed the slug, and a push in that window
   * answers 200 with `invalidDatasetSources`: the kernel then runs without the dataset and fits on
   * whatever it generates. Waiting for the status endpoint to answer is the difference between a
   * fit on this run's two hundred episodes and a fit on four.
   */
  let readable = false;
  for (let attempt = 0; attempt < 20 && !readable; attempt += 1) {
    const status = await download(`${endpoint}/datasets/status/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}`, { headers: auth }).catch(() => null);
    readable = status !== null && status.ok;
    if (!readable) await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  if (!readable) {
    throw new Error(`Kaggle created ${owner}/${slug} but did not make it readable within 40 s, so the kernel was not pushed; a push now would run without this run's dataset`);
  }
  return {
    ref: `${owner}/${slug}`,
    slug,
    url: typeof receipt.url === 'string' ? receipt.url : null,
    files: files.length,
    bytes,
    newVersion,
    generated,
  };
}
