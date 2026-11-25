#!/usr/bin/env node
/**
 * Renders the review queue: the four bands the record can produce, the feed beside them, and the
 * sentence a panel with no folder open gives.
 *
 *   ~/.capy/work/kepler-mutex.sh review-render npx electron scripts/capture-review.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-review-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;

const outputDir = path.resolve(process.argv[2] ?? 'renders/review');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const rows = [...document.querySelectorAll('[data-review-row]')];
    const reasons = [...document.querySelectorAll('[data-reason]')].map((button) => button.getAttribute('data-reason'));
    const feed = [...document.querySelectorAll('[data-feed]')];
    return {
      review: document.querySelector('[data-review]')?.getAttribute('data-review') ?? null,
      summary: text('[data-review-summary]'),
      empty: text('[data-review-empty]'),
      absence: text('[data-feed-absence]'),
      reasons,
      rows: rows.map((row) => ({
        id: row.getAttribute('data-review-row'),
        kind: row.getAttribute('data-kind'),
        band: row.getAttribute('data-band'),
        glyph: row.querySelector('.review-glyph')?.getAttribute('data-glyph') ?? null,
        name: row.querySelector('.review-name')?.textContent ?? null,
        state: row.querySelector('.review-state')?.textContent ?? null,
      })),
      feed: feed.map((entry) => ({
        kind: entry.getAttribute('data-feed'),
        line: entry.querySelector('.review-line')?.textContent ?? null,
        at: entry.querySelector('.review-at')?.textContent ?? null,
      })),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function open(webContents) {
  await webContents.executeJavaScript(
    `(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'R', metaKey: true, shiftKey: true, bubbles: true, cancelable: true })), true)`,
  );
  await sleep(SETTLE_MS);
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
    // `adopt=none` keeps the first-launch overlay off the frame: it covers any capture that does
    // not say so, which once produced two byte-identical PNGs for two different surfaces.
    await window.loadFile(indexFile, { hash: 'launch=ready&adopt=none' });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    // A cold mount: the keymap installs from the app's own effect, which runs well after the page's
    // load event. Measured: at 1.1 s the body is still 5.6 kB of the shell's frame and the key
    // reaches nothing; at 2.5 s the dispatch opens the panel and its sentence is in the DOM.
    await sleep(2500);

    mkdirSync(outputDir, { recursive: true });
    for (const name of readdirSync(outputDir)) {
      if (name.startsWith('review-') && name.endsWith('.png')) rmSync(path.join(outputDir, name));
    }

    const written = [];

    // First, the panel a first launch actually shows: opened with no folder, one sentence.
    await open(webContents);
    {
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, 'review-noroot-1280x800.png');
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, state: 'noroot', probe: await probe(webContents) });
    }

    // Then the fixture: the hash change keeps this document, so the panel is closed and reopened
    // rather than navigated, and its effect reads the hash again on the way in.
    await open(webContents);
    await sleep(SETTLE_MS);
    await webContents.executeJavaScript(
      `(window.location.hash = 'launch=ready&adopt=none&review=fixture', true)`,
    );
    await open(webContents);
    await sleep(SETTLE_MS + 400);

    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `review-listed-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, state: 'listed', probe: await probe(webContents) });
    }

    // The claim row with its reason list open: the control this slice added, drawn on a queue that
    // holds a claim whose number the record contradicts.
    await webContents.executeJavaScript(
      `(document.querySelector('[data-judge]')?.click(), true)`,
    );
    await sleep(SETTLE_MS + 200);
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `review-judging-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, state: 'judging', probe: await probe(webContents) });
    }

    console.log(`KEPLER_REVIEW=${JSON.stringify(written, null, 2)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-review: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
