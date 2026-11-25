#!/usr/bin/env node
/**
 * Renders the bill for knowing at each size and reads back every cell it printed,
 * from the same frame it captured. One bill per run, named by the hash.
 *
 *   ~/.capy/work/kepler-mutex.sh bill-render npx electron scripts/capture-bill.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-bill-render-${process.pid}`);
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

const outputDir = path.resolve(process.argv[2] ?? 'renders/bill');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const panel = document.querySelector('.change');
    return {
      title: text('#station-title'),
      bill: panel?.getAttribute('data-bill') ?? null,
      history: panel?.getAttribute('data-history') ?? null,
      key: text('.bill-key'),
      cells: [...document.querySelectorAll('.bill-cell')].map((row) => ({
        cell: row.getAttribute('data-cell'),
        empty: row.getAttribute('data-empty'),
        amber: row.getAttribute('data-amber'),
        emphasis: row.getAttribute('data-emphasis'),
        value: row.querySelector('.bill-value')?.textContent ?? null,
      })),
      sentence: text('.bill-sentence'),
      action: document.querySelector('button.is-action') !== null,
      lineHeight: (() => {
        const value = document.querySelector('.bill-value');
        if (value === null) return null;
        const style = getComputedStyle(value);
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
    const bill = process.env.KEPLER_BILL ?? 'priced';
    const hash = `bill=${bill}&adopt=none`;
    await window.loadFile(indexFile, { hash });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await webContents.executeJavaScript(`document.querySelector('[data-station="code"]')?.click()`);
    await sleep(SETTLE_MS);

    mkdirSync(outputDir, { recursive: true });
    const written = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `bill-${bill}-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, billName: bill, bill: await probe(webContents) });
    }

    console.log(`KEPLER_BILL=${JSON.stringify(written)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-bill: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
