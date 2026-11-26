#!/usr/bin/env node
/**
 * The probe for the three surfaces this pull request corrects, read from the live DOM.
 *
 * No PNGs: on this Mac a hidden window does not reliably repaint, so a picture is decoration and
 * what a person can actually reach is the JSON this prints. Each reading answers one of the three
 * defects — a rail that greyed out a station that works, a price that came from a fixture, and a
 * symbol reference read that nothing called — and the reference read is provoked here the same way
 * a person provokes it, by opening a config and pressing the rename beside a binding.
 *
 *   ~/.capy/work/kepler-mutex.sh polish-probe npx electron scripts/probe-polish.mjs
 */
import { app, BrowserWindow } from 'electron';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = import.meta.dirname;
const USER_DATA = path.join(os.tmpdir(), `kepler-polish-probe-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const PROJECT = path.resolve(here, '../fixtures/demo');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(here, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    for (const created of BrowserWindow.getAllWindows()) created.destroy();
    const window = new BrowserWindow({
      width: 1280,
      height: 800,
      show: false,
      webPreferences: {
        preload: path.resolve(here, '../out/preload/index.js'),
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false,
        offscreen: true,
      },
    });
    const webContents = window.webContents;
    await window.loadFile(path.resolve(here, '../out/renderer/index.html'), { hash: 'launch=ready&adopt=none' });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await sleep(2500);

    const key = async (letter, extra = '') => {
      await webContents.executeJavaScript(
        `(window.dispatchEvent(new KeyboardEvent('keydown', { key: '${letter}', metaKey: true, shiftKey: true, bubbles: true, cancelable: true })), true)`,
      );
      await sleep(900);
      void extra;
    };

    const rail = await webContents.executeJavaScript(`(() => {
      const stations = [...document.querySelectorAll('.rail-station')];
      const record = stations.find((row) => (row.getAttribute('aria-label') ?? row.textContent ?? '').toLowerCase().includes('record'));
      return {
        stations: stations.length,
        recordDisabled: record?.getAttribute('aria-disabled') ?? null,
        recordDimmed: record?.getAttribute('data-dimmed') ?? record?.className ?? null,
        recordTitle: record?.getAttribute('title') ?? null,
      };
    })()`);

    // Cmd 2 is Record. The probe presses the key a person presses rather than setting the store.
    await webContents.executeJavaScript(
      `(window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', metaKey: true, bubbles: true, cancelable: true })), true)`,
    );
    await sleep(900);
    const record = await webContents.executeJavaScript(`({
      station: document.querySelector('[data-station-body]')?.getAttribute('data-station-body') ?? null,
      board: !!document.querySelector('[data-rig-board]'),
      connect: !!document.querySelector('[data-rig-connect]'),
      text: document.body.innerText.includes('connect rig'),
    })`);

    // The train station's bill: a sentence where the fixture price used to be.
    await webContents.executeJavaScript(
      `(window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', metaKey: true, bubbles: true, cancelable: true })), true)`,
    );
    await sleep(900);
    const train = await webContents.executeJavaScript(`({
      station: document.querySelector('[data-station-body]')?.getAttribute('data-station-body') ?? null,
      bill: document.querySelector('[data-train-bill]')?.getAttribute('data-train-bill') ?? null,
      sentence: document.querySelector('[data-train-bill]')?.textContent ?? null,
      cells: document.querySelectorAll('.bill-cell').length,
    })`);

    // The reference read, provoked the way a person provokes it: an open folder, a config, a rename.
    process.env['KEPLER_PICK_FOLDER'] = PROJECT;
    await key('o');
    await sleep(1200);
    const workbench = await webContents.executeJavaScript(`(() => {
      const rows = [...document.querySelectorAll('[data-binding]')];
      const rename = document.querySelector('[data-rename]');
      if (rename instanceof HTMLElement) rename.click();
      return { rows: rows.length, rename: rename === null ? null : rename.getAttribute('data-rename') };
    })()`);
    await sleep(1200);
    const references = await webContents.executeJavaScript(`({
      count: document.querySelector('[data-rename-reference-count]')?.textContent ?? null,
      rows: [...document.querySelectorAll('[data-rename-reference]')].map((row) => row.textContent),
      refusal: document.querySelector('[data-rename-references-refusal]')?.textContent ?? null,
    })`);

    const reading = { rail, record, train, workbench, references };
    writeFileSync(path.join(USER_DATA, 'polish-probe.json'), `${JSON.stringify(reading, null, 2)}\n`);
    console.log(`KEPLER_POLISH_PROBE=${JSON.stringify(reading, null, 2)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(0);
  } catch (error) {
    console.error('probe-polish: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
