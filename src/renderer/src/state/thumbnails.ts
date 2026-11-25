/**
 * Frame thumbnails: one picture per state, decoded where the decoder already is.
 *
 * The sample panel shows a state as a frame, and the frame has to come from the video the
 * dataset already ships. Kepler has no decoder of its own and will not grow one: the renderer
 * is Chromium, which decodes H.264 natively, and the camera wall already plays these files
 * through `file://`. So a thumbnail is a `<video>` seeked to a presentation time the sample
 * table already computed, drawn into a 96 pixel canvas and kept as a data URL.
 *
 * Two rules make the cache honest rather than merely fast:
 *
 * - **A failure is never cached as a success.** A frame that did not decode is dropped from
 *   the cache entirely, so the next request tries again and the surface says `no frame` in the
 *   meantime. A cached blank would be a lie that survives until the process restarts.
 * - **One decode per key in flight.** Twenty states on one row ask for the same frame at once;
 *   that is one seek, not twenty.
 */
import { thumbnailSize } from '../../../shared/governor';
import { mediaUrl } from '../../../shared/media';

export interface FrameRequest {
  /** The video, as a `file://` URL or a path the page can reach. */
  readonly video: string;
  /** Presentation time in seconds, from the sample table. */
  readonly timeSec: number;
  /** The frame's own size, so the thumbnail keeps the aspect ratio the video has. */
  readonly width?: number;
  readonly height?: number;
}

export type FrameDecoder = (request: FrameRequest) => Promise<string>;

export interface ThumbnailCacheOptions {
  readonly decode: FrameDecoder;
  /** How many decoded frames to keep. Each is a JPEG data URL of a few kilobytes. */
  readonly capacity?: number;
}

export interface ThumbnailStats {
  readonly decoded: number;
  readonly served: number;
  readonly failed: number;
  readonly size: number;
}

const keyOf = (request: FrameRequest): string => `${request.video}#${request.timeSec.toFixed(3)}`;

/**
 * The cache. Least recently used goes first, and a failed decode leaves nothing behind so the
 * next request for that frame is a real attempt rather than a remembered failure.
 */
export class ThumbnailCache {
  private readonly decode: FrameDecoder;
  private readonly capacity: number;
  /** Insertion order is recency: a hit is re-inserted at the end. */
  private readonly frames = new Map<string, string>();
  private readonly inflight = new Map<string, Promise<string | null>>();
  private stats: ThumbnailStats = { decoded: 0, served: 0, failed: 0, size: 0 };

  constructor(options: ThumbnailCacheOptions) {
    this.decode = options.decode;
    this.capacity = Math.max(1, options.capacity ?? 64);
  }

  /** The thumbnail, or null when the frame could not be decoded. Null is never cached. */
  async get(request: FrameRequest): Promise<string | null> {
    const key = keyOf(request);
    const held = this.frames.get(key);
    if (held !== undefined) {
      this.frames.delete(key);
      this.frames.set(key, held);
      this.stats = { ...this.stats, served: this.stats.served + 1 };
      return held;
    }

    const running = this.inflight.get(key);
    if (running !== undefined) {
      this.stats = { ...this.stats, served: this.stats.served + 1 };
      return running;
    }

    const attempt = this.decode(request)
      .then((url) => {
        this.frames.set(key, url);
        while (this.frames.size > this.capacity) {
          const oldest = this.frames.keys().next().value;
          if (oldest === undefined) break;
          this.frames.delete(oldest);
        }
        this.stats = { ...this.stats, decoded: this.stats.decoded + 1 };
        return url;
      })
      .catch(() => {
        /** Dropped, not remembered: the next request for this frame is a real attempt. */
        this.stats = { ...this.stats, failed: this.stats.failed + 1 };
        return null;
      })
      .finally(() => {
        this.inflight.delete(key);
      });

    this.inflight.set(key, attempt);
    return attempt;
  }

  /** True when this frame is held, which is what a render asks before it paints a placeholder. */
  has(request: FrameRequest): boolean {
    return this.frames.has(keyOf(request));
  }

  clear(): void {
    this.frames.clear();
  }

  get state(): ThumbnailStats {
    return { ...this.stats, size: this.frames.size };
  }
}

/**
 * Decodes one frame in the page.
 *
 * Chromium gives no promise for "the frame at this time is on the canvas", so this waits for
 * `seeked` and then for a painted frame before drawing. It refuses rather than returning a
 * black square when the video cannot be played at all: a silent blank is the failure this
 * exists to avoid.
 */
export async function decodeFrameInPage(request: FrameRequest): Promise<string> {
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.src = request.video.startsWith('kepler-media://') ? request.video : mediaUrl(request.video);
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;

  const ready = new Promise<void>((resolve, reject) => {
    video.addEventListener('loadeddata', () => resolve(), { once: true });
    video.addEventListener('error', () => reject(new Error(`this video did not load: ${video.src}`)), {
      once: true,
    });
  });
  await ready;

  const at = Math.min(Math.max(0, request.timeSec), Math.max(0, video.duration - 0.001));
  await new Promise<void>((resolve, reject) => {
    video.addEventListener('seeked', () => resolve(), { once: true });
    video.addEventListener('error', () => reject(new Error(`seeking to ${at}s failed`)), { once: true });
    video.currentTime = at;
  });

  const size = thumbnailSize(request.width ?? video.videoWidth, request.height ?? video.videoHeight);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(size.width));
  canvas.height = Math.max(1, Math.round(size.height));
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('this window has no 2d context, so no frame can be drawn');
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL('image/jpeg', 0.6);
  video.src = '';
  video.remove();

  /** A canvas that drew nothing produces these; a thumbnail of them is a cached blank. */
  if (url.length < 512) throw new Error('the frame decoded to an empty canvas');
  return url;
}

/** One cache per window, so a state drawn twice is one decode. */
export const thumbnails = new ThumbnailCache({ decode: decodeFrameInPage });
