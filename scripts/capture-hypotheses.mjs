#!/usr/bin/env node
/**
 * Renders the hypothesis rows in the inspector, open on a real folder.
 *
 * The window is the application's own main process, so the rows come from
 * `kepler:hypothesis:test` — the same call `kepler test` makes — over `fixtures/hypotheses`. The
 * first frame is the list, the second is a row opened on the sentence behind its verdict, because
 * "undecidable" with no reason beside it is the failure this surface exists to avoid.
 *
 *   ~/.capy/work/kepler-mutex.sh kepler-hypotheses-render npx electron scripts/capture-hypotheses.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-hypotheses-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 900;

const outputDir = path.resolve(process.argv[2] ?? 'renders/hypotheses');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const folder = path.resolve(import.meta.dirname, '../fixtures/hypotheses');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const rows = [...document.querySelectorAll('[data-hypothesis]')].map((row) => ({
      id: row.getAttribute('data-hypothesis'),
      verdict: row.querySelector('[data-hypothesis-verdict]')?.getAttribute('data-hypothesis-verdict') ?? null,
      text: row.querySelector('[data-hypothesis-verdict]')?.textContent ?? null,
    }));
    return {
      panel: document.querySelector('[data-hypotheses]')?.getAttribute('data-hypotheses') ?? null,
      rows,
      card: document.querySelector('[data-hypothesis-card]')?.textContent ?? null,
      refusal: document.querySelector('[data-hypotheses-refusal]')?.textContent ?? null,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function waitFor(webContents, selector, attempts = 60) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const found = await webContents.executeJavaScript(
      `document.querySelector(${JSON.stringify(selector)}) !== null`,
    );
    if (found === true) return true;
    await sleep(250);
  }
  return false;
}

function click(webContents, selector) {
  return webContents.executeJavaScript(`(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    if (node === null) return false;
    node.click();
    return true;
  })()`);
}

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    if (!existsSync(folder)) throw new Error(`no hypothesis folder at ${folder}`);
    for (const created of BrowserWindow.getAllWindows()) created.destroy();
    mkdirSync(outputDir, { recursive: true });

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
    await window.loadFile(indexFile, { hash: `hypotheses=${encodeURIComponent(folder)}` });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    const ready = await waitFor(webContents, '[data-hypothesis]');
    if (!ready) throw new Error('the inspector never rendered a hypothesis row');
    await sleep(SETTLE_MS);

    const listed = await probe(webContents);

    /** The second frame is a row opened: a verdict with its reason beside it. */
    await click(webContents, '[data-hypothesis="H-15"] button');
    await sleep(400);
    const opened = await probe(webContents);

    const written = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const file = path.join(outputDir, `hypotheses-${size.name}.png`);
      writeFileSync(file, image.toPNG());
      written.push(file);
    }

    const probeFile = path.join(outputDir, 'hypotheses-probe.json');
    writeFileSync(probeFile, `${JSON.stringify({ ready, listed, opened, written }, null, 2)}\n`);
    console.log(JSON.stringify({ ready, listed, opened, written, probe: probeFile }, null, 2));

    window.destroy();
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(0);
  } catch (error) {
    console.error('hypotheses capture:', error instanceof Error ? error.message : String(error));
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
