#!/usr/bin/env node
/**
 * Renders the audit strip over a real dataset and reads back what it printed:
 * the cluster line, the rows, and the check each row names.
 *
 *   ~/.capy/work/kepler-mutex.sh audit-render node scripts/capture-audit.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-audit-render-${process.pid}`);
app.setPath('userData', USER_DATA);
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;
const HOME = process.env.HOME ?? '';
const dataset = process.env.KEPLER_DATASET ?? path.join(HOME, '.capy/work/kepler-datasets/libero');
const outputDir = path.resolve(process.argv[2] ?? 'renders/audit');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    return {
      title: text('#station-title'),
      line: text('.audit-line'),
      cluster: text('.audit-cluster'),
      clusterSize: document.querySelector('[data-cluster]')?.getAttribute('data-cluster-size') ?? null,
      rows: [...document.querySelectorAll('[data-check]')].map((row) => ({
        check: row.getAttribute('data-check'),
        where: row.querySelector('.audit-where')?.textContent ?? null,
        name: row.querySelector('.audit-check')?.textContent ?? null,
        detail: row.querySelector('.audit-detail')?.textContent ?? null,
      })),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    if (!existsSync(dataset)) throw new Error(`no dataset at ${dataset}`);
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
    await window.loadFile(indexFile, { hash: `dataset=${dataset}&audit=demo` });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await webContents.executeJavaScript(
      `document.querySelector('[data-station="visualise"]')?.click()`,
    );

    for (let attempt = 0; attempt < 120; attempt += 1) {
      const ready = await webContents.executeJavaScript(
        `document.querySelectorAll('.audit-row').length > 0`,
      );
      if (ready) break;
      await sleep(100);
    }
    const state = await webContents.executeJavaScript(
      `(() => ({
        body: document.body.innerText.slice(0, 400),
        stationTitle: document.querySelector('#station-title')?.textContent ?? null,
      }))()`,
    );
    console.error('audit probe state', JSON.stringify(state));
    await sleep(SETTLE_MS);

    mkdirSync(outputDir, { recursive: true });
    const written = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `audit-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, audit: await probe(webContents) });
    }
    console.log(`KEPLER_AUDIT=${JSON.stringify(written)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    // A set of renders that silently holds a duplicate looks complete and proves
    // less than it claims, so the capture refuses to pass with one.
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-audit: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
