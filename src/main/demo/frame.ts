/**
 * How long a frame takes to come out of a video, measured in the window that does the work.
 *
 * The sample panel shows a state as a picture, and the picture comes from Chromium decoding an
 * H.264 frame the sample table already located. This measures that decode rather than asserting
 * it, at the size the governor allows a thumbnail, and prints the machine's load beside it —
 * a number without the load it was taken at is a number that cannot be compared to another.
 */
import type { BrowserWindow } from 'electron';
import os from 'node:os';
import { readFile, writeFile } from 'node:fs/promises';
import { mediaUrl } from '../../shared/media.ts';
import path from 'node:path';

export interface FrameMark {
  /** Presentation seconds asked for. */
  readonly at: number;
  /** Milliseconds from the request to a data URL in hand. Null when it failed. */
  readonly ms: number | null;
  /** Bytes of the data URL, which is what the panel would hold in memory. */
  readonly bytes: number;
  /** The size the frame was drawn at. */
  readonly size: string;
  readonly error?: string;
}

export interface FrameRun {
  readonly video: string;
  readonly durationSec: number;
  readonly frames: readonly FrameMark[];
  readonly firstMs: number | null;
  readonly repeatMs: number | null;
  readonly load: readonly number[];
}

/**
 * Decodes frames in the page, through the same path the module uses: a `<video>`, a seek, a
 * canvas at the thumbnail size, and a JPEG data URL. Nothing here is a stub — if Chromium will
 * not play the file, this fails and says so.
 */
const DECODE = `(async ({ src, at, width, height }) => {
  const started = performance.now();
  const size = (w, h) => {
    const max = 96;
    const scale = Math.min(1, max / Math.max(w, h));
    return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
  };
  const video = document.createElement('video');
  /** Anonymous, so the answer's wildcard is what decides: without it a drawn frame is tainted. */
  video.crossOrigin = 'anonymous';
  video.src = src;
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  await new Promise((resolve, reject) => {
    video.addEventListener('loadeddata', resolve, { once: true });
    video.addEventListener('error', () => reject(new Error('the video did not load: ' + src)), { once: true });
  });
  const time = Math.min(Math.max(0, at), Math.max(0, video.duration - 0.001));
  await new Promise((resolve, reject) => {
    video.addEventListener('seeked', resolve, { once: true });
    video.addEventListener('error', () => reject(new Error('seeking to ' + time + 's failed')), { once: true });
    video.currentTime = time;
  });
  const box = size(width || video.videoWidth, height || video.videoHeight);
  const canvas = document.createElement('canvas');
  canvas.width = box.width;
  canvas.height = box.height;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('no 2d context in this window');
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL('image/jpeg', 0.6);
  video.src = '';
  video.remove();
  if (url.length < 512) throw new Error('the frame decoded to an empty canvas');
  return { ms: performance.now() - started, url, size: box.width + 'x' + box.height, duration: video.duration };
})(%s)`;

/** Four moments across the clip, asked twice so the second answer can be a cache in the app. */
const MOMENTS = [0, 0.5, 0.9, 1.4];

async function decodeAt(view: BrowserWindow, src: string, at: number): Promise<FrameMark & { url?: string }> {
  /**
   * The page catches its own failure and returns it as text. A rejection carried across the
   * boundary arrives as an object with nothing readable in it, which is a gap with no reason.
   */
  const page = `(async () => {
    try {
      return { ok: await ${DECODE.replace('%s', JSON.stringify({ src, at }))} };
    } catch (error) {
      return { fail: String((error && error.message) || error) };
    }
  })()`;
  const answer = (await view.webContents.executeJavaScript(page).catch((error: unknown) => ({
    fail: String(error),
  }))) as { ok?: { ms: number; url: string; size: string }; fail?: string };
  if (answer.ok === undefined) {
    return { at, ms: null, bytes: 0, size: '', error: answer.fail ?? 'the page returned nothing' };
  }
  return { at, ms: Math.round(answer.ok.ms * 10) / 10, bytes: answer.ok.url.length, size: answer.ok.size, url: answer.ok.url };
}

export async function runFrames(view: BrowserWindow, videoPath: string): Promise<FrameRun> {
  /**
   * The frame comes from the media protocol, not from a data URL and not from `file://`: only a
   * real origin lets a canvas hold the pixels afterwards, and a data URL of a dataset video would
   * be the whole file in memory.
   */
  const src = mediaUrl(videoPath);

  /** The bytes are fetched first: a video element's own error is the worst diagnostic there is. */
  const probe = (await view.webContents.executeJavaScript(
    `fetch(${JSON.stringify(src)}).then((r) => r.arrayBuffer().then((b) => r.status + ' ' + b.byteLength), (e) => 'fetch failed: ' + String(e))`,
  )) as string;
  console.log(`kepler-frame: probe ${probe}`);

  const marks: FrameMark[] = [];
  for (const at of MOMENTS) {
    const mark = await decodeAt(view, src, at);
    marks.push(mark);
    console.log(
      `kepler-frame: ${String(at).padStart(3)}s ${mark.ms === null ? 'GAP' : `${String(mark.ms).padStart(6)} ms`} ` +
        `${mark.size || ''} ${mark.bytes} bytes${mark.error === undefined ? '' : ` · ${mark.error}`}`,
    );
  }

  /** The same frame again, which is what a re-render costs once the cache has it. */
  const repeat = await decodeAt(view, src, 0.5);
  const firstMs = marks[0]?.ms ?? null;
  const load = os.loadavg().map((value) => Math.round(value * 100) / 100);
  const durationSec = 2;

  const run: FrameRun = {
    video: path.basename(videoPath),
    durationSec,
    frames: marks,
    firstMs,
    repeatMs: repeat.ms,
    load,
  };
  console.log(`kepler-frame: load ${load.join(' ')} (1, 5, 15 minutes)`);
  console.log(
    `kepler-frame: ${marks.filter((mark) => mark.ms !== null).length} of ${marks.length} frames decoded · ` +
      `repeat ${repeat.ms === null ? 'GAP' : `${repeat.ms} ms`} · ${(await readFile(videoPath)).length} bytes of video`,
  );
  const out = process.env['KEPLER_FRAME_OUT'];
  if (out !== undefined) await writeFile(out, `${JSON.stringify(run, null, 2)}\n`).catch(() => undefined);
  return run;
}
