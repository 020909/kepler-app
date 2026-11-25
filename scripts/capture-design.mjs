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

const USER_DATA = path.join(os.tmpdir(), `kepler-design-render-${process.pid}`);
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
const outputDir = path.resolve(process.argv[2] ?? 'renders/design');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const design = document.querySelector('.design');
    return {
      title: text('#station-title'),
      design: design === null ? null : {
        state: design.getAttribute('data-design'),
        line: text('.design-line'),
        note: text('.design-note'),
        membership: text('[data-membership]'),
      },
      sample: (() => {
        const panel = document.querySelector('.sample');
        if (panel === null) return null;
        return {
          line: text('.sample-line'),
          validity: [...document.querySelectorAll('.sample-validity-row')].map((row) => ({
            id: row.getAttribute('data-validity'),
            trouble: row.getAttribute('data-trouble'),
            sentence: row.textContent,
          })),
          states: document.querySelectorAll('.sample-state').length,
          first: [...document.querySelectorAll('.sample-state')].slice(0, 3).map((row) => ({
            failures: row.getAttribute('data-failures'),
            text: row.textContent,
          })),
          exclusions: [...document.querySelectorAll('.sample-exclusion')].map((row) => text('.sample-exclusion-reason')),
        };
      })(),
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
    const state = process.env.KEPLER_DESIGN ?? 'designed';
    // `unrecorded` is the station with no design named at all, which is what a person
    // sees before the record store can answer.
    const hash =
      state === 'unrecorded'
        ? `fossils=${encodeURIComponent(root)}&adopt=none`
        : `fossils=${encodeURIComponent(root)}&design=${state}&adopt=none`;
    await window.loadFile(indexFile, { hash });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await webContents.executeJavaScript(`document.querySelector('[data-station="replay"]')?.click()`);
    await sleep(SETTLE_MS + 600);

    mkdirSync(outputDir, { recursive: true });
    const written = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `design-${state}-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, expectation: await probe(webContents) });
    }

    console.log(`KEPLER_DESIGN=${JSON.stringify(written)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-design: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
