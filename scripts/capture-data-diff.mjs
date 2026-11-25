#!/usr/bin/env node
/**
 * Renders the data diff: three columns of what moved between two pinned reference sets, the strip,
 * the per-task table, and the sentence a panel with no dataset open gives.
 *
<<<<<<< HEAD
 * Two of the frames are drawn over two pins the product itself wrote: the capture opens a real
 * dataset, runs the registry's `pin-episodes` action twice through the window's own bridge, over
 * two slices of the table, and then draws the diff of the two pins that landed. Nothing about that
 * pair is typed for the picture — the hashes are content hashes of the data and camera files on
 * disk, and the task names come out of the dataset's own meta/tasks.parquet.
 *
 *   ~/.capy/work/kepler-mutex.sh data-render npx electron scripts/capture-data-diff.mjs [outputDir]
 *
 * `KEPLER_DATA_REAL` names the dataset folder the real pair is pinned from; it defaults to a
 * working copy of the libero fixture, made under ~/.capy/work for this run and removed afterwards.
 * The copy exists because every dataset on this machine was pruned of its camera files: the copy
 * carries libero's two surviving mp4s at the paths its own `meta/info.json` declares, which makes
 * episodes 0, 1 and 2 whole and nothing after them. The live fixture is never written to — a pin
 * placed in it would break the dataset verification that asserts those folders are pruned, and the
 * machine's data is not this capture's to change.
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { cpSync } from 'node:fs';
=======
 *   ~/.capy/work/kepler-mutex.sh data-render npx electron scripts/capture-data-diff.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
>>>>>>> origin/main
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-data-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;

const outputDir = path.resolve(process.argv[2] ?? 'renders/data-diff');
<<<<<<< HEAD
const LIBERO = path.join(process.env['HOME'] ?? '', '.capy/work/kepler-datasets/libero');
const COPY = path.join(process.env['HOME'] ?? '', '.capy/work/kepler-data-diff-copy');

/**
 * A working copy of the pruned fixture with its surviving camera files put where its info says
 * they belong. Made fresh each run and removed at the end, so the fixture stays as it was found.
 */
function prepareCopy() {
  if (process.env['KEPLER_DATA_REAL'] !== undefined) return process.env['KEPLER_DATA_REAL'];
  rmSync(COPY, { recursive: true, force: true });
  mkdirSync(COPY, { recursive: true });
  cpSync(path.join(LIBERO, 'meta'), path.join(COPY, 'meta'), { recursive: true });
  cpSync(path.join(LIBERO, 'data'), path.join(COPY, 'data'), { recursive: true });
  const restored = [
    ['image-chunk000-file000.mp4', 'observation.images.image'],
    ['image2-chunk000-file000.mp4', 'observation.images.image2'],
  ];
  for (const [file, key] of restored) {
    const into = path.join(COPY, 'videos', key, 'chunk-000');
    mkdirSync(into, { recursive: true });
    copyFileSync(path.join(LIBERO, file), path.join(into, 'file-000.mp4'));
  }
  return COPY;
}

