/**
 * A sampled check for frozen video (A1).
 *
 * A camera can stop moving while its file keeps growing: the episode looks fine by duration and the
 * joints are still recorded, so nothing in the state or action columns catches it. Decoding a whole
 * video in the main process to find that is expensive and the beta does not ship ffmpeg, so this
 * checks a sample instead: one frame per second, each drawn small and hashed, and a run of identical
 * hashes is reported as an observation. The sentence always says "sampled", because a clean sample
 * is not proof that every frame moved.
 *
 * The sampler is split in two: `readFreeze` is arithmetic over hashes and is tested with a fake
 * hasher; `sampleVideoFreeze` is the browser half that seeks a detached video and hashes canvas
 * pixels, so it never moves the player a person is watching.
 */
export interface FreezeSample {
  /** Episode-local seconds the frame was taken at. */
  readonly at: number;
  /** A short hash of the frame, or null when that frame could not be read. */
  readonly hash: string | null;
}

export interface FreezeRun {
  readonly from: number;
  readonly to: number;
  /** How many samples share the same frame, including the first. */
  readonly samples: number;
}

export interface FreezeReading {
  readonly sampled: number;
  readonly unreadable: number;
  readonly runs: readonly FreezeRun[];
  readonly longest: FreezeRun | null;
  readonly sentence: string;
}

/**
 * What to do before reading a frame: seek when the video is somewhere else, wait for data when it is
 * already at the target but has none yet, and read immediately when it is already showing it.
 *
 * The last case is the first sample, when an episode starts at zero and setting currentTime to the
 * value it already holds fires no `seeked` event; waiting for one would time out and call a frame
 * that is right there unreadable.
 */
export function frameStep(current: number, target: number, readyState: number): 'seek' | 'wait' | 'read' {
  if (Math.abs(current - target) > 0.001) return 'seek';
  return readyState < 2 ? 'wait' : 'read';
}

/** One sample per `every` seconds across the span, never more than `max`, always at both ends. */
export function sampleTimes(from: number, to: number, every = 1, max = 60): number[] {
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return [];
  const length = to - from;
  const step = Math.max(1e-3, every, length / Math.max(1, max));
  const times: number[] = [];
  for (let at = from; at < to - 1e-6 && times.length < max; at += step) times.push(Math.round(at * 1000) / 1000);
  /** The end is always sampled: a frozen tail is the common case, and it would be the one missed. */
  if (times.length < max) times.push(Math.round(to * 1000) / 1000);
  else times[times.length - 1] = Math.round(to * 1000) / 1000;
  return times;
}

/** Runs of three or more consecutive samples with the same hash: the smallest run that is not noise. */
export function freezeRuns(samples: readonly FreezeSample[], minRun = 3): FreezeRun[] {
  const runs: FreezeRun[] = [];
  let start: FreezeSample | null = null;
  let last: FreezeSample | null = null;
  let count = 0;
  const close = (): void => {
    if (start !== null && last !== null && count >= minRun) runs.push({ from: start.at, to: last.at, samples: count });
    start = null;
    last = null;
    count = 0;
  };
  for (const sample of samples) {
    if (sample.hash === null) {
      close();
      continue;
    }
    if (start !== null && last !== null && sample.hash === last.hash) {
      last = sample;
      count += 1;
    } else {
      close();
      start = sample;
      last = sample;
      count = 1;
    }
  }
  close();
  return runs;
}

/** The reading a surface prints: what was sampled, what was found, and the word "sampled". */
export function readFreeze(samples: readonly FreezeSample[], every = 1): FreezeReading {
  const readable = samples.filter((sample) => sample.hash !== null).length;
  const unreadable = samples.length - readable;
  const runs = freezeRuns(samples);
  const longest = runs.reduce<FreezeRun | null>((worst, run) => (worst === null || run.to - run.from > worst.to - worst.from ? run : worst), null);
  const sampled = `Sampled ${String(samples.length)} frame${samples.length === 1 ? '' : 's'}, one every ${every.toFixed(every < 1 ? 1 : 0)} s${unreadable === 0 ? '' : ` (${String(unreadable)} could not be read)`}`;
  if (samples.length === 0) {
    return { sampled: 0, unreadable, runs, longest, sentence: 'No frames were sampled, so there is nothing to say about frozen video.' };
  }
  if (longest === null) {
    return { sampled: samples.length, unreadable, runs, longest, sentence: `${sampled}: no run of three identical frames. Sampled, not every frame.` };
  }
  return {
    sampled: samples.length,
    unreadable,
    runs,
    longest,
    sentence: `${sampled}: ${String(longest.samples)} consecutive samples from ${longest.from.toFixed(1)} s to ${longest.to.toFixed(1)} s are the same frame, so the camera looks frozen there. Sampled, not every frame.`,
  };
}

/** A 32-bit FNV-1a over the sampled pixels, as eight hex characters. */
export function hashPixels(data: Uint8ClampedArray): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < data.length; i += 1) {
    hash ^= data[i]!;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function once(element: HTMLVideoElement, event: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean): void => {
      if (done) return;
      done = true;
      element.removeEventListener(event, onEvent);
      resolve(ok);
    };
    const onEvent = (): void => finish(true);
    element.addEventListener(event, onEvent, { once: true });
    window.setTimeout(() => finish(false), timeoutMs);
  });
}

/**
 * The browser half: seek a detached copy of the camera file and hash small frames. Returns the
 * samples even when some seeks time out, so a partly readable file still gets an honest reading.
 */
export async function sampleVideoFreeze(url: string, from: number, to: number, options: { every?: number; max?: number } = {}): Promise<FreezeSample[]> {
  const every = options.every ?? 1;
  const times = sampleTimes(from, to, every, options.max ?? 45);
  if (times.length === 0) return [];
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  video.src = url;
  const ready = once(video, 'loadeddata', 4000);
  video.load();
  if (!(await ready)) return times.map((at) => ({ at, hash: null }));
  video.pause();
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 18;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) return times.map((at) => ({ at, hash: null }));
  const samples: FreezeSample[] = [];
  for (const at of times) {
    const step = frameStep(video.currentTime, at, video.readyState);
    if (step === 'seek') {
      video.currentTime = at;
      const seeked = once(video, 'seeked', 2500);
      if (!(await seeked)) {
        samples.push({ at, hash: null });
        continue;
      }
    } else if (step === 'wait') {
      const ready = once(video, 'loadeddata', 2500);
      if (!(await ready)) {
        samples.push({ at, hash: null });
        continue;
      }
    }
    try {
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      samples.push({ at, hash: hashPixels(context.getImageData(0, 0, canvas.width, canvas.height).data) });
    } catch {
      samples.push({ at, hash: null });
    }
  }
  video.removeAttribute('src');
  video.load();
  return samples;
}
