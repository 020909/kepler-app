/**
 * The update download: resumable, hash-checked and never installed by this module.
 *
 * A 419 MB dmg over a home connection will be interrupted. If a partial file exists, the request
 * asks for the remaining bytes; a server that ignores the range is not trusted, so the file is
 * truncated and fetched whole. The SHA-256 is checked after the last byte, and a mismatch deletes
 * the partial rather than leaving it to be installed.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, statSync, unlinkSync } from 'node:fs';
import { Readable } from 'node:stream';
import { spaceForDownload } from './check.ts';
import { pipeline } from 'node:stream/promises';

export interface DownloadOptions {
  readonly url: string;
  readonly dest: string;
  readonly sha256: string;
  readonly fetchImpl?: typeof fetch;
  readonly attempts?: number;
  /** Only a local test may allow http; the signed manifest must use https. */
  readonly allowInsecure?: boolean;
  /**
   * The size the manifest promised and the free space the caller read, so a download that cannot
   * fit is refused in a sentence about the disk instead of arriving as a hash mismatch at the last
   * megabyte. Both are optional: a caller that cannot read the disk still downloads and can still
   * fail honestly.
   */
  readonly expectedBytes?: number;
  readonly freeBytes?: number | null;
}

export interface DownloadResult {
  readonly ok: boolean;
  readonly resumed: boolean;
  readonly bytes: number;
  readonly sentence: string;
}

function sizeOf(file: string): number {
  return existsSync(file) ? statSync(file).size : 0;
}

async function hashOf(file: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

export async function downloadUpdate(options: DownloadOptions): Promise<DownloadResult> {
  if (options.allowInsecure !== true && !options.url.startsWith('https://')) {
    return { ok: false, resumed: false, bytes: 0, sentence: 'refusing an update over anything but https' };
  }
  if (options.expectedBytes !== undefined && options.freeBytes !== undefined) {
    const room = spaceForDownload(options.expectedBytes, options.freeBytes ?? null);
    if (!room.ok) return { ok: false, resumed: false, bytes: 0, sentence: room.sentence };
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const attempts = options.attempts ?? 2;
  let lastError = 'the download did not start';
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const have = sizeOf(options.dest);
    const headers: Record<string, string> = have > 0 ? { Range: `bytes=${have}-` } : {};
    let response: Response;
    try {
      response = await fetchImpl(options.url, { headers });
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      continue;
    }
    if (!response.ok) {
      lastError = `the server answered ${response.status}`;
      continue;
    }
    if (options.allowInsecure !== true && !response.url.startsWith('https://')) {
      return { ok: false, resumed: false, bytes: have, sentence: `the update redirected to ${response.url}, which is not https` };
    }
    const resumed = have > 0 && response.status === 206;
    if (!resumed) {
      // A 200 to a ranged request means the server ignored the range: start from zero.
      if (have > 0) unlinkSync(options.dest);
    }
    if (response.body === null) {
      lastError = 'the server sent no body';
      continue;
    }
    try {
      await pipeline(Readable.fromWeb(response.body as never), createWriteStream(options.dest, { flags: resumed ? 'a' : 'w' }));
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      continue;
    }
    const bytes = sizeOf(options.dest);
    const digest = await hashOf(options.dest);
    if (digest !== options.sha256.toLowerCase()) {
      unlinkSync(options.dest);
      return { ok: false, resumed, bytes, sentence: `the download hashes to ${digest}, not ${options.sha256}; the partial file is deleted` };
    }
    return { ok: true, resumed, bytes, sentence: `${resumed ? 'resumed' : 'downloaded'} ${bytes} bytes and matched the published SHA-256` };
  }
  return { ok: false, resumed: false, bytes: sizeOf(options.dest), sentence: `the download failed after ${attempts} attempt(s): ${lastError}` };
}