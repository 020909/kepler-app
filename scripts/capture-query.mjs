#!/usr/bin/env node
/**
 * Renders the expectation: the two-line box on the launch surface, and the returned
 * row on the brief. One state per run, named by the hash; the row is read from the
 * frame it was captured in.
 *
 *   ~/.capy/work/kepler-mutex.sh expectation-render npx electron scripts/capture-design.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-query-render-${process.pid}`);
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
const outputDir = path.resolve(process.argv[2] ?? 'renders/query');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const bar = document.querySelector('.discriminate');
    return {
      title: text('#station-title'),
      query: bar === null ? null : {
        state: bar.getAttribute('data-discriminate'),
        condition: text('[data-condition]'),
        numbers: text('[data-numbers]'),
        power: text('[data-power]'),
        unmeasured: text('[data-unmeasured]'),
        absent: text('[data-absent]'),
        sql: text('[data-sql]'),
        ticks: document.querySelectorAll('.discriminate-tick').length,
        failTicks: document.querySelectorAll('.discriminate-tick.is-fail').length,
        unknownTicks: document.querySelectorAll('.discriminate-tick.is-unknown').length,
        width: bar.getBoundingClientRect().width,
      },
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
    const state = process.env.KEPLER_QUERY ?? 'demo';
    // `unscored` is the station with no corpus at all: nothing on this machine has scored
    // an episode, so the bar says that rather than drawing an empty strip.
    const hash =
      state === 'unscored'
        ? `fossils=${encodeURIComponent(root)}&adopt=none`
        : `fossils=${encodeURIComponent(root)}&query=${state === 'sql' ? 'demo' : state}&adopt=none`;
    await window.loadFile(indexFile, { hash });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await webContents.executeJavaScript(`document.querySelector('[data-station="visualise"]')?.click()`);
    await sleep(SETTLE_MS + 600);

    if (state === 'sql') {
      await webContents.executeJavaScript(`document.querySelector('.discriminate-sql-toggle')?.click()`);
      await sleep(SETTLE_MS);
    }

    mkdirSync(outputDir, { recursive: true });
    const written = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `query-${state}-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, expectation: await probe(webContents) });
    }

    console.log(`KEPLER_QUERY=${JSON.stringify(written)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-query: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
