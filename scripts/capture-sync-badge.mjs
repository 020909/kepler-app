#!/usr/bin/env node
/**
 * Renders the simultaneity badge on a real dataset and reads what it says.
 *
 * The dataset is the one `scripts/demo-workspace.mjs` writes: a v3 export whose telemetry carries a
 * `timestamp` per row and whose picture is an mp4 with a declared frame rate and no per-frame stamp.
 * That is the honest case the row exists for — *sync assumed · shared frame index* in amber, and no
 * number anywhere in the badge, because nothing measured one.
 *
 * The probe is the evidence; the PNG beside it is decoration, because this machine's hidden window
 * does not repaint.
 *
 *   ~/.capy/work/kepler-mutex.sh sync-badge-render npx electron scripts/capture-sync-badge.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-sync-badge-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
process.env['KEPLER_HIDDEN'] = '1';
app.disableHardwareAcceleration();

const WIDTH = 1440;
const HEIGHT = 900;
const SETTLE_MS = 1500;

const outputDir = path.resolve(process.argv[2] ?? 'renders/sync');
const dataset = path.resolve(process.argv[3] ?? '/tmp/kepler-sync-dataset');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const badge = document.querySelector('[data-sync-basis]');
    return {
      station: document.querySelector('[data-station][aria-current="true"]')?.getAttribute('data-station') ?? null,
      basis: badge?.getAttribute('data-sync-basis') ?? null,
      badge: badge?.getAttribute('data-sync-badge') ?? null,
      text: badge?.textContent ?? null,
      decidingStream: document.querySelector('[data-sync-deciding-stream]')?.textContent ?? null,
      colour: badge === null || badge === undefined ? null : getComputedStyle(badge.querySelector('.episode-sync-badge') ?? badge).color,
      facts: document.querySelector('.episode-facts')?.textContent ?? null,
    };
  })()`);
}

async function waitFor(webContents, expression, attempts = 60) {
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
    if (!existsSync(dataset)) throw new Error(`no dataset at ${dataset}; run scripts/demo-workspace.mjs --out ${dataset}`);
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

    const rail = await waitFor(webContents, `document.querySelector('[data-station="visualise"]') !== null`);
    await webContents.executeJavaScript(`document.querySelector('[data-station="visualise"]').click()`);
    const painted = await waitFor(webContents, `document.querySelector('[data-sync-basis]') !== null`);
    await sleep(SETTLE_MS);

    const image = await webContents.capturePage();
    const shot = path.join(outputDir, 'sync-badge.png');
    writeFileSync(shot, image.toPNG());

    const measured = await probe(webContents);
    const probeFile = path.join(outputDir, 'sync-badge-probe.json');
    const report = {
      head: process.env['KEPLER_HEAD'] ?? null,
      rail,
      painted,
      dataset,
      shot,
      ...measured,
      evidence: 'the probe is the proof; the PNG is not',
    };
    writeFileSync(probeFile, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({ probe: probeFile, ...report }, null, 2));
    window.destroy();

    const ok =
      painted &&
      measured.basis === 'assumed' &&
      measured.badge === 'sync assumed · shared frame index' &&
      /\\bsync assumed · shared frame index\\b/.test(measured.text ?? '') &&
      !/[0-9]\\s*ms/.test(measured.text ?? '');
    rmSync(USER_DATA, { recursive: true, force: true });
    if (!ok) {
      console.error('sync badge capture: the probe does not show an assumed contract with no number');
      app.exit(1);
      return;
    }
    app.exit(0);
  } catch (error) {
    console.error('sync badge capture failed:', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
