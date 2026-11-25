#!/usr/bin/env node
/**
 * Renders the expectation: the two-line box on the launch surface, and the returned
 * row on the brief. One state per run, named by the hash; the row is read from the
 * frame it was captured in.
 *
 *   ~/.capy/work/kepler-mutex.sh expectation-render npx electron scripts/capture-expectation.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-expectation-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;

const HOME = process.env.HOME ?? '';
const root = process.env.KEPLER_FOSSILS ?? path.join(HOME, '.capy/work/e1/fossils/lab');
const outputDir = path.resolve(process.argv[2] ?? 'renders/expectation');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const row = document.querySelector('.expectation-row');
    const box = document.querySelector('.expectation');
    return {
      title: text('#station-title'),
      box: box === null ? null : {
        state: box.getAttribute('data-expectation'),
        line: text('[data-expectation-line]'),
        refusal: text('.expectation-refusal'),
      },
      row: row === null ? null : {
        verdict: row.getAttribute('data-expectation-verdict'),
        amber: row.getAttribute('data-amber'),
        sentence: text('.expectation-row-sentence'),
        ask: text('.expectation-row-ask'),
        confirm: text('.expectation-row-confirm'),
      },
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    if (!existsSync(root)) throw new Error(`no fossil folder at ${root}`);

    process.env['KEPLER_HIDDEN'] = '1';
    await import(path.resolve(import.meta.dirname, '../out/main/index.js'));
    await sleep(200);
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
    const state = process.env.KEPLER_EXPECTATION ?? 'box-typed';
    // A box state names what a person typed; a row state names what came back.
    const isBox = state.startsWith('box') || state === 'refused';
    const hash = isBox ? `entry=${state}&adopt=none` : `fossils=${encodeURIComponent(root)}&expectation=${state}&adopt=none`;
    await window.loadFile(indexFile, { hash });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    const station = isBox ? 'train' : 'evaluate';
    await webContents.executeJavaScript(`document.querySelector('[data-station="${station}"]')?.click()`);
    await sleep(SETTLE_MS + 600);

    mkdirSync(outputDir, { recursive: true });
    const written = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `expectation-${state}-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, expectation: await probe(webContents) });
    }

    console.log(`KEPLER_EXPECTATION=${JSON.stringify(written)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-expectation: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
