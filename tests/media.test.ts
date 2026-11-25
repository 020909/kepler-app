// @vitest-environment node
/**
 * The media protocol's own logic: a path, a range, and a file on disk.
 *
 * This is the half of the thumbnail path that can be measured without a window. The decode needs
 * Chromium; the bytes it asks for do not, and a range served wrongly is a frame that never
 * arrives with an error nobody can read.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { answerMedia, mediaPath, parseRange } from '../src/main/media/index.ts';
import { mediaUrl } from '../src/shared/media.ts';

let workspace: string;
let file: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-media-'));
  file = path.join(workspace, 'clip.mp4');
  await writeFile(file, Buffer.from(Array.from({ length: 1000 }, (_, at) => at % 251)));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('the url', () => {
  it('names an absolute path and survives a space in it', () => {
    const url = mediaUrl('/Users/aly/my clip.mp4');
    expect(url.startsWith('kepler-media://local/Users/aly/')).toBe(true);
    expect(mediaPath(url)).toBe('/Users/aly/my clip.mp4');
  });

  it('refuses a url this scheme does not answer for', () => {
    expect(mediaPath('kepler-media://elsewhere/Users/aly/clip.mp4')).toBeNull();
    expect(mediaPath('file:///Users/aly/clip.mp4')).toBeNull();
  });

  it('normalises a path rather than letting it climb out as a relative one', () => {
    /** The scheme answers absolute paths by design; `..` resolves, it does not escape. */
    expect(mediaPath('kepler-media://local/Users/aly/../../etc/hosts')).toBe('/etc/hosts');
  });
});

describe('the answer', () => {
  it('serves the whole file when no range is asked for', async () => {
    const answer = await answerMedia({ url: mediaUrl(file), headers: {} });
    expect(answer.status).toBe(200);
    expect(answer.headers['Content-Type']).toBe('video/mp4');
    expect(answer.headers['Content-Length']).toBe('1000');
    expect(answer.headers['Accept-Ranges']).toBe('bytes');
    /** A page served from `file://` is another origin, so a drawn frame is tainted without this. */
    expect(answer.headers['Access-Control-Allow-Origin']).toBe('*');
  });

  it('serves a byte range, which is what a decoder seeks with', async () => {
    const answer = await answerMedia({ url: mediaUrl(file), headers: { range: 'bytes=100-199' } });
    expect(answer.status).toBe(206);
    expect(answer.headers['Content-Range']).toBe('bytes 100-199/1000');
    expect(answer.headers['Content-Length']).toBe('100');
  });

  it('serves an open ended range and a suffix range', async () => {
    const open = await answerMedia({ url: mediaUrl(file), headers: { range: 'bytes=900-' } });
    expect(open.headers['Content-Range']).toBe('bytes 900-999/1000');
    const suffix = await answerMedia({ url: mediaUrl(file), headers: { range: 'bytes=-100' } });
    expect(suffix.headers['Content-Range']).toBe('bytes 900-999/1000');
  });

  it('answers 404 rather than a body when the file is not there', async () => {
    const answer = await answerMedia({ url: mediaUrl(path.join(workspace, 'nothing.mp4')), headers: {} });
    expect(answer.status).toBe(404);
    expect(answer.body).toBeNull();
  });
});

describe('the range header', () => {
  it('treats a malformed or out of range request as no range at all', () => {
    expect(parseRange('bytes=abc', 1000)).toBeNull();
    expect(parseRange('bytes=1000-1200', 1000)).toBeNull();
    expect(parseRange(null, 1000)).toBeNull();
    expect(parseRange('bytes=0-9999', 1000)).toEqual({ start: 0, end: 999 });
  });
});
