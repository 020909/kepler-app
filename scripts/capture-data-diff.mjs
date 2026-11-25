#!/usr/bin/env node
/**
 * Renders the data diff: three columns of what moved between two pinned reference sets, the strip,
 * the per-task table, and the sentence a panel with no dataset open gives.
 *
 *   ~/.capy/work/kepler-mutex.sh data-render npx electron scripts/capture-data-diff.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-data-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;

const outputDir = path.resolve(process.argv[2] ?? 'renders/data-diff');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const ticks = [...document.querySelectorAll('[data-tick]')];
    const tally = {};
    for (const tick of ticks) {
      const kind = tick.getAttribute('data-tick');
      tally[kind] = (tally[kind] ?? 0) + 1;
    }
    return {
      drawn: document.querySelector('[data-data-diff]')?.getAttribute('data-data-diff') ?? null,
      summary: text('[data-data-summary]'),
      absence: text('[data-data-absence]'),
      datasets: text('[data-data-datasets]'),
      moved: text('[data-data-moved]'),
      counts: {
        added: document.querySelector('[data-data-added]')?.getAttribute('data-data-added') ?? null,
        removed: document.querySelector('[data-data-removed]')?.getAttribute('data-data-removed') ?? null,
        changed: document.querySelector('[data-data-changed]')?.getAttribute('data-data-changed') ?? null,
      },
      ticks: tally,
      tasks: [...document.querySelectorAll('[data-task]')].map((row) => row.textContent),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function open(webContents) {
  await webContents.executeJavaScript(
    `(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'D', metaKey: true, shiftKey: true, bubbles: true, cancelable: true })), true)`,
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
    // `adopt=none` keeps the first-launch overlay off the frame; it covers any capture that does
    // not say so, which once produced two byte-identical PNGs for two different surfaces.
    await window.loadFile(indexFile, { hash: 'launch=ready&adopt=none' });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    // A cold mount: the keymap installs from the app's own effect, well after the load event. At
    // 1.1 s the body is still the shell's frame and a dispatch reaches nothing; 2.5 s is enough.
    await sleep(2500);

    mkdirSync(outputDir, { recursive: true });
    for (const name of readdirSync(outputDir)) {
      if (name.startsWith('data-') && name.endsWith('.png')) rmSync(path.join(outputDir, name));
    }

    const written = [];

    // First, no dataset open: the sentence a first launch gets rather than an empty diff.
    await open(webContents);
    {
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, 'data-nodataset-1280x800.png');
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, state: 'nodataset', probe: await probe(webContents) });
    }

    // Then the fixture: the hash change keeps this document, so the panel is closed and reopened
    // rather than navigated, and its effect reads the hash again on the way in.
    await open(webContents);
    await sleep(SETTLE_MS);
    await webContents.executeJavaScript(`(window.location.hash = 'launch=ready&adopt=none&datadiff=fixture', true)`);
    await open(webContents);
    await sleep(SETTLE_MS + 400);

    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `data-diff-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, state: 'diff', probe: await probe(webContents) });
    }

    console.log(`KEPLER_DATA=${JSON.stringify(written, null, 2)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-data-diff: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
