#!/usr/bin/env node
/**
 * Renders the launch surface: the command it will run, the bill and the expectation
 * beside it, and the state of the attempt after it. One state per run, named by the
 * environment; the panel is read from the frame it was captured in.
 *
 *   KEPLER_LAUNCH=running ~/.capy/work/kepler-mutex.sh launch-render npx electron scripts/capture-launch.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-launch-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;

const HOME = process.env.HOME ?? '';
const root = process.env.KEPLER_FOSSILS ?? path.join(HOME, '.capy/work/e1/fossils/lab');
const outputDir = path.resolve(process.argv[2] ?? 'renders/launch');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const panel = document.querySelector('.launch');
    return {
      title: text('#station-title'),
      launch: panel === null ? null : {
        state: panel.getAttribute('data-launch'),
        canStart: panel.getAttribute('data-can-start'),
        attempt: text('.launch-attempt'),
        line: text('.launch-state'),
        command: text('.launch-argv'),
        cwd: text('.launch-cwd'),
        start: text('.launch-start'),
        confirm: text('[data-confirm="ready"]'),
        unstarted: text('[data-unstarted]'),
      },
      bill: [...document.querySelectorAll('.bill-cell')].map((cell) => cell.textContent),
      expectation: text('.expectation-row-sentence'),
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
    const state = process.env.KEPLER_LAUNCH ?? 'ready';
    // `confirm` is the open second act: the same ready attempt after the first press.
    const hash = `fossils=${encodeURIComponent(root)}&launch=${state === 'confirm' ? 'ready' : state}&adopt=none`;
    await window.loadFile(indexFile, { hash });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await webContents.executeJavaScript(`document.querySelector('[data-station="train"]')?.click()`);
    await sleep(SETTLE_MS + 600);

    if (state === 'confirm') {
      await webContents.executeJavaScript(`document.querySelector('.launch-start')?.click()`);
      await sleep(SETTLE_MS);
    }

    mkdirSync(outputDir, { recursive: true });
    const written = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `launch-${state}-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, launch: await probe(webContents) });
    }

    console.log(`KEPLER_LAUNCH=${JSON.stringify(written)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-launch: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