const REAL_DATASET = prepareCopy();
=======
>>>>>>> origin/main
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const ticks = [...document.querySelectorAll('[data-tick]')];
    const tally = {};
    for (const tick of ticks) {
      const kind = tick.getAttribute('data-tick');
      tally[kind] = (tally[kind] ?? 0) + 1;
    }
    return {
      drawn: document.querySelector('[data-data-diff]')?.getAttribute('data-data-diff') ?? null,
      summary: text('[data-data-summary]'),
      absence: text('[data-data-absence]'),
      datasets: text('[data-data-datasets]'),
      moved: text('[data-data-moved]'),
      counts: {
        added: document.querySelector('[data-data-added]')?.getAttribute('data-data-added') ?? null,
        removed: document.querySelector('[data-data-removed]')?.getAttribute('data-data-removed') ?? null,
        changed: document.querySelector('[data-data-changed]')?.getAttribute('data-data-changed') ?? null,
      },
      ticks: tally,
      tasks: [...document.querySelectorAll('[data-task]')].map((row) => row.textContent),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function open(webContents) {
  await webContents.executeJavaScript(
    `(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'D', metaKey: true, shiftKey: true, bubbles: true, cancelable: true })), true)`,
  );
  await sleep(SETTLE_MS);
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
    // `adopt=none` keeps the first-launch overlay off the frame; it covers any capture that does
    // not say so, which once produced two byte-identical PNGs for two different surfaces.
    await window.loadFile(indexFile, { hash: 'launch=ready&adopt=none' });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    // A cold mount: the keymap installs from the app's own effect, well after the load event. At
    // 1.1 s the body is still the shell's frame and a dispatch reaches nothing; 2.5 s is enough.
    await sleep(2500);

    mkdirSync(outputDir, { recursive: true });
    for (const name of readdirSync(outputDir)) {
      if (name.startsWith('data-') && name.endsWith('.png')) rmSync(path.join(outputDir, name));
    }

    const written = [];

    // First, no dataset open: the sentence a first launch gets rather than an empty diff.
    await open(webContents);
    {
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, 'data-nodataset-1280x800.png');
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, state: 'nodataset', probe: await probe(webContents) });
    }

    // Then the fixture: the hash change keeps this document, so the panel is closed and reopened
    // rather than navigated, and its effect reads the hash again on the way in.
    await open(webContents);
    await sleep(SETTLE_MS);
    await webContents.executeJavaScript(`(window.location.hash = 'launch=ready&adopt=none&datadiff=fixture', true)`);
    await open(webContents);
    await sleep(SETTLE_MS + 400);

    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `data-diff-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, state: 'diff', probe: await probe(webContents) });
    }

<<<<<<< HEAD
    // Two pins the product writes, then the diff of those two: the pair the drawer had never had.
    await open(webContents);
    await sleep(SETTLE_MS);
    await webContents.executeJavaScript(
      `(window.location.hash = ${JSON.stringify(`dataset=${REAL_DATASET}&adopt=none`)}, true)`,
    );
    // The dataset is read by the episode station's own effect, so the station is mounted the way a
    // person reaches it. Nothing here opens the folder by a path the product does not use.
    await webContents.executeJavaScript(
      `(document.querySelector('[data-station="visualise"]')?.click(), true)`,
    );
    await sleep(SETTLE_MS + 1500);
    await open(webContents);
    // The drawer is the signal: it says no dataset is open until the reader has one, and its
    // summary gains a diff arrow once the pins are read. The wait ends on that, not on a guess.
    let opened = false;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      const state = await webContents.executeJavaScript(
        `({
           absence: document.querySelector('[data-data-absence]')?.textContent ?? null,
           summary: document.querySelector('[data-data-summary]')?.textContent ?? null,
         })`,
      );
      if (state.absence === null && typeof state.summary === 'string' && state.summary.includes('→')) {
        opened = true;
        break;
      }
      await sleep(250);
    }
    const pins = await webContents.executeJavaScript(`(async () => {
      const made = [];
      for (const episodes of [[0, 1], [1, 2]]) {
        const receipt = await window.kepler.perform('pin-episodes', {
          root: ${JSON.stringify(REAL_DATASET)},
          params: { episodes, datasetRepo: 'lerobot/libero', datasetRevision: 'pruned-v3.0' },
        });
        made.push({ ok: receipt.ok, summary: receipt.summary, wrote: receipt.wrote.length });
      }
      return made;
    })()`).catch((error) => [{ ok: false, summary: String(error), wrote: 0 }]);
    console.log(`KEPLER_DATA_PINS=${JSON.stringify({ opened, pins }, null, 2)}`);

    // Close and reopen, because the drawer reads its pins when it opens: a panel left open would
    // show the folder it read before the two pins existed.
    await open(webContents);
    await sleep(SETTLE_MS);
    await open(webContents);
    await sleep(SETTLE_MS + 900);
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `data-diff-real-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, state: 'real', probe: await probe(webContents) });
    }

    console.log(`KEPLER_DATA=${JSON.stringify(written, null, 2)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    if (process.env['KEPLER_DATA_REAL'] === undefined) rmSync(COPY, { recursive: true, force: true });
=======
    console.log(`KEPLER_DATA=${JSON.stringify(written, null, 2)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
>>>>>>> origin/main
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-data-diff: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
<<<<<<< HEAD
    if (process.env['KEPLER_DATA_REAL'] === undefined) rmSync(COPY, { recursive: true, force: true });
=======
>>>>>>> origin/main
    app.exit(1);
  }
});
