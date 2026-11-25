#!/usr/bin/env node
/**
 * Renders the corpus drawer: the list with every shape of row in it, and the sentence a query
 * that matches nothing gets. The rows come from a fixture the hash names, because a hidden
 * window has no history of its own, and each row is a shape the reader actually produces.
 *
 *   ~/.capy/work/kepler-mutex.sh corpus-render npx electron scripts/capture-corpus.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-corpus-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;

const outputDir = path.resolve(process.argv[2] ?? 'renders/corpus');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const rows = [...document.querySelectorAll('[data-row]')];
    return {
      corpus: document.querySelector('[data-corpus]')?.getAttribute('data-corpus') ?? null,
      summary: text('[data-corpus-summary]'),
      empty: text('[data-corpus-empty]'),
      diff: text('[data-corpus-diff]'),
      rows: rows.map((row) => ({
        id: row.getAttribute('data-row'),
        source: row.getAttribute('data-source'),
        state: row.getAttribute('data-state'),
        takes: row.querySelector('.corpus-takes')?.textContent ?? null,
        rig: row.querySelector('.corpus-rig')?.textContent ?? null,
      })),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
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
    // Two real configs from the demo fixture, so the diff pane is composed from files rather than
    // from strings typed for the picture.
    const configs = [
      path.resolve(import.meta.dirname, '../fixtures/demo/config/train_diffusion_unet_real_image_workspace.yaml'),
      path.resolve(import.meta.dirname, '../fixtures/demo/config/real_pusht_image.yaml'),
    ];
    const hash = `launch=ready&adopt=none&corpus=fixture&corpusconfig=${encodeURIComponent(configs.join('|'))}`;
    await window.loadFile(indexFile, { hash });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await sleep(SETTLE_MS + 600);

    // The key a person presses, dispatched the way the shell's keymap receives it.
    await webContents.executeJavaScript(
      `(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', metaKey: true, shiftKey: true, bubbles: true, cancelable: true })), true)`,
    );
    await sleep(SETTLE_MS);

    mkdirSync(outputDir, { recursive: true });
    for (const name of readdirSync(outputDir)) {
      if (name.startsWith('corpus-') && name.endsWith('.png')) rmSync(path.join(outputDir, name));
    }

    const written = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `corpus-listed-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, state: 'listed', probe: await probe(webContents) });
    }

    // The diff, over the two rows the config paths were pointed at. It is captured before the
    // no-match query, because a query that filters the list away leaves nothing to compare.
    await webContents.executeJavaScript(
      `([...document.querySelectorAll('[data-compare]')].slice(0, 2).forEach((one) => one.click()), true)`,
    );
    await sleep(SETTLE_MS + 400);
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `corpus-diff-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, state: 'diff', probe: await probe(webContents) });
    }

    // One query that matches nothing, back at the smaller size: the sentence is the subject, so
    // the comparison is cleared first rather than left in the frame.
    window.setContentSize(SIZES[0].width, SIZES[0].height);
    await sleep(SETTLE_MS);
    await webContents.executeJavaScript(
      `([...document.querySelectorAll('[data-compare].is-chosen')].forEach((one) => one.click()), true)`,
    );
    await sleep(SETTLE_MS);
    await webContents.executeJavaScript(`(() => {
      const field = document.querySelector('[name="corpus-text"]');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(field, 'skew');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(SETTLE_MS);
    {
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, 'corpus-nomatch-1280x800.png');
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, state: 'nomatch', probe: await probe(webContents) });
    }

    console.log(`KEPLER_CORPUS=${JSON.stringify(written, null, 2)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-corpus: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
