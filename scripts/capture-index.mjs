#!/usr/bin/env node
/**
 * Renders the index in the corpus drawer: the ranked answer to a symptom, the change under each row,
 * the reason each row is there, and the rigs the answers came from.
 *
 * The profile is seeded with real rows — an attempt book, rig files, verdicts — by `seed-index.mjs`,
 * so the ranking in the frame is computed over the same records the application writes. Nothing here
 * is a hash fixture: the key a person presses opens the drawer, the text a person types goes over the
 * live channel, and the probe reads back what the main process answered.
 *
 *   ~/.capy/work/kepler-mutex.sh index-render npx electron scripts/capture-index.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-index-render-${process.pid}`);
rmSync(USER_DATA, { recursive: true, force: true });
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

/**
 * The seed runs on the node binary, not on Electron's: `process.execPath` here is the Electron app,
 * and handing it a plain script starts a second app that waits for a window that never opens. That
 * mistake cost one capture fifteen minutes of silence, which is why the binary is named.
 */
const NODE = process.env['KEPLER_NODE'] ?? 'node';
execFileSync(
  NODE,
  ['--experimental-strip-types', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', path.resolve(import.meta.dirname, 'seed-index.mjs'), USER_DATA],
  { stdio: 'inherit', timeout: 120_000 },
);

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;

const outputDir = path.resolve(process.argv[2] ?? 'renders/KEPL-82/index');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    return {
      index: document.querySelector('[data-corpus-index]')?.getAttribute('data-corpus-index') ?? null,
      sentence: text('[data-corpus-index-sentence]'),
      method: text('[data-corpus-index-method]'),
      hits: [...document.querySelectorAll('[data-hit]')].map((row) => ({
        key: row.getAttribute('data-hit'),
        score: row.getAttribute('data-score'),
        change: row.querySelector('[data-hit-change]')?.textContent ?? null,
        defects: row.querySelector('[data-hit-defects]')?.textContent ?? null,
        because: row.querySelector('[data-hit-because]')?.textContent ?? null,
      })),
      rigs: [...document.querySelectorAll('[data-rig-line]')].map((row) => ({
        rig: row.getAttribute('data-rig-line'),
        line: row.textContent,
      })),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function ask(webContents, words) {
  await webContents.executeJavaScript(`(() => {
    const field = document.querySelector('[name="corpus-text"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(field, ${JSON.stringify(words)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(SETTLE_MS + 400);
}

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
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
    await window.loadFile(indexFile, { hash: 'launch=ready&adopt=none' });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await sleep(SETTLE_MS + 600);

    await webContents.executeJavaScript(
      `(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', metaKey: true, shiftKey: true, bubbles: true, cancelable: true })), true)`,
    );
    await sleep(SETTLE_MS);

    mkdirSync(outputDir, { recursive: true });
    for (const name of readdirSync(outputDir)) {
      if (name.startsWith('index-') && name.endsWith('.png')) rmSync(path.join(outputDir, name));
    }

    const written = [];
    const shoot = async (state) => {
      for (const size of SIZES) {
        window.setContentSize(size.width, size.height);
        await sleep(SETTLE_MS);
        const image = await webContents.capturePage();
        const png = image.toPNG();
        const file = path.join(outputDir, `index-${state}-${size.name}.png`);
        writeFileSync(file, png);
        const { width, height } = image.getSize();
        written.push({ file, width, height, bytes: png.length, state, probe: await probe(webContents) });
      }
      window.setContentSize(SIZES[0].width, SIZES[0].height);
      await sleep(SETTLE_MS);
    };

    await ask(webContents, 'joint lag');
    await shoot('symptom');

    await ask(webContents, 'quaternion');
    await shoot('nomatch');

    /**
     * The question the index exists for: which attempts are like the one on screen. The button lives on
     * a ranked row, so the frame is reached the way a person reaches it — ask something, then point at
     * a row in the answer.
     */
    await ask(webContents, 'device');
    await webContents.executeJavaScript(`([...document.querySelectorAll('[data-like]')][0]?.click(), true)`);
    await sleep(SETTLE_MS + 400);
    await shoot('like');

    console.log(`KEPLER_INDEX=${JSON.stringify(written, null, 2)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(NODE, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], { stdio: 'inherit' });
    app.exit(0);
  } catch (error) {
    console.error('capture-index: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
