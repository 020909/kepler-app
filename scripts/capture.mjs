#!/usr/bin/env node
/**
 * Renders the built application at each size and writes a PNG per size. There is
 * one theme, so there is one render per size, from a hidden offscreen window.
 *
 * Usage: pnpm capture -- [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * A private profile per run. Sharing the default one is how a harness collides
 * with somebody else's Electron on the same laptop.
 */
const userData = path.join(os.tmpdir(), `kepler-capture-${process.pid}`);
app.setPath('userData', userData);

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 400;

const outputDir = path.resolve(process.argv[2] ?? 'renders');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Reads the rendered shell back out of the page, so a screenshot and a set of
 * computed measurements describe the same frame.
 */
function probeShell(webContents) {
  return webContents.executeJavaScript(`(() => {
    /**
     * A missing element is a reading, not a crash. The first text node names what the probe could
     * not find, which is the difference between "the shell rendered nothing" and "the screenshot
     * harness broke", and a thrown exception here used to hide that difference.
     */
    const missing = [];
    const style = (selector, property) => {
      const found = document.querySelector(selector);
      if (found === null) missing.push(selector);
      return found === null ? '' : getComputedStyle(found).getPropertyValue(property);
    };
    const text = (selector) => {
      const found = document.querySelector(selector);
      if (found === null) missing.push(selector);
      return found === null ? null : found.textContent;
    };
    return {
      station: text('#station-title'),
      stations: document.querySelectorAll('.rail-station[data-station]').length,
      rail: style('.rail', 'width'),
      strip: style('.strip', 'height'),
      inspector: style('.inspector', 'width'),
      rowHeight: style('.row', 'min-height'),
      font: style('body', 'font-family').split(',')[0],
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      missing: missing.join(' '),
    };
  })()`);
}


async function captureAll() {
  await mkdir(outputDir, { recursive: true });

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
  await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
  await sleep(SETTLE_MS);

  const written = [];
  for (const size of SIZES) {
    window.setContentSize(size.width, size.height);
    await sleep(SETTLE_MS);
    const image = await webContents.capturePage();
    const png = image.toPNG();
    /**
     * The name carries the state it was captured in, so a frame of a refused or empty
     * surface can never overwrite the frame of a working one and leave a set that looks
     * complete and lies.
     */
    const state = process.env['KEPLER_STATE'] ?? 'shell';
    const file = path.join(outputDir, `${state}-${size.name}.png`);
    await writeFile(file, png);
    const { width, height } = image.getSize();
    written.push({
      file: path.relative(process.cwd(), file),
      width,
      height,
      bytes: png.length,
      shell: await probeShell(webContents),
    });
  }

  console.log(JSON.stringify(written, null, 2));
  return written.length;
}

/**
 * The application's own main process, imported here rather than inside `whenReady`.
 *
 * Without it this harness is an Electron shell with no registrars mounted, so the first thing the
 * renderer does on load — ask for the experiment's cost, the attempts, the adoption scan — throws
 * `No handler registered`, the page read fails, and the pass dies with no screenshot at all. Those
 * three channels were never missing from the product; they were missing from here. It has to be a
 * top-level import because the main module declares its privileged schemes at import time, and
 * Electron refuses that once the app is ready.
 */
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  try {
    const count = await captureAll();
    console.log(`capture: wrote ${count} images to ${outputDir}`);
    await rm(userData, { recursive: true, force: true });
    app.exit(0);
  } catch (error) {
    console.error('capture: failed', error);
    app.exit(1);
  }
});
