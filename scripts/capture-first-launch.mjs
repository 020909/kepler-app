#!/usr/bin/env node
/**
 * Renders the first two minutes: the scan while it reads, what it found with the one action on it,
 * and the screen that action lands on.
 *
 *   ~/.capy/work/kepler-mutex.sh first-launch-render npx electron scripts/capture-first-launch.mjs [outputDir]
 *
 * The first two frames name a fixture, because a hidden window's scan of this machine is not the
 * subject. The third is real: with `KEPLER_STRANGER_HOME` set to a home holding one dataset, the
 * scan finds it, the frame presses `open <dataset>` and captures where that lands — the episode
 * table over a folder the product read, which is the screen the whole slice is about.
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const STRANGER = process.env['KEPLER_STRANGER_HOME'] ?? '';
if (STRANGER !== '') process.env['HOME'] = STRANGER;

const USER_DATA = path.join(os.tmpdir(), `kepler-first-launch-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;

const outputDir = path.resolve(process.argv[2] ?? 'renders/first-launch');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    return {
      adopt: document.querySelector('[data-adopt]')?.getAttribute('data-adopt') ?? null,
      progress: text('[data-progress]'),
      rows: [...document.querySelectorAll('.adopt-row')].map((row) => ({
        source: row.getAttribute('data-source'),
        label: row.querySelector('.adopt-row-label')?.textContent ?? null,
        open: row.querySelector('[data-open]')?.getAttribute('data-open') ?? null,
      })),
      action: document.querySelector('[data-open]')?.textContent ?? text('.adopt-open'),
      kept: text('.adopt-done'),
      station: text('#station-title'),
      episodes: document.querySelectorAll('[data-episode]').length,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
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

    mkdirSync(outputDir, { recursive: true });
    for (const name of readdirSync(outputDir)) {
      if (name.startsWith('first-launch-') && name.endsWith('.png')) rmSync(path.join(outputDir, name));
    }

    const written = [];
    const capture = async (state, size) => {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `first-launch-${state}-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, state, probe: await probe(webContents) });
    };

    // While it reads: the forty pixel line names the source it is on.
    // Each frame is a fresh document (`query: { frame }`), because a hash-only load is a
    // same-document navigation: React never remounts and the scan's effect never re-reads the
    // hash, so every frame after the first would show the first frame's state.
    await window.loadFile(indexFile, { hash: 'launch=ready&adopt=reading', query: { frame: 'reading' } });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await sleep(SETTLE_MS + 900);
    for (const size of SIZES) await capture('reading', size);

    // What it found, with the one action a first launch needs on the row it belongs to.
    await window.loadFile(indexFile, { hash: 'launch=ready&adopt=found', query: { frame: 'found' } });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await sleep(SETTLE_MS + 900);
    for (const size of SIZES) await capture('found', size);

    // The real thing: a home holding one dataset, the scan finding it, and the button pressed.
    if (STRANGER !== '') {
      await window.loadFile(indexFile, { hash: 'launch=ready', query: { frame: 'arrived' } });
      await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
      await sleep(SETTLE_MS + 1200);
      const pressed = await webContents.executeJavaScript(
        `(() => { const open = document.querySelector('[data-open]'); if (open === null) return null; open.click(); return open.textContent; })()`,
      );
      for (let attempt = 0; attempt < 400; attempt += 1) {
        const episodes = await webContents.executeJavaScript(`document.querySelectorAll('[data-episode]').length`);
        if (episodes > 0) break;
        await sleep(50);
      }
      await sleep(SETTLE_MS);
      for (const size of SIZES) await capture('arrived', size);
      console.log(`KEPLER_FIRST_LAUNCH_ACTION=${JSON.stringify(pressed)}`);
    }

    console.log(`KEPLER_FIRST_LAUNCH=${JSON.stringify(written, null, 2)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-first-launch: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
