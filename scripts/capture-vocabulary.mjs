#!/usr/bin/env node
/**
 * Renders the vocabulary panel on a project whose four lists genuinely disagree, and reads what a
 * person would read: the sentences in the band, the two columns, and which rows carry the
 * highlight. The fixture is `fixtures/vocabulary` — seven joints in the model, six names in the
 * dataset with position 2 renamed — so a panel that agreed here would be the bug.
 *
 * The probe is the evidence; the PNG beside it is decoration, because this machine's hidden window
 * does not repaint.
 *
 *   ~/.capy/work/kepler-mutex.sh vocabulary-render npx electron scripts/capture-vocabulary.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-vocabulary-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
process.env['KEPLER_HIDDEN'] = '1';
app.disableHardwareAcceleration();

const WIDTH = 1440;
const HEIGHT = 900;
const SETTLE_MS = 1500;

const outputDir = path.resolve(process.argv[2] ?? 'renders/vocabulary');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const project = path.resolve(import.meta.dirname, '../fixtures/vocabulary');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    return {
      state: document.querySelector('[data-vocabulary]')?.getAttribute('data-vocabulary') ?? null,
      width: document.querySelector('[data-vocabulary-width]')?.getAttribute('data-vocabulary-width') ?? null,
      sentences: [...document.querySelectorAll('[data-vocabulary-sentence]')].map((node) => node.textContent),
      sources: text('[data-vocabulary-sources]'),
      rows: [...document.querySelectorAll('[data-vocabulary-row]')].map((row) => ({
        position: row.getAttribute('data-vocabulary-row'),
        diverges: row.getAttribute('data-vocabulary-diverges'),
        text: row.textContent,
      })),
    };
  })()`);
}

async function waitFor(webContents, selector, attempts = 60) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const found = await webContents.executeJavaScript(
      `document.querySelector(${JSON.stringify(selector)}) !== null`,
    );
    if (found === true) return true;
    await sleep(250);
  }
  return false;
}

await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    if (!existsSync(project)) throw new Error(`no vocabulary fixture at ${project}`);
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
    await window.loadFile(indexFile, { hash: `project=${encodeURIComponent(project)}` });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    const ready = await waitFor(webContents, '[data-vocabulary]');
    await sleep(SETTLE_MS);

    const image = await webContents.capturePage();
    const shot = path.join(outputDir, 'vocabulary.png');
    writeFileSync(shot, image.toPNG());

    const measured = await probe(webContents);
    const probeFile = path.join(outputDir, 'vocabulary-probe.json');
    const report = {
      head: process.env['KEPLER_HEAD'] ?? null,
      ready,
      shot,
      ...measured,
      evidence: 'the probe is the proof; the PNG is not',
    };
    writeFileSync(probeFile, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({ probe: probeFile, ...report }, null, 2));
    window.destroy();

    const diverged = measured.rows.filter((row) => row.diverges === 'true');
    const ok =
      ready &&
      measured.state === 'disagrees' &&
      measured.width === '7' &&
      measured.sentences.length >= 1 &&
      measured.sentences.some((sentence) => sentence.includes('position 2 is')) &&
      diverged.length === 1 &&
      diverged[0].position === '2';
    rmSync(USER_DATA, { recursive: true, force: true });
    if (!ok) {
      console.error('vocabulary capture: the probe does not show the join on screen');
      app.exit(1);
      return;
    }
    app.exit(0);
  } catch (error) {
    console.error('vocabulary capture failed:', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
