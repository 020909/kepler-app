// @vitest-environment node
/** A ranged download resumes, matches its hash, and deletes a tampered partial. */
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { downloadUpdate } from '../src/main/update/download.ts';

const payload = Buffer.alloc(300_000, 7);
const digest = createHash('sha256').update(payload).digest('hex');
const servers: ReturnType<typeof createServer>[] = [];

async function serve(): Promise<{ url: string; ranges: number[] }> {
  const ranges: number[] = [];
  const server = createServer((request, response) => {
    const range = request.headers.range;
    if (range === undefined) {
      response.writeHead(200, { 'Content-Length': payload.length });
      response.end(payload);
      return;
    }
    const start = Number(range.replace(/bytes=(\d+)-/, '$1'));
    ranges.push(start);
    response.writeHead(206, { 'Content-Range': `bytes ${start}-${payload.length - 1}/${payload.length}`, 'Content-Length': payload.length - start });
    response.end(payload.subarray(start));
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  return { url: `http://127.0.0.1:${address.port}/Kepler.dmg`, ranges };
}

afterEach(() => { for (const server of servers.splice(0)) server.close(); });

describe('the update download', () => {
  it('resumes a partial file and verifies the hash', async () => {
    const { url, ranges } = await serve();
    const dir = mkdtempSync(path.join(tmpdir(), 'kepler-dl-'));
    const dest = path.join(dir, 'Kepler.dmg');
    writeFileSync(dest, payload.subarray(0, 100_000));
    const result = await downloadUpdate({ url, dest, sha256: digest, allowInsecure: true });
    expect(result.ok).toBe(true);
    expect(result.resumed).toBe(true);
    expect(ranges).toEqual([100_000]);
    expect(readFileSync(dest).equals(payload)).toBe(true);
  });

  it('refuses http unless a test explicitly allows it', async () => {
    const { url } = await serve();
    const dir = mkdtempSync(path.join(tmpdir(), 'kepler-dl-'));
    const result = await downloadUpdate({ url, dest: path.join(dir, 'Kepler.dmg'), sha256: digest });
    expect(result.ok).toBe(false);
    expect(result.sentence).toContain('https');
  });

  it('refuses on the disk before fetching a byte, in a sentence about space', async () => {
    const { url, ranges } = await serve();
    const dir = mkdtempSync(path.join(tmpdir(), 'kepler-dl-'));
    const dest = path.join(dir, 'Kepler.dmg');
    const result = await downloadUpdate({ url, dest, sha256: digest, allowInsecure: true, expectedBytes: payload.length, freeBytes: 1_000 });
    expect(result.ok).toBe(false);
    expect(result.sentence).toContain('free some space');
    // Nothing was asked of the server and nothing was written: the refusal came before the fetch.
    expect(ranges).toEqual([]);
    expect(existsSync(dest)).toBe(false);
  });

  it('deletes a download that does not match its hash', async () => {
    const { url } = await serve();
    const dir = mkdtempSync(path.join(tmpdir(), 'kepler-dl-'));
    const dest = path.join(dir, 'Kepler.dmg');
    const result = await downloadUpdate({ url, dest, sha256: 'a'.repeat(64), allowInsecure: true });
    expect(result.ok).toBe(false);
    expect(existsSync(dest)).toBe(false);
  });
});
