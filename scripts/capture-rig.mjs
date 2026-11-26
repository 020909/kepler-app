#!/usr/bin/env node
/**
 * Renders the rig panel at each size and reads every cell back out of the same frame.
 *
 * The panel is the Record station's body, and the station is reached by pressing `Record` on the
 * rail — not by a hash, which would be a capture of a fixture rather than of the surface a person
 * opens. `connect rig` is pressed for the same reason: the cells that fill are the ones the rig
 * answered, and a frame taken without that press would show the grey board and prove nothing.
 *
 * The interpreter is named here because the rig is python and a hidden harness has built no
 * environment of its own; the panel's own refusal is what a stranger sees, and it is captured too.
 *
 *   ~/.capy/work/kepler-mutex.sh kepl81-rig-render node scripts/capture-rig.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-rig-render-${process.pid}`);
app.setPath('userData', USER_DATA);
app.disableHardwareAcceleration();

/**
 * The application's own main process, required before anything is ready.
 *
 * It has to be the real one — a harness that invents an answer would be a capture of the harness —
 * and it has to be loaded this early because it registers the media protocol, which Electron
 * refuses once the application is ready. It is CommonJS, so it is required rather than imported.
 */
process.env['KEPLER_HIDDEN'] = '1';
createRequire(import.meta.url)(path.resolve(import.meta.dirname, '../out/main/index.js'));

/**
 * The window the application made for itself.
 *
 * It paints: the board capture from this window decodes to a hundred and twenty six distinct
 * colours, which is a screenshot of a real surface. A second offscreen window of the harness's own
 * came back black, because an offscreen window nobody has shown never lays its page out — so the
 * application's own window is the one this harness drives, and it is left alone rather than
 * destroyed (destroying it takes Electron down before the handlers are usable).
 */
async function applicationWindow() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const [first] = BrowserWindow.getAllWindows();
    if (first !== undefined && !first.isDestroyed()) return first;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('the application made no window');
}

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;
const outputDir = path.resolve(process.argv[2] ?? 'renders/rig');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    return {
      station: text('#station-title'),
      state: document.querySelector('[data-rig-panel]')?.getAttribute('data-rig-panel') ?? null,
      kind: text('[data-rig-kind]'),
      cells: [...document.querySelectorAll('[data-cell]')].map((cell) => ({
        key: cell.getAttribute('data-cell'),
        state: cell.getAttribute('data-cell-state'),
        label: cell.querySelector('.rig-cell-label')?.textContent ?? null,
        reading: cell.querySelector('.rig-cell-reading')?.textContent ?? null,
        fix: cell.querySelector('.rig-cell-fix')?.textContent ?? null,
      })),
      verdict: text('[data-rig-verdict]'),
      drift: text('[data-rig-drift]'),
      facts: [...document.querySelectorAll('[data-fact]')].map((fact) => ({
        key: fact.getAttribute('data-fact'),
        value: fact.querySelector('.rig-fact-value')?.textContent ?? null,
      })),
      refusal: text('[data-rig-refusal]'),
      strip: {
        state: document.querySelector('[data-capture-strip]')?.getAttribute('data-capture-strip') ?? null,
        count: text('[data-capture-count]'),
        badge: text('[data-capture-badge]'),
        bus: text('[data-capture-bus]'),
        policy: text('[data-capture-policy]'),
        sentence: text('[data-capture-sentence]'),
        frame: document.querySelector('[data-capture-frame]')?.getAttribute('src') ?? null,
        refusal: text('[data-capture-refusal]'),
      },
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    const window = await applicationWindow();
    await sleep(1200);
    const webContents = window.webContents;
    /**
     * A hidden window is throttled: the first paint lands and every capture after it returns that
     * same frame, byte for byte, whatever the page is now showing. Two renders of two different
     * states came back with one sha, which is how this was found. Painting is turned back on and a
     * one pixel resize forces a layout and a paint before each shot.
     */
    webContents.setBackgroundThrottling(false);
    /**
     * A hidden window is throttled, and a throttled window hands back the last frame it painted:
     * two captures of two different surfaces come back byte for byte identical, which reads as a
     * capture that worked. Painting is turned back on and a resize forces one before every shot.
     */
    webContents.setBackgroundThrottling(false);
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');

    // The person's path to this surface: the rail, then the button.
    await webContents.executeJavaScript(`document.querySelector('[data-station="record"]')?.click()`);
    await sleep(SETTLE_MS);
    await webContents.executeJavaScript(`document.querySelector('[data-rig-connect]')?.click()`);
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const settled = await webContents.executeJavaScript(
        `document.querySelectorAll('[data-cell-state="wait"]').length === 0 || document.querySelector('[data-rig-refusal]') !== null`,
      );
      if (settled) break;
      await sleep(100);
    }
    await sleep(SETTLE_MS);

    // The strip is a second press: it is the live feed during a take, and a frame without it would
    // be a board with a strip that never started.
    await webContents.executeJavaScript(`document.querySelector('[data-capture-toggle]')?.click()`);
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const running = await webContents.executeJavaScript(
        `document.querySelector('[data-capture-frame]') !== null || document.querySelector('[data-capture-refusal]') !== null`,
      );
      if (running) break;
      await sleep(100);
    }
    await sleep(SETTLE_MS);

    mkdirSync(outputDir, { recursive: true });
    const written = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      webContents.invalidate();
      // A resize forces the compositor to produce a frame even where it had decided not to.
      window.setContentSize(size.width, size.height - 1);
      await sleep(80);
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `rig-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, frame: await probe(webContents) });

    }
    // The probe is written beside the frames, so a reader of the render can see the values the
    // picture was drawn from rather than inferring them from pixels.
    writeFileSync(path.join(outputDir, 'rig-probe.json'), `${JSON.stringify(written, null, 2)}\n`);
    console.log(`KEPLER_RIG=${JSON.stringify(written.map((one) => ({ file: one.file, frame: one.frame })))}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(0);
  } catch (error) {
    console.error('capture-rig: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
