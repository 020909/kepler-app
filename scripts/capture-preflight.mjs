#!/usr/bin/env node
/**
 * Renders the rehearsal (spec 2.8) against a real folder.
 *
 * The window boots the application's own main process, so `kepler:preflight:rehearse` is answered
 * by the real reader: the dataset row resolves the folder through the episode table's own code,
 * the interpreter row asks the environment this application built (or says there is none), and the
 * target row applies the launcher's slug rule. Nothing here is a fixture and no hash names a state:
 * the hash names the folder, which is the harness's stand-in for the native picker.
 *
 * The report at the end is the DOM probe plus every row's state, so a reader can see which checks
 * answered on this machine and which could not.
 *
 *   ~/.capy/work/kepler-mutex.sh preflight-render npx electron scripts/capture-preflight.mjs [out]
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-preflight-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const DATASET = process.env['KEPLER_PREFLIGHT_DATASET'] ?? path.join(os.homedir(), '.capy/work/kepler-datasets/libero');
const SETTLE_MS = 800;

const outputDir = path.resolve(process.argv[2] ?? 'renders/KEPL-80');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    return {
      state: document.querySelector('[data-fit-preflight]')?.getAttribute('data-fit-preflight') ?? null,
      line: text('[data-fit-preflight-line]'),
      rows: [...document.querySelectorAll('[data-fit-row]')].map((row) => ({
        id: row.getAttribute('data-fit-row'),
        state: row.getAttribute('data-state'),
        sentence: row.querySelectorAll('span')[2]?.textContent ?? null,
      })),
      sentence: text('[data-fit-sentence]'),
      refusal: text('[data-fit-refusal]'),
      submitEnabled: document.querySelector('[data-fit-phase="ready"] button') !== null,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function typeInto(webContents, name, value) {
  return webContents.executeJavaScript(`(() => {
    const input = document.querySelector('[name=${JSON.stringify(name)}]');
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
}

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    if (!existsSync(path.join(DATASET, 'meta/info.json'))) throw new Error(`${DATASET} is not a v3 dataset`);
    mkdirSync(outputDir, { recursive: true });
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
    webContents.on('console-message', (event) => {
      if (event.level === 'error') console.log(`kepler-renderer: ${event.message}`);
    });

    await window.loadFile(indexFile, { hash: `launch=ready&adopt=none&dataset=${encodeURIComponent(DATASET)}` });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await sleep(SETTLE_MS + 1500);

    /** The Train station, by the keystroke a person presses. */
    await webContents.executeJavaScript(
      `(window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', metaKey: true, bubbles: true, cancelable: true })), true)`,
    );
    await sleep(SETTLE_MS);

    /** The fit form, typed the way a person types it. */
    for (const [name, value] of [
      ['takes', DATASET],
      ['episodes', '20'],
      ['epochs', '40'],
      ['slug', 'aly/act-pusht'],
    ]) {
      const typed = await typeInto(webContents, name, value);
      if (!typed) console.log(`kepler-preflight: no field ${name}`);
    }
    await sleep(SETTLE_MS);

    const frames = [];
    const at = async (size, name) => {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const state = await probe(webContents);
      const file = path.join(outputDir, `${name}-${size.name}.png`);
      writeFileSync(file, (await webContents.capturePage()).toPNG());
      frames.push({ name, size: size.name, file: path.basename(file) });
      return state;
    };

    /**
     * The submit before the rehearsal, in the two acts a person takes: `Fit`, then the confirm.
     * They are separate presses with a settle between them, because the second button does not
     * exist until React has drawn the first press.
     */
    const first = await webContents.executeJavaScript(`(() => {
      const button = document.querySelector('[data-fit-phase="ready"] button');
      if (!button) return 'no Fit button';
      button.click();
      return 'pressed Fit';
    })()`);
    await sleep(700);
    const before = await webContents.executeJavaScript(`(() => {
      const confirm = document.querySelector('[data-fit-phase="confirm"] button[class*="is-primary"]');
      if (!confirm) return 'no confirm button';
      confirm.click();
      return 'pressed the confirm';
    })()`);
    await sleep(700);
    const stopped = await at(SIZES[0], 'preflight-stopped');

    /** The rehearsal itself, through the live channel. */
    const rehearsed = await webContents.executeJavaScript(`(() => {
      const button = document.querySelector('[data-fit-rehearse]');
      if (!button) return 'no Rehearse button';
      button.click();
      return 'pressed';
    })()`);
    await sleep(6000);
    const report = await at(SIZES[0], 'preflight-rows');
    await at(SIZES[1], 'preflight-rows');

    console.log(
      `kepler-preflight: report ${JSON.stringify({ dataset: DATASET, before, rehearsed, stopped, report, frames })}`,
    );
    window.destroy();
  } catch (error) {
    console.log(`kepler-preflight: FAILED ${error instanceof Error ? error.stack : String(error)}`);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
});
