#!/usr/bin/env node
/**
 * Renders the action surface: the list with each entry's preview, and the confirm step
 * a second keystroke reaches. Reads back every entry and the preview it carried.
 *
 *   ~/.capy/work/kepler-mutex.sh actions-render npx electron scripts/capture-actions.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-actions-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;
const outputDir = path.resolve(process.argv[2] ?? 'renders/actions');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const surface = document.querySelector('.actions');
    return {
      phase: surface?.getAttribute('data-actions-phase') ?? null,
      entries: [...document.querySelectorAll('.actions-entry')].map((entry) => ({
        id: entry.getAttribute('data-action'),
        label: entry.querySelector('.actions-label')?.textContent ?? null,
        refused: entry.getAttribute('data-refused'),
        refusal: entry.querySelector('.actions-entry-refusal')?.textContent ?? null,
        current: entry.classList.contains('is-current'),
      })),
      preview: text('.actions-preview-text'),
      previewFor: document.querySelector('.actions-preview')?.getAttribute('data-preview') ?? null,
      confirm: text('.actions-confirm'),
      hint: text('.actions-hint'),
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
    await window.loadFile(indexFile);
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    const press = (key, meta = false) =>
      webContents.executeJavaScript(
        `window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, metaKey: ${meta ? 'true' : 'false'}, bubbles: true, cancelable: true }))`,
      );
    await press('k', true);
    await sleep(SETTLE_MS);

    const state = process.env.KEPLER_ACTIONS ?? 'list';
    if (state === 'refused') {
      await press('ArrowDown');
      await press('ArrowDown');
      await sleep(SETTLE_MS);
    }
    if (state === 'confirm') {
      await press('Enter');
      await sleep(SETTLE_MS);
    }

    mkdirSync(outputDir, { recursive: true });
    const written = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `actions-${state}-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, actions: await probe(webContents) });
    }

    console.log(`KEPLER_ACTIONS=${JSON.stringify(written)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], { stdio: 'inherit' });
    app.exit(0);
  } catch (error) {
    console.error('capture-actions: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
