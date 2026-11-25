#!/usr/bin/env node
/**
 * Renders the handoff card at each size, driven through the demo channel the
 * timed run uses, and reads back every line it printed.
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

const USER_DATA = path.join(os.tmpdir(), `kepler-handoff-render-${process.pid}`);
app.setPath('userData', USER_DATA);
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;

const HOME = process.env.HOME ?? '';
const root = process.env.KEPLER_FOSSILS ?? path.join(HOME, '.capy/work/e1/fossils/lab');
const outputDir = path.resolve(process.argv[2] ?? 'renders/handoff');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const boxes = [...document.querySelectorAll('textarea')].filter((b) => !b.classList.contains('handoff-source'));
    return {
      root: text('.handoff-root'),
      intervals: [...document.querySelectorAll('.handoff-interval-line')].map((row) => row.textContent),
      episodes: [...document.querySelectorAll('.handoff-episode')].map((row) => row.textContent),
      proseBoxes: boxes.length,
      markdownBytes: document.querySelector('.handoff-bytes')?.getAttribute('data-markdown-bytes') ?? null,
      ready: document.documentElement.dataset.beatReady ?? null,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

function unusedProbe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const slot = document.querySelector('.slot');
    const border = slot ? getComputedStyle(slot) : null;
    return {
      title: text('#station-title'),
      diagnostic: text('.code-diagnostic'),
      state: slot?.getAttribute('data-slot') ?? null,
      refusal: text('.slot-refusal'),
      anchor: text('.slot-anchor'),
      changes: [...document.querySelectorAll('.slot-change')].map((row) => row.textContent),
      verdicts: [...document.querySelectorAll('.slot-verdict')].map((row) => ({
        name: row.querySelector('.slot-verdict-name')?.textContent ?? null,
        detail: row.querySelector('.slot-verdict-detail')?.textContent ?? null,
        mark: row.querySelector('.slot-verdict-mark')?.textContent ?? null,
      })),
      unchecked: text('.slot-unchecked'),
      provenance: text('.slot-provenance'),
      outcome: text('.slot-outcome'),
      attribution: text('.slot-attribution'),
      note: text('.slot-note'),
      borderStyle: border?.borderTopStyle ?? null,
      ring: border?.boxShadow ?? null,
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
    await window.loadFile(indexFile);
    await webContents.executeJavaScript(`document.fonts.ready.then(() => true)`);
    await webContents.executeJavaScript(`window.kepler.demoBeat('handoff')`);
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const ready = await webContents.executeJavaScript(
        `document.documentElement.dataset.beatReady === 'handoff'`,
      );
      if (ready) break;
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
      const file = path.join(outputDir, `handoff-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, handoff: await probe(webContents) });
    }

    console.log(`KEPLER_HANDOFF=${JSON.stringify(written)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    // A set of renders that silently holds a duplicate looks complete and proves
    // less than it claims, so the capture refuses to pass with one.
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-handoff: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
