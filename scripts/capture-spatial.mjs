#!/usr/bin/env node
/**
 * Renders the Visualise station's spatial view and reads what it is showing back
 * out of the page: the count, its denominator, the cap, the pose and the
 * sentence that says the cloud is synthetic — beside the frame it describes.
 *
 * Two states are captured on purpose. `filling` is the sweep mid revolution and
 * `complete` is the same pose with the whole revolution in, because a count that
 * is only ever read when the work is finished is not a count a person can see.
 *
 * The application's own main process is imported first, so the dataset the
 * station reads is read over the real bridge and the six stations are the six
 * stations. A harness that only loaded the renderer would prove nothing about it.
 *
 *   ~/.capy/work/kepler-mutex.sh spatial-render npx electron scripts/capture-spatial.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * The application's main process has to be imported before Electron is ready: it
 * registers a privileged scheme at module scope, and that call is only legal
 * before ready. So it is imported here, at the top of the file, with the hidden
 * flag set first, and the window it makes is destroyed once ours is up.
 */
process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

const USER_DATA = path.join(os.tmpdir(), `kepler-spatial-render-${process.pid}`);
app.setPath('userData', USER_DATA);
// A headless Mac has no GPU for an offscreen window, so WebGL comes from
// Chromium's software renderer. Without the flag it refuses a software context
// and this machine would report "no WebGL" while it can still draw.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 900;

const HOME = process.env.HOME ?? '';
const DATASET = process.env.KEPLER_DATASET ?? path.join(HOME, '.capy/work/kepler-datasets/libero');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const outputDir = path.resolve(process.argv[2] ?? 'renders/spatial');
// `sweep=slow` pins the fill rate so a screenshot can catch the surface mid
// revolution: a full one is over in about a second on this laptop.
const hash = `dataset=${DATASET}&adopt=none&sweep=slow&paint=hold`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

if (!existsSync(DATASET)) {
  console.error(`capture-spatial: no dataset at ${DATASET}`);
  process.exit(1);
}

