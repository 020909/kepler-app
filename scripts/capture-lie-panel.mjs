#!/usr/bin/env node
/**
 * Renders the physics lie panel on the demo fixture, at both widths, and reads what it shows.
 *
 * The window is the application's own main process, imported from `out/main`, so the scan, the
 * markers and the overlay channels are the ones a person's click reaches. The folder comes from a
 * `#project=` hash; the station is chosen by pressing the Code shortcut the way a person would.
 *
 * The PNG is decoration and the probe is the evidence. On this machine a hidden offscreen window
 * does not repaint, so a screenshot can be an hour old and byte-identical to the last one; this
 * script hashes every capture and prints a line saying the PNG is not evidence when two match.
 *
 *   ~/.capy/work/kepler-mutex.sh lie-panel-capture npx electron scripts/capture-lie-panel.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-lie-panel-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 1440, height: 900, name: '1440x900' },
];
const SETTLE_MS = 900;

const outputDir = path.resolve(process.argv[2] ?? 'renders/k5-lie-panel');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const project = path.resolve(import.meta.dirname, '../fixtures/lies/demo-degrees');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Everything the panel says, read from the DOM rather than from the code. */
function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const rows = [...document.querySelectorAll('[data-workspace-diagnostic]')].map((row) => ({
      id: row.getAttribute('data-workspace-diagnostic'),
      code: row.querySelector('[data-severity]')?.textContent ?? null,
      path: row.querySelector('.workspace-path')?.textContent ?? null,
    }));
    return {
      panel: document.querySelector('[data-workspace]')?.getAttribute('data-workspace') ?? null,
      filters: [...document.querySelectorAll('[data-workspace-filter]')].map((node) => node.textContent),
      rows,
      groups: [...document.querySelectorAll('[data-finding-group]')].map((group) => ({
        key: group.getAttribute('data-finding-group'),
        count: group.querySelector('.workspace-finding-count')?.textContent ?? null,
      })),
      empty: text('[data-workspace-findings-empty]'),
      runPanel: document.querySelector('[data-runtime-lies]')?.getAttribute('data-runtime-lies') ?? null,
      runNote: text('[data-runtime-note="no-run"]'),
      physical: document.querySelector('[data-physical-view]')?.getAttribute('data-physical-view') ?? null,
      mass: text('[data-physical-mass]'),
      studio: document.querySelector('[data-station]')?.getAttribute('data-station') ?? null,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function waitFor(webContents, selector, attempts = 40) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const found = await webContents.executeJavaScript(`document.querySelector(${JSON.stringify(selector)}) !== null`);
    if (found === true) return true;
    await sleep(250);
  }
  return false;
}

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    if (!existsSync(path.join(project, 'robot.xml'))) throw new Error(`no demo fixture at ${project}`);
    for (const created of BrowserWindow.getAllWindows()) created.destroy();
    mkdirSync(outputDir, { recursive: true });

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
    await window.loadFile(indexFile, { hash: `project=${encodeURIComponent(project)}` });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');

    // The Code station, by the key a person presses rather than by a store write.
    webContents.sendInputEvent({ type: 'keyDown', keyCode: '2' });
    webContents.sendInputEvent({ type: 'keyUp', keyCode: '2' });
    await sleep(SETTLE_MS);
    const found = await waitFor(webContents, '[data-workspace]');
    await sleep(SETTLE_MS);

    const written = [];
    const digests = [];
    const shoot = async (state) => {
      for (const size of SIZES) {
        window.setContentSize(size.width, size.height);
        await sleep(SETTLE_MS);
        const image = await webContents.capturePage();
        const bytes = image.toPNG();
        const file = path.join(outputDir, `lie-panel-${state}-${size.name}.png`);
        writeFileSync(file, bytes);
        written.push(file);
        digests.push({ state, size: size.name, sha256: createHash('sha256').update(bytes).digest('hex').slice(0, 16) });
      }
    };

    await shoot('found');
    const measured = await probe(webContents);

    // The fix's own state: press Declare degrees and capture the diff it would write.
    const reviewOpened = await webContents.executeJavaScript(`(() => {
      const press = document.querySelector('[data-overlay-fix="degrees"]');
      if (press === null) return false;
      press.click();
      return true;
    })()`);
    await sleep(SETTLE_MS);
    const review = await webContents.executeJavaScript(`(() => ({
      path: document.querySelector('[data-overlay-diff]')?.previousElementSibling?.textContent ?? null,
      diff: document.querySelector('[data-overlay-diff]')?.textContent ?? null,
      apply: document.querySelector('[data-overlay-apply]') !== null,
    }))()`);
    await shoot('review');
    const probeFile = path.join(outputDir, 'lie-panel-probe.json');
    const previous = path.join(outputDir, 'lie-panel-probe.prev.json');
    const repeats = [];
    for (const [at, digest] of digests.entries()) {
      for (const earlier of digests.slice(0, at)) {
        if (earlier.sha256 === digest.sha256) repeats.push(`${digest.state}/${digest.size} repeats ${earlier.state}/${earlier.size}`);
      }
    }
    if (existsSync(previous)) {
      const before = JSON.parse(readFileSync(previous, 'utf8'));
      for (const digest of digests) {
        if ((before.captures ?? []).some((entry) => entry.sha256 === digest.sha256)) repeats.push(`${digest.state}/${digest.size} repeats the previous run`);
      }
    }
    const document = { fixture: project, built: indexFile, found, ...measured, reviewOpened, review, captures: digests, repeats };
    writeFileSync(probeFile, `${JSON.stringify(document, null, 2)}\n`);
    writeFileSync(previous, `${JSON.stringify(document, null, 2)}\n`);

    console.log(`lie-panel: ${measured.rows.length} finding row(s), panel ${measured.panel}, run panel ${measured.runPanel}`);
    console.log(`lie-panel: review ${reviewOpened ? 'opened' : 'did not open'} at ${review.path ?? 'no path'}`);
    console.log(`lie-panel: probe ${probeFile}`);
    for (const repeat of repeats) console.log(`lie-panel: ${repeat} — the PNG is NOT evidence for that state; the probe is.`);
    if (!found) throw new Error('the workspace panel never rendered');
  } catch (error) {
    console.error(`capture-lie-panel: ${error instanceof Error ? error.message : String(error)}`);
    app.exit(1);
  } finally {
    app.exit(0);
  }
});
