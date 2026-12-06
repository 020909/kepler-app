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

/** A signed whole number of points with a real minus sign: "+4", "−27", "0". */
export function signedPoints(value: number): string {
  const rounded = Math.round(value);
  if (rounded === 0) return '0';
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded)}`;
}

/** One episode's frame on the card and whether that episode passed. */
export interface CardFrame {
  readonly url: string;
  readonly passed: boolean;
}

/** Six frames: up to three failures first (what a reader checks), then passes, then whatever is left. */
export function cardFrameOrder(frames: readonly CardFrame[]): CardFrame[] {
  const failed = frames.filter((frame) => !frame.passed);
  const passed = frames.filter((frame) => frame.passed);
  const head = [...failed.slice(0, 3), ...passed.slice(0, 6 - Math.min(3, failed.length))];
  return [...head, ...failed.slice(3)].slice(0, 6);
}

const W = 1200;
const H = 675;
const LEFT = 64;
const RIGHT = W - 64;

interface Palette {
  readonly canvas: string;
  readonly card: string;
  readonly ink: string;
  readonly body: string;
  readonly mute: string;
  readonly hairline: string;
  readonly pass: string;
  readonly fail: string;
}

/** The interval as a band on a 0–100% track, the rate as a dot: the same picture for every arm. */
function drawInterval(context: CanvasRenderingContext2D, colors: Palette, arm: CardArm, x: number, y: number, width: number): void {
  const at = (value: number): number => x + Math.max(0, Math.min(1, value)) * width;
  context.fillStyle = colors.hairline;
  context.beginPath();
  context.roundRect(x, y - 3, width, 6, 3);
  context.fill();
  context.fillStyle = colors.body;
  context.globalAlpha = 0.45;
  context.beginPath();
  context.roundRect(at(arm.low), y - 5, Math.max(4, at(arm.high) - at(arm.low)), 10, 5);
  context.fill();
  context.globalAlpha = 1;
  context.fillStyle = colors.ink;
  context.beginPath();
  context.arc(at(arm.rate), y, 8, 0, Math.PI * 2);
  context.fill();
}

/** A frame drawn square and centre-cropped (never stretched), with the episode's outcome as a dot. */
function drawFrame(context: CanvasRenderingContext2D, colors: Palette, frame: { readonly image: CanvasImageSource; readonly passed: boolean }, x: number, y: number, size: number): void {
  const image = frame.image as HTMLVideoElement & HTMLImageElement;
  const sourceW = image.videoWidth || image.naturalWidth || image.width || size;
  const sourceH = image.videoHeight || image.naturalHeight || image.height || size;
  const side = Math.min(sourceW, sourceH);
  context.save();
  context.beginPath();
  context.roundRect(x, y, size, size, 14);
  context.clip();
  context.fillStyle = colors.card;
  context.fillRect(x, y, size, size);
  context.drawImage(frame.image, (sourceW - side) / 2, (sourceH - side) / 2, side, side, x, y, size, size);
  context.restore();
  context.strokeStyle = colors.hairline;
  context.lineWidth = 1;
  context.beginPath();
  context.roundRect(x + 0.5, y + 0.5, size - 1, size - 1, 14);
  context.stroke();
  context.fillStyle = colors.canvas;
  context.beginPath();
  context.arc(x + 20, y + 20, 10, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = frame.passed ? colors.pass : colors.fail;
  context.beginPath();
  context.arc(x + 20, y + 20, 7, 0, Math.PI * 2);
  context.fill();
}

/** Draws the card; frames are images already loaded (video frames or PNGs) with their outcomes. */
export function drawCard(context: CanvasRenderingContext2D, input: CardInput, frames: readonly { readonly image: CanvasImageSource; readonly passed: boolean }[]): void {
  const css = getComputedStyle(document.documentElement);
  const token = (name: string, fallback: string): string => css.getPropertyValue(name).trim() || fallback;
  const colors: Palette = {
    canvas: token('--canvas', '#070709'),
    card: token('--card', '#131317'),
    ink: token('--ink', '#ffffff'),
    body: token('--body', '#bcbdc6'),
    mute: token('--mute', '#87888f'),
    hairline: 'rgba(255, 255, 255, 0.1)',
    pass: token('--pass', '#7aae66'),
    fail: token('--fail', '#e5484d'),
  };
  const font = '"Google Sans Flex", "Google Sans", system-ui, -apple-system, sans-serif';

  context.fillStyle = colors.canvas;
  context.fillRect(0, 0, W, H);
  context.textBaseline = 'alphabetic';

  context.fillStyle = colors.ink;
  context.font = `600 22px ${font}`;
  context.fillText('Kepler', LEFT, 68);
  context.fillStyle = colors.mute;
  context.font = `400 20px ${font}`;
  context.textAlign = 'right';
  context.fillText(input.subtitle, RIGHT, 68, 640);
  context.textAlign = 'left';

  context.fillStyle = colors.ink;
  context.font = `500 36px ${font}`;
  context.fillText(input.title, LEFT, 136, RIGHT - LEFT);

  if (input.arms.length === 1) {
    const arm = input.arms[0]!;
    context.fillStyle = colors.ink;
    context.font = `500 104px ${font}`;
    context.fillText(pct(arm.rate), LEFT - 4, 258);
    const width = context.measureText(pct(arm.rate)).width;
    const barX = LEFT + width + 48;
    context.fillStyle = colors.body;
    context.font = `400 24px ${font}`;
    context.fillText(input.verdict, barX, 196, RIGHT - barX);
    drawInterval(context, colors, arm, barX, 226, RIGHT - barX);
    context.fillStyle = colors.mute;
    context.font = `400 20px ${font}`;
    context.fillText(`95% interval ${pct(arm.low)}–${pct(arm.high)}`, barX, 262, RIGHT - barX);
  } else {
    context.fillStyle = colors.ink;
    context.font = `500 40px ${font}`;
    context.fillText(input.verdict, LEFT, 200, RIGHT - LEFT);
    input.arms.forEach((arm, i) => {
      const y = 250 + i * 44;
      context.fillStyle = colors.body;
      context.font = `400 22px ${font}`;
      context.fillText(arm.modelId, LEFT, y + 8, 380);
      drawInterval(context, colors, arm, 470, y, 440);
      context.fillStyle = colors.ink;
      context.textAlign = 'right';
      context.fillText(pct(arm.rate), 1010, y + 8);
      context.fillStyle = colors.mute;
      context.fillText(`${pct(arm.low)}–${pct(arm.high)}`, RIGHT, y + 8);
      context.textAlign = 'left';
    });
  }
  context.fillStyle = colors.mute;
  context.font = `400 20px ${font}`;
  context.fillText(input.detail, LEFT, 362, RIGHT - LEFT);

  const gap = 16;
  const size = (RIGHT - LEFT - gap * 5) / 6;
  frames.slice(0, 6).forEach((frame, i) => drawFrame(context, colors, frame, LEFT + i * (size + gap), 392, size));

  context.fillStyle = input.setup.startsWith('Verified') ? colors.pass : colors.mute;
  context.font = `400 18px ${font}`;
  context.fillText(input.setup, LEFT, H - 36);
  context.fillStyle = colors.mute;
  context.textAlign = 'right';
  context.fillText(input.arms.length > 1 ? 'Same starts for both · paired test · every episode recorded' : 'Every episode recorded · 95% interval', RIGHT, H - 36);
  context.textAlign = 'left';
}

/** A frame from early in each episode video (the start it faced), with its outcome; videos that do not load are skipped. */
export async function episodeFrames(frames: readonly CardFrame[]): Promise<{ image: CanvasImageSource; passed: boolean }[]> {
  const loaded = await Promise.all(
    cardFrameOrder(frames).map(
      (frame) =>
        new Promise<{ image: CanvasImageSource; passed: boolean } | null>((resolve) => {
          const video = document.createElement('video');
          video.muted = true;
          video.crossOrigin = 'anonymous';
          video.preload = 'auto';
          const done = (ok: boolean): void => resolve(ok ? { image: video, passed: frame.passed } : null);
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
          video.src = frame.url;
        }),
    ),
  );
  return loaded.filter((frame): frame is { image: CanvasImageSource; passed: boolean } => frame !== null);
}

/** Draws the card and saves it as a PNG through the browser's own download. */
export async function saveCard(input: CardInput, frames: readonly CardFrame[], fileName: string): Promise<void> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('this window cannot draw an image');
  drawCard(context, input, await episodeFrames(frames));
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (blob === null) throw new Error('the image could not be made');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}
