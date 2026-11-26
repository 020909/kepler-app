#!/usr/bin/env node
/**
 * Renders the divergence ledger (spec 2.14) against two real episodes of the open folder.
 *
 * The window boots the application's own main process, so `kepler:events:read` is answered by the real
 * reader: both episodes' `observation.state` streams come off the dataset's own parquet, and the
 * segmentation, the warp and the sigma band are the shared code a test exercises. The pair is the
 * first two episodes the folder's index lists, which is what the station asks for.
 *
 *   ~/.capy/work/kepler-mutex.sh divergence-render npx electron scripts/capture-divergence.mjs [out]
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-divergence-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const DATASET = process.env['KEPLER_DIVERGENCE_DATASET'] ?? path.join(os.homedir(), '.capy/work/kepler-datasets/libero');
const SETTLE_MS = 800;

const outputDir = path.resolve(process.argv[2] ?? 'renders/KEPL-80');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    return {
      state: document.querySelector('[data-divergence]')?.getAttribute('data-divergence') ?? null,
      line: text('[data-divergence-line]'),
      meta: text('[data-divergence-meta]'),
      foot: text('[data-divergence-foot]'),
      left: [...document.querySelectorAll('[data-divergence-side="left"] [data-event]')].map((row) => row.getAttribute('data-event')),
      right: [...document.querySelectorAll('[data-divergence-side="right"] [data-event]')].map((row) => row.getAttribute('data-event')),
      rows: [...document.querySelectorAll('[data-ledger-row]')].map((row) => row.textContent),
      current: document.querySelector('[data-current="true"]')?.getAttribute('data-event') ?? null,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    if (!existsSync(path.join(DATASET, 'meta/info.json'))) throw new Error(`${DATASET} is not a v3 dataset`);
    mkdirSync(outputDir, { recursive: true });
    for (const created of BrowserWindow.getAllWindows()) created.destroy();

    const window = new BrowserWindow({
      width: SIZES[0].width,
      height: SIZES[0].height,
      show: false,
      webPreferences: {
        preload: path.resolve(import.meta.dirname, '../out/preload/index.js'),
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false,
        offscreen: true,
      },
    });
    const webContents = window.webContents;
    webContents.on('console-message', (event) => {
      if (event.level === 'error') console.log(`kepler-renderer: ${event.message}`);
    });

    await window.loadFile(indexFile, { hash: `launch=ready&adopt=none&dataset=${encodeURIComponent(DATASET)}` });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await sleep(SETTLE_MS + 2500);

    /** Replay is station five; `V` opens the ledger on it. */
    await webContents.executeJavaScript(
      `(window.dispatchEvent(new KeyboardEvent('keydown', { key: '5', metaKey: true, bubbles: true, cancelable: true })), true)`,
    );
    await sleep(SETTLE_MS + 600);
    await webContents.executeJavaScript(
      `(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', bubbles: true, cancelable: true })), true)`,
    );
    /**
     * The read is a parquet pass over two episodes, so the panel says `reading` until it lands. The
     * harness waits for the answer rather than for a fixed sleep, and names the wait when it times out.
     */
    for (let waited = 0; waited < 30_000; waited += 250) {
      const state = await webContents.executeJavaScript(
        `document.querySelector('[data-divergence]')?.getAttribute('data-divergence') ?? null`,
      );
      if (state !== null && state !== 'reading') break;
      await sleep(250);
    }

    const frames = [];
    const at = async (size, name) => {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const state = await probe(webContents);
      const file = path.join(outputDir, `${name}-${size.name}.png`);
      writeFileSync(file, (await webContents.capturePage()).toPNG());
      frames.push({ name, size: size.name, file: path.basename(file) });
      return state;
    };

    const drawn = await at(SIZES[0], 'divergence-ledger');
    await at(SIZES[1], 'divergence-ledger');

    /** `N`, the key that puts the index on the ledger's first row. */
    await webContents.executeJavaScript(
      `(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true })), true)`,
    );
    await sleep(600);
    const jumped = await at(SIZES[0], 'divergence-jumped');

    writeFileSync(path.join(outputDir, 'divergence-report.json'), JSON.stringify({ frames, drawn, jumped }, null, 2));
    console.log(JSON.stringify({ drawn, jumped }, null, 2));
  } catch (error) {
    console.error(`kepler-divergence: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  } finally {
    rmSync(USER_DATA, { recursive: true, force: true });
    app.quit();
  }
});
