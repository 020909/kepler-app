/**
 * Launch: a result as an image to post (X, Reddit, a lab chat). 1200 × 675, Kepler's own colours,
 * the model and benchmark, the success rate with its 95% interval (or two models and the paired
 * verdict), whether the setup is verified, and a strip of the run's own episode frames, failures
 * first. Every number is the one Evaluate shows; nothing is added for the picture.
 */
export interface CardArm {
  readonly modelId: string;
  readonly rate: number;
  readonly low: number;
  readonly high: number;
}

export interface CardInput {
  readonly title: string;
  readonly subtitle: string;
  readonly arms: readonly CardArm[];
  /** For one model: "27 of 50 episodes". For two: the paired verdict and its numbers. */
  readonly verdict: string;
  readonly detail: string;
  readonly setup: string;
}

const pct = (value: number): string => `${Math.round(value * 100)}%`;

/** The words on the card, in order, so a test can check them without a canvas. */
export function cardLines(input: CardInput): string[] {
  return [
    input.title,
    input.subtitle,
    ...input.arms.map((arm) => `${arm.modelId} ${pct(arm.rate)} (${pct(arm.low)}–${pct(arm.high)})`),
    input.verdict,
    input.detail,
    input.setup,
  ];
}

const W = 1200;
const H = 675;

/** Draws the card; frames are images already loaded (video frames or PNGs), drawn in a strip. */
export function drawCard(context: CanvasRenderingContext2D, input: CardInput, frames: readonly CanvasImageSource[]): void {
  const css = getComputedStyle(document.documentElement);
  const token = (name: string, fallback: string): string => css.getPropertyValue(name).trim() || fallback;
  const canvas = token('--canvas', '#070709');
  const ink = token('--ink', '#ffffff');
  const body = token('--body', '#bcbdc6');
  const mute = token('--mute', '#87888f');
  const pass = token('--pass', '#7aae66');
  const font = '"Google Sans Flex", "Google Sans", system-ui, -apple-system, sans-serif';

  context.fillStyle = canvas;
  context.fillRect(0, 0, W, H);
  context.textBaseline = 'alphabetic';

  context.fillStyle = mute;
  context.font = `500 22px ${font}`;
  context.fillText('Kepler', 64, 72);

  context.fillStyle = ink;
  context.font = `500 40px ${font}`;
  context.fillText(input.title, 64, 140, W - 128);
  context.fillStyle = mute;
  context.font = `400 24px ${font}`;
  context.fillText(input.subtitle, 64, 180, W - 128);

  if (input.arms.length === 1) {
    const arm = input.arms[0]!;
    context.fillStyle = ink;
    context.font = `500 112px ${font}`;
    context.fillText(pct(arm.rate), 64, 318);
    const width = context.measureText(pct(arm.rate)).width;
    context.fillStyle = body;
    context.font = `400 30px ${font}`;
    context.fillText(`95% interval ${pct(arm.low)}–${pct(arm.high)}`, 64 + width + 32, 290);
    context.fillStyle = mute;
    context.fillText(input.verdict, 64 + width + 32, 330);
  } else {
    context.fillStyle = ink;
    context.font = `500 44px ${font}`;
    context.fillText(input.verdict, 64, 262, W - 128);
    input.arms.forEach((arm, i) => {
      const y = 316 + i * 44;
      context.fillStyle = body;
      context.font = `400 26px ${font}`;
      context.fillText(arm.modelId, 64, y, 560);
      context.fillStyle = ink;
      context.fillText(pct(arm.rate), 660, y);
      context.fillStyle = mute;
      context.fillText(`${pct(arm.low)}–${pct(arm.high)}`, 760, y);
    });
  }
  context.fillStyle = mute;
  context.font = `400 22px ${font}`;
  context.fillText(input.detail, 64, 414, W - 128);

  const shown = frames.slice(0, 6);
  const gap = 12;
  const size = (W - 128 - gap * 5) / 6;
  shown.forEach((frame, i) => {
    const x = 64 + i * (size + gap);
    context.save();
    context.beginPath();
    context.roundRect?.(x, 448, size, size * 0.75, 12);
    context.clip();
    context.drawImage(frame, x, 448, size, size * 0.75);
    context.restore();
  });

  context.fillStyle = input.setup.startsWith('Verified') ? pass : mute;
  context.font = `400 20px ${font}`;
  context.fillText(input.setup, 64, H - 40);
  context.fillStyle = mute;
  context.textAlign = 'right';
  context.fillText(input.arms.length > 1 ? 'same starts for both · paired test' : 'every episode recorded · 95% interval', W - 64, H - 40);
  context.textAlign = 'left';
}

/** First frames of up to six episode videos, as images; videos that do not load are skipped. */
export async function episodeFrames(urls: readonly string[]): Promise<CanvasImageSource[]> {
  const loaded = await Promise.all(
    urls.slice(0, 6).map(
      (url) =>
        new Promise<HTMLVideoElement | null>((resolve) => {
          const video = document.createElement('video');
          video.muted = true;
          video.crossOrigin = 'anonymous';
          video.preload = 'auto';
          const done = (ok: boolean): void => resolve(ok ? video : null);
          const timer = window.setTimeout(() => done(false), 4000);
          video.addEventListener('loadeddata', () => {
            video.currentTime = Math.min(1, (video.duration || 2) / 2);
          });
          video.addEventListener('seeked', () => {
            window.clearTimeout(timer);
            done(true);
          });
          video.addEventListener('error', () => {
            window.clearTimeout(timer);
            done(false);
          });
          video.src = url;
        }),
    ),
  );
  return loaded.filter((video): video is HTMLVideoElement => video !== null);
}

/** Draws the card and saves it as a PNG through the browser's own download. */
export async function saveCard(input: CardInput, frameUrls: readonly string[], fileName: string): Promise<void> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('this window cannot draw an image');
  drawCard(context, input, await episodeFrames(frameUrls));
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (blob === null) throw new Error('the image could not be made');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}
