#!/usr/bin/env node
/**
 * Renders the morning brief at each size and reads back every line it printed,
 * from the same frame it captured.
 *
 * The application's own main process is imported first so the fossil reader has
 * a handler: a harness that only loads the renderer gets "No handler registered"
 * and would be measuring its own failure rather than the brief.
 *
 *   ~/.capy/work/kepler-mutex.sh brief-render node scripts/capture-brief.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-brief-render-${process.pid}`);
app.setPath('userData', USER_DATA);
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;

const HOME = process.env.HOME ?? '';
const root = process.env.KEPLER_FOSSILS ?? path.join(HOME, '.capy/work/e1/fossils/lab');
const outputDir = path.resolve(process.argv[2] ?? 'renders/brief');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    return {
      title: text('#station-title'),
      state: document.querySelector('[data-brief]')?.getAttribute('data-brief') ?? null,
      counts: text('.brief-counts'),
      sections: [...document.querySelectorAll('[data-question]')].map((section) => ({
        question: section.getAttribute('data-question'),
        heading: section.querySelector('.brief-question')?.textContent ?? null,
        rows: [...section.querySelectorAll('[data-row]')].map((row) => ({
          subject: row.querySelector('.brief-subject')?.textContent ?? null,
          line: row.querySelector('.brief-line')?.textContent ?? null,
          design: row.querySelector('.brief-design')?.textContent ?? null,
        })),
      })),
      claimless: text('.brief-claimless'),
      sentence: text('.brief-sentence'),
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
    await window.loadFile(indexFile, { hash: `fossils=${root}` });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await webContents.executeJavaScript(
      `document.querySelector('[data-station="evaluate"]')?.click()`,
    );

    for (let attempt = 0; attempt < 200; attempt += 1) {
      const state = await webContents.executeJavaScript(
        `document.querySelector('[data-brief]')?.getAttribute('data-brief') ?? 'none'`,
      );
      if (state === 'ready' || state === 'error') break;
      await sleep(100);
    }
    await sleep(SETTLE_MS);

    mkdirSync(outputDir, { recursive: true });
    const written = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `brief-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, brief: await probe(webContents) });
    }

    console.log(`KEPLER_BRIEF=${JSON.stringify(written)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    // A set of renders that silently holds a duplicate looks complete and proves
    // less than it claims, so the capture refuses to pass with one.
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-brief: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
