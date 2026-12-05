/**
 * A media protocol, so a video's pixels can be read.
 *
 * Chromium treats `file://` as an opaque origin: a `<video>` playing one is usable on screen but
 * drawing it into a canvas taints the canvas, and a tainted canvas throws the moment anything
 * reads it back. That is exactly what a thumbnail does, so the frame cannot come from a `file://`
 * URL however well the camera wall plays one.
 *
 * `kepler-media://` is a real origin, registered as standard and secure and able to answer range
 * requests, so seeking and `toDataURL` both work without weakening the window: no
 * `allow-file-access-from-files`, no disabled web security.
 *
 * Requests are answered from disk with byte ranges because a dataset video is measured in
 * gigabytes and a decoder asks for a window of it rather than the whole file.
 *
 * Two gates sit in front of this handler and neither is visible in this file. The first is the
 * page's content security policy: until `media-src`, `img-src` and `connect-src` name this
 * scheme, Chromium refuses the request before it is ever made, no log line here is printed, and
 * the wiring looks broken when it is not. The second is the origin: the page is served from
 * `file://`, so a video from any other scheme is cross origin to it and a canvas that draws one
 * cannot be exported. Both were found by measuring, and a change here that breaks a frame should
 * read those two before reading this.
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import path from 'node:path';
import { MEDIA_SCHEME, mediaUrl } from '../../shared/media.ts';

export { MEDIA_SCHEME, mediaUrl };

/** The path a request names, or null when it names something that is not an absolute file. */
export function mediaPath(requestUrl: string): string | null {
  const url = new URL(requestUrl);
  if (url.host !== 'local') return null;
  const decoded = decodeURIComponent(url.pathname);
  if (!path.isAbsolute(decoded)) return null;
  return decoded;
}

/** `bytes=start-end`, as the decoder asks for it. Open ended ranges are the common case. */
export interface ByteRange {
  readonly start: number;
  readonly end: number;
}

export function parseRange(header: string | null, size: number): ByteRange | null {
  if (header === null) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (match === null) return null;
  const start = match[1] === '' ? null : Number(match[1]);
  const end = match[2] === '' ? null : Number(match[2]);
  if (start === null && end === null) return null;
  /** A suffix range (`bytes=-500`) means the last 500 bytes. */
  if (start === null) {
    const length = Math.min(size, end ?? 0);
    return { start: size - length, end: size - 1 };
  }
  const last = end === null ? size - 1 : Math.min(end, size - 1);
  if (start > last || start >= size) return null;
  return { start, end: last };
}

export interface MediaAnswer {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: ReadableStream | null;
}

/**
 * A page is served from `file://`, which is its own opaque origin, so a video from this scheme is
 * cross origin to it and every frame drawn from one would taint the canvas. A wildcard is enough
 * here and leaks nothing: the only files this scheme will ever answer for are absolute paths a
 * local process asked it for, and the answer carries no cookie and no credentials.
 */
const CORS: Readonly<Record<string, string>> = { 'Access-Control-Allow-Origin': '*' };

/** The answer for one request, read from disk. Kept as a function so it can be tested without Electron. */
export async function answerMedia(request: { url: string; headers: Record<string, string> }): Promise<MediaAnswer> {
  const file = mediaPath(request.url);
  if (file === null) {
    return { status: 404, headers: {}, body: null };
  }
  /**
   * Beta security review: the scheme answers video and pictures only. It served any file on disk to
   * any page with CORS open; Kepler's own window asks only for these, so nothing else is answered.
   */
  if (!MEDIA_TYPES.has(path.extname(file).toLowerCase())) {
    return { status: 403, headers: {}, body: null };
  }
  const info = await stat(file).catch(() => null);
  if (info === null || !info.isFile()) {
    return { status: 404, headers: {}, body: null };
  }

  const type = typeOf(file);
  const range = parseRange(request.headers['range'] ?? null, info.size);
  if (range === null) {
    return {
      status: 200,
      headers: { ...CORS, 'Content-Type': type, 'Content-Length': String(info.size), 'Accept-Ranges': 'bytes' },
      body: Readable.toWeb(createReadStream(file)) as ReadableStream,
    };
  }
  return {
    status: 206,
    headers: {
      'Content-Type': type,
      'Content-Length': String(range.end - range.start + 1),
      'Content-Range': `bytes ${range.start}-${range.end}/${info.size}`,
      'Accept-Ranges': 'bytes',
      ...CORS,
    },
    body: Readable.toWeb(createReadStream(file, { start: range.start, end: range.end })) as ReadableStream,
  };
}

const MEDIA_TYPES: ReadonlySet<string> = new Set(['.mp4', '.m4v', '.webm', '.png', '.jpg', '.jpeg']);

function typeOf(file: string): string {
  const extension = path.extname(file).toLowerCase();
  if (extension === '.mp4' || extension === '.m4v') return 'video/mp4';
  if (extension === '.webm') return 'video/webm';
  if (extension === '.png') return 'image/png';
  if (extension === '.jpg' || extension === '.jpeg') return 'image/jpeg';
  return 'application/octet-stream';
}