/** Everything the surface says, read from the DOM rather than from the code. */
function probeSpatial(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const section = document.querySelector('[data-spatial]');
    const gl = (() => {
      const probe = document.createElement('canvas');
      const context = probe.getContext('webgl2') ?? probe.getContext('webgl');
      if (context === null) return { context: 'none' };
      const debug = context.getExtension('WEBGL_debug_renderer_info');
      return {
        context: context instanceof WebGL2RenderingContext ? 'webgl2' : 'webgl',
        renderer: debug ? context.getParameter(debug.UNMASKED_RENDERER_WEBGL) : context.getParameter(context.RENDERER),
      };
    })();
    const canvas = document.querySelector('.spatial-canvas');
    return {
      station: text('#station-title'),
      phase: section?.getAttribute('data-spatial-phase') ?? null,
      count: text('.spatial-count'),
      caption: text('.spatial-caption'),
      kept: section?.getAttribute('data-spatial-kept') ?? null,
      raw: section?.getAttribute('data-spatial-raw') ?? null,
      rays: section?.getAttribute('data-spatial-rays') ?? null,
      cap: section?.getAttribute('data-spatial-cap') ?? null,
      tool: section?.getAttribute('data-spatial-tool') ?? null,
      calls: section?.getAttribute('data-spatial-calls') ?? null,
      budget: text('.spatial-budget'),
      synthetic: text('.spatial-synthetic'),
      nodraw: text('.spatial-nodraw'),
      time: text('.spatial-time'),
      paint: (() => {
        if (canvas === null) return null;
        // Read the viewport back from inside the page: the drawing buffer is
        // here and the composited window is not the same thing.
        const scratch = document.createElement('canvas');
        scratch.width = canvas.width;
        scratch.height = canvas.height;
        const context = scratch.getContext('2d');
        context.drawImage(canvas, 0, 0);
        const { data, width, height } = context.getImageData(0, 0, scratch.width, scratch.height);
        let lit = 0;
        let chromatic = 0;
        for (let at = 0; at < data.length; at += 4) {
          const r = data[at];
          const g = data[at + 1];
          const b = data[at + 2];
          if (Math.abs(r - 7) > 2 || Math.abs(g - 8) > 2 || Math.abs(b - 10) > 2) lit += 1;
          if (b - r > 25) chromatic += 1;
        }
        const total = width * height;
        const first = [data[0], data[1], data[2], data[3]];
        const mid = [data[((height >> 1) * width + (width >> 1)) * 4], data[((height >> 1) * width + (width >> 1)) * 4 + 1], data[((height >> 1) * width + (width >> 1)) * 4 + 2], data[((height >> 1) * width + (width >> 1)) * 4 + 3]];
        return { width, height, litShare: +(lit / total).toFixed(4), chromaticPixels: chromatic, first, mid };
      })(),
      canvas:
        canvas === null
          ? null
          : (() => {
              const box = canvas.getBoundingClientRect();
              return {
                width: canvas.width,
                height: canvas.height,
                left: Math.round(box.left),
                top: Math.round(box.top),
                cssWidth: Math.round(box.width),
                cssHeight: Math.round(box.height),
              };
            })(),
      gl,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function settleUntil(webContents, want, limit = 400, every = 50) {
  for (let attempt = 0; attempt < limit; attempt += 1) {
    const phase = await webContents.executeJavaScript(
      `document.querySelector('[data-spatial]')?.getAttribute('data-spatial-phase') ?? null`,
    );
    if (phase === want) return true;
    await sleep(every);
  }
  return false;
}

app.whenReady().then(async () => {
  try {
    await sleep(200);
    for (const created of BrowserWindow.getAllWindows()) created.destroy();

    const window = new BrowserWindow({
      width: SIZES[0].width,
      height: SIZES[0].height,
      show: false,
      // Hidden, and not offscreen: an offscreen window on this machine composites
      // the DOM but not the WebGL layer, so a capture of it holds the badges and
      // no viewport. A window that is never shown is not on anybody's screen.
      show: false,
      webPreferences: {
        preload: path.resolve(import.meta.dirname, '../out/preload/index.js'),
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    const webContents = window.webContents;
    webContents.setFrameRate(60);
    // A shader that will not compile says so in the page's console and nowhere
    // else, so the harness keeps what the page says.
    webContents.on('console-message', (event) => {
      console.error(`page: ${event.level}: ${event.message ?? ''}`);
    });
    await window.loadFile(indexFile, { hash });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await webContents.executeJavaScript(`document.querySelector('[data-station="visualise"]')?.click()`);

    // The table has to settle before the viewport exists: it is the station's
    // evidence list and the viewport sits under it.
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const rows = await webContents.executeJavaScript(
        `document.querySelectorAll('.episode-row[data-episode]').length`,
      );
      if (rows > 0) break;
      await sleep(100);
    }

    mkdirSync(outputDir, { recursive: true });
    const written = [];

    const shoot = async (state) => {
      for (const size of SIZES) {
        window.setContentSize(size.width, size.height);
        await sleep(SETTLE_MS);
        // The viewport's own pixels are taken from the page as well as from the
        // window, because a hidden window's composited frame is not guaranteed to
        // carry a GPU layer on macOS and the viewport is what is being captured.
        // Read per size, or both sizes would hold the same picture.
        const canvasPng = await webContents.executeJavaScript(
          `document.querySelector('.spatial-canvas')?.toDataURL('image/png') ?? null`,
        );
        const image = await webContents.capturePage();
        const png = image.toPNG();
        const file = path.join(outputDir, `${state}-${size.name}.png`);
        writeFileSync(file, png);
        const { width, height } = image.getSize();
        if (typeof canvasPng === 'string' && canvasPng.startsWith('data:image/png')) {
          const viewportFile = path.join(outputDir, `${state}-${size.name}-viewport.png`);
          writeFileSync(viewportFile, Buffer.from(canvasPng.split(',')[1], 'base64'));
        }
        written.push({
          file: path.relative(process.cwd(), file),
          width,
          height,
          bytes: png.length,
          state,
          spatial: await probeSpatial(webContents),
        });
      }
    };

    // The two states are captured because the count has to hold in both: while
    // the revolution is arriving, and once it is in.
    const caught = await settleUntil(webContents, 'sweeping', 200, 15);
    if (caught) {
      await shoot('filling');
    } else {
      // A machine fast enough to finish the revolution before the probe looked
      // is a machine this state was not captured on, and that is said rather
      // than left as a set of renders that looks like two states.
      console.error('capture-spatial: the sweep finished before it could be caught filling');
    }
    const finished = await settleUntil(webContents, 'ready');
    if (!finished) throw new Error('the sweep never completed');
    await sleep(SETTLE_MS);
    await shoot('complete');

    // The DOM read is written beside the frames, so the numbers in a report are
    // the numbers that were on screen when the picture was taken.
    writeFileSync(path.join(outputDir, 'probe.json'), `${JSON.stringify(written, null, 2)}\n`);
    console.log(`KEPLER_SPATIAL_RENDER=${JSON.stringify(written, null, 2)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-spatial: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
