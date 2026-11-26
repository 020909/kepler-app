#!/usr/bin/env node
/**
 * Renders the labelled reconstruction and reads back the lines it drew, from the frame it captured.
 *
 * Two states, one device and one picture each: the take as recorded (the strip with its divergence
 * marked) and the same take after the scrub target has been pressed, so the frame the sentence names
 * is the frame the readout names. The probe is what proves the numbers on the panel came from the
 * recording rather than from a screen that merely looks plausible.
 *
 *   ~/.capy/work/kepler-mutex.sh e1-reconstruct-render node scripts/capture-reconstruct.mjs renders/KEPL-75
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * The application's own main process is imported before `app` is ready: it registers the privilege
 * of the bundle's scheme at module load, and a harness that imports it after ready gets a refusal
 * instead of a window. Its handlers are what the panel's one read goes through.
 */
await import(path.join(import.meta.dirname, '../out/main/index.js'));

const USER_DATA = path.join(os.tmpdir(), `kepler-reconstruct-render-${process.pid}`);
app.setPath('userData', USER_DATA);
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;

const HOME = process.env.HOME ?? '';
const dataset = process.env.KEPLER_DATASET ?? path.join(HOME, '.capy/work/kepler-demo-workspace');
const outputDir = path.resolve(process.argv[2] ?? 'renders/reconstruct');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const panel = document.querySelector('[data-reconstruct]');
    return {
      state: panel?.getAttribute('data-reconstruct') ?? null,
      tolerance: panel?.getAttribute('data-tolerance') ?? null,
      sentence: text('[data-reconstruct-sentence]'),
      kind: text('.reconstruct-kind'),
      note: text('[data-reconstruct-note]'),
      target: text('[data-reconstruct-target]'),
      targetFrame: document.querySelector('[data-reconstruct-target]')?.getAttribute('data-reconstruct-target') ?? null,
      tick: text('[data-reconstruct-tick]'),
      past: document.querySelector('[data-past-tolerance]')?.getAttribute('data-past-tolerance') ?? null,
      marks: document.querySelectorAll('.reconstruct-mark').length,
      pastMarks: document.querySelectorAll('.reconstruct-mark.is-past').length,
      divergedMark: document.querySelector('[data-diverged-frame]')?.getBoundingClientRect().left ?? null,
      cursorMark: document.querySelector('[data-cursor-frame]')?.getBoundingClientRect().left ?? null,
      stripWidth: Math.round(document.querySelector('.reconstruct-strip')?.getBoundingClientRect().width ?? 0),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    if (!existsSync(dataset)) throw new Error(`no dataset at ${dataset}`);

    process.env['KEPLER_HIDDEN'] = '1';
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
    await window.loadFile(indexFile, { hash: `dataset=${dataset}&adopt=none&sweep=slow&paint=hold` });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await webContents.executeJavaScript(`document.querySelector('[data-station="replay"]')?.click()`);

    for (let attempt = 0; attempt < 200; attempt += 1) {
      const ready = await webContents.executeJavaScript(
        `document.querySelector('[data-reconstruct]') !== null`,
      );
      if (ready) break;
      await sleep(100);
    }
    const state = await webContents.executeJavaScript(
      `(() => ({
        state: document.querySelector('[data-reconstruct]')?.getAttribute('data-reconstruct') ?? null,
        refusal: document.querySelector('[data-reconstruct-refusal]')?.textContent ?? null,
        body: document.body.innerText.slice(0, 300),
      }))()`,
    );
    console.error('reconstruct probe state', JSON.stringify(state));
    await sleep(SETTLE_MS);

    mkdirSync(outputDir, { recursive: true });
    const written = [];

    // The take as it lands, with the divergence marked and nothing scrubbed.
    window.setContentSize(SIZES[0].width, SIZES[0].height);
    await sleep(SETTLE_MS);
    const first = await webContents.capturePage();
    const firstPng = first.toPNG();
    const firstFile = path.join(outputDir, 'reconstruct-take.png');
    writeFileSync(firstFile, firstPng);
    written.push({ file: firstFile, bytes: firstPng.length, reconstruct: await probe(webContents) });

    // The same take after the sentence's own scrub target has been pressed.
    await webContents.executeJavaScript(
      `document.querySelector('[data-reconstruct-target]')?.click()`,
    );
    await sleep(SETTLE_MS);
    const scrubbed = await webContents.capturePage();
    const scrubbedPng = scrubbed.toPNG();
    const scrubbedFile = path.join(outputDir, 'reconstruct-scrubbed.png');
    writeFileSync(scrubbedFile, scrubbedPng);
    written.push({ file: scrubbedFile, bytes: scrubbedPng.length, reconstruct: await probe(webContents) });

    // The same panel at the wider size, so the strip is read at two widths.
    window.setContentSize(SIZES[1].width, SIZES[1].height);
    await sleep(SETTLE_MS);
    const wide = await webContents.capturePage();
    const widePng = wide.toPNG();
    const wideFile = path.join(outputDir, 'reconstruct-2560x1440.png');
    writeFileSync(wideFile, widePng);
    written.push({ file: wideFile, bytes: widePng.length, reconstruct: await probe(webContents) });

    console.log(`KEPLER_RECONSTRUCT=${JSON.stringify(written)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-reconstruct: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
