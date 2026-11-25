#!/usr/bin/env node
/**
 * Renders the composed-change panel at each size and reads back every band it
 * printed, from the same frame it captured. One change per run, named by the hash.
 *
 * The application's own main process is imported first, so the panel sits in the
 * real shell with real handlers: a harness that only loads the renderer measures
 * its own failure rather than the surface.
 *
 *   ~/.capy/work/kepler-mutex.sh change-render node scripts/capture-change.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-change-render-${process.pid}`);
// The directory has to exist before the main process opens its ledger in it, or
// the ledger throws and every channel registered after it is missing.
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
// The main process points the profile at its own throwaway directory, so it has to
// be told where that is: left to itself it names a path nobody created, the ledger
// throws, and every channel registered after it is missing.
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;

const outputDir = path.resolve(process.argv[2] ?? 'renders/change');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const panel = document.querySelector('.change');
    return {
      title: text('#station-title'),
      file: text('.change-file'),
      reference: text('.change-reference'),
      state: panel?.getAttribute('data-change-state') ?? null,
      change: panel?.getAttribute('data-change') ?? null,
      bands: [...document.querySelectorAll('.change-band')].map((band) => ({
        band: band.getAttribute('data-band'),
        emphasis: band.getAttribute('data-emphasis'),
        label: band.querySelector('.change-band-label')?.textContent ?? null,
      })),
      diff: [...document.querySelectorAll('.change-line')].map((line) => ({
        kind: line.getAttribute('data-kind'),
        text: line.querySelector('.change-text')?.textContent ?? null,
      })),
      composed: [...document.querySelectorAll('.change-composed-line')].map((line) => line.textContent),
      consequences: [...document.querySelectorAll('.change-consequence')].map((row) => row.textContent),
      verdict: text('.change-verdict'),
      reason: text('[data-reason]'),
      refused: text('.change-refused'),
      disposition: text('.change-disposition'),
      acceptDisabled: document.querySelector('.change-accept')?.disabled ?? null,
      lineHeight: (() => {
        const line = document.querySelector('.change-line');
        if (line === null) return null;
        const style = getComputedStyle(line);
        return style.fontSize + '/' + style.lineHeight;
      })(),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);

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
    const change = process.env.KEPLER_CHANGE ?? 'would-run';
    // The disposition is part of the file's name, because a refused render that
    // overwrites the plain one makes a set of renders look complete and lie.
    const disposition = process.env.KEPLER_DISPOSITION ?? 'open';
    const hash = `change=${change}&adopt=none`;
    await window.loadFile(indexFile, { hash });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await webContents.executeJavaScript(`document.querySelector('[data-station="code"]')?.click()`);
    await sleep(SETTLE_MS);
    if (process.env.KEPLER_DISPOSITION === 'refused') {
      await webContents.executeJavaScript(`document.querySelector('.change-refuse')?.click()`);
      await sleep(SETTLE_MS);
    }
    if (process.env.KEPLER_DISPOSITION === 'accepted') {
      await webContents.executeJavaScript(`document.querySelector('.change-accept')?.click()`);
      await sleep(SETTLE_MS);
    }

    mkdirSync(outputDir, { recursive: true });
    const written = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `change-${change}-${disposition}-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, disposition, change: await probe(webContents) });
    }

    console.log(`KEPLER_CHANGE=${JSON.stringify(written)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-change: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
