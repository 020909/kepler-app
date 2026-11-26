#!/usr/bin/env node
/**
 * Clicks a take in the corpus drawer's query and reads where the app landed.
 *
 * The row a person clicks is not a request to see frame zero: the take table measures the frame the
 * recording goes wrong at, and the note under the table is what says so. This probe boots the built
 * app on a real dataset, opens the drawer the way a person does (`Shift F`), opens the takes tab,
 * clicks the first take that has a measured frame, and reads the note and the episode table back out
 * of the DOM.
 *
 * The probe is the evidence; the PNG beside it is decoration, because this machine's hidden window
 * does not repaint.
 *
 *   ~/.capy/work/kepler-mutex.sh take-open-render npx electron scripts/capture-take-open.mjs [outputDir] [dataset]
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-take-open-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
process.env['KEPLER_HIDDEN'] = '1';
app.disableHardwareAcceleration();

const WIDTH = 1440;
const HEIGHT = 900;
const SETTLE_MS = 1200;

const outputDir = path.resolve(process.argv[2] ?? 'renders/take-open');
const dataset = path.resolve(process.argv[3] ?? '/tmp/kepler-sync-dataset');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(webContents, expression, attempts = 80) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const found = await webContents.executeJavaScript(expression);
    if (found === true) return true;
    await sleep(250);
  }
  return false;
}

await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    for (const created of BrowserWindow.getAllWindows()) created.destroy();
    mkdirSync(outputDir, { recursive: true });

    const window = new BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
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
    await window.loadFile(indexFile, { hash: `dataset=${encodeURIComponent(dataset)}` });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await waitFor(webContents, `document.querySelector('[data-station="visualise"]') !== null`);
    await webContents.executeJavaScript(`document.querySelector('[data-station="visualise"]')?.click() ?? null`);

    // The drawer's own key, because the drawer only opens the way a person opens it.
    await webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', shiftKey: true, metaKey: true, bubbles: true }))`);
    const opened = await waitFor(webContents, `document.querySelector('[data-corpus-tab="takes"]') !== null`);
    await webContents.executeJavaScript(`document.querySelector('[data-corpus-tab="takes"]')?.click() ?? null`);
    const listed = await waitFor(webContents, `document.querySelectorAll('[data-take-row]').length > 0`);

    // The first row whose take table measured a frame: a row with no measured frame is a
    // legitimate state (the note says so), so the probe walks the rows rather than trusting the
    // first one to be interesting.
    const clicked = await webContents.executeJavaScript(`(async () => {
      for (const row of document.querySelectorAll('[data-take-row]')) {
        const button = row.querySelector('.takes-open');
        if (button === null) continue;
        const id = row.getAttribute('data-take-row');
        button.click();
        await new Promise((resolve) => setTimeout(resolve, 60));
        const note = document.querySelector('[data-takes-note]')?.textContent ?? '';
        if (/at frame \\d+/.test(note)) return { id, note };
      }
      return null;
    })()`);
    await sleep(SETTLE_MS);

    const measured = await webContents.executeJavaScript(`(() => ({
      note: document.querySelector('[data-takes-note]')?.textContent ?? null,
      station: document.querySelector('[data-station][aria-current="true"]')?.getAttribute('data-station') ?? null,
      selected: document.querySelector('.episode-row[data-selected="true"]')?.getAttribute('data-episode')
        ?? document.querySelector('[data-episode][aria-selected="true"]')?.getAttribute('data-episode')
        ?? null,
    }))()`);

    const image = await webContents.capturePage();
    const shot = path.join(outputDir, 'take-open.png');
    writeFileSync(shot, image.toPNG());

    const probeFile = path.join(outputDir, 'take-open-probe.json');
    const report = {
      head: process.env['KEPLER_HEAD'] ?? null,
      dataset,
      opened,
      listed,
      clicked,
      shot,
      ...measured,
      evidence: 'the probe is the proof; the PNG is not',
    };
    writeFileSync(probeFile, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({ probe: probeFile, ...report }, null, 2));
    window.destroy();

    const ok =
      opened &&
      listed &&
      clicked !== null &&
      /at frame \d+/.test(clicked.note ?? '') &&
      /at frame \d+/.test(measured.note ?? '') &&
      measured.station === 'visualise';
    rmSync(USER_DATA, { recursive: true, force: true });
    if (!ok) {
      console.error('take open capture: the row did not land on a measured frame');
      app.exit(1);
      return;
    }
    app.exit(0);
  } catch (error) {
    console.error('take open capture failed:', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
