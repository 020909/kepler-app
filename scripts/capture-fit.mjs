#!/usr/bin/env node
/**
 * Renders what one key does at each tempo, from the same window and the same folder:
 * at Take a `,` press moves the transport and leaves the selection, at Fit the same press
 * steps the iteration and leaves the transport.
 *
 * The probe records both the selected row and the playhead for every frame, and the
 * harness fails when the presses did not move what they claim to move, because a
 * screenshot that looks right and a selection that never moved are two different claims.
 *
 *   ~/.capy/work/kepler-mutex.sh fit-render npx electron scripts/capture-fit.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-fit-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;

const HOME = process.env.HOME ?? '';
const root = process.env.KEPLER_FOSSILS ?? path.join(HOME, '.capy/work/e1/fossils/lab');
const outputDir = path.resolve(process.argv[2] ?? 'renders/fit');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const selected = document.querySelector('.strip-iteration[aria-pressed="true"]');
    const iterationSection = [...document.querySelectorAll('.inspector-section')]
      .find((section) => section.textContent.startsWith('Iteration'));
    return {
      tempo: document.querySelector('.tempo-word[aria-pressed="true"]')?.textContent ?? null,
      iterations: document.querySelectorAll('.strip-iteration').length,
      selected: selected?.getAttribute('data-iteration') ?? null,
      selectedLine: selected?.textContent ?? null,
      change: text('[data-change]'),
      iterationRows: iterationSection === null ? 0 : iterationSection.querySelectorAll('.row').length,
      claim: text('[data-iteration-claim]'),
      run: text('[data-iteration-run]'),
      missing: text('[data-iteration-missing]'),
      join: text('[data-iteration-join]'),
      playhead: document.querySelector('.compare-playhead')?.style.left ?? null,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

/** The shell's keymap listens on the window, so a keystroke is a dispatched event. */
function press(webContents, key) {
  return webContents.executeJavaScript(
    `(window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true })), true)`,
  );
}

function click(webContents, selector) {
  return webContents.executeJavaScript(
    `(document.querySelector(${JSON.stringify(selector)})?.click(), true)`,
  );
}

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    if (!existsSync(root)) throw new Error(`no fossil folder at ${root}`);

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
    const hash = `fossils=${encodeURIComponent(root)}&launch=ready&adopt=none`;
    await window.loadFile(indexFile, { hash });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await sleep(SETTLE_MS + 600);

    // The transport is drawn on the comparison, so that is the station both tempos are
    // captured from; it is also where a person changing scale would be standing.
    await click(webContents, '[data-station="replay"]');
    await sleep(SETTLE_MS);

    mkdirSync(outputDir, { recursive: true });
    // A frame left by an earlier run is a frame this run does not vouch for, and the
    // duplicate check would pass or fail against pictures nobody just took.
    for (const name of readdirSync(outputDir)) {
      if (name.startsWith('fit-') && name.endsWith('.png')) rmSync(path.join(outputDir, name));
    }
    const written = [];
    let take;
    let beforeTake;
    let beforeFit;
    let afterFit;
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);

      // Take tempo: `,` is a frame of the transport, and the selection must not move.
      await click(webContents, '[data-tempo="take"]');
      await click(webContents, '.strip-iteration');
      await sleep(SETTLE_MS);
      beforeTake = await probe(webContents);
      await press(webContents, ',');
      await sleep(SETTLE_MS);
      take = await probe(webContents);
      if (take.playhead === beforeTake.playhead) {
        throw new Error(`Take tempo: the comma did not move the playhead (${take.playhead})`);
      }
      if (take.selected !== beforeTake.selected) {
        throw new Error(`Take tempo: the comma moved the selection ${beforeTake.selected} to ${take.selected}`);
      }

      // Fit tempo: the same key steps the iteration, and the transport stays where it was.
      await click(webContents, '[data-tempo="fit"]');
      await click(webContents, '.strip-iteration');
      await sleep(SETTLE_MS);
      beforeFit = await probe(webContents);
      await press(webContents, ',');
      await sleep(SETTLE_MS);
      afterFit = await probe(webContents);
      if (afterFit.selected === beforeFit.selected) {
        throw new Error(`Fit tempo: the comma did not step the iteration (${afterFit.selected})`);
      }
      if (afterFit.playhead !== beforeFit.playhead) {
        throw new Error(`Fit tempo: the comma moved the playhead ${beforeFit.playhead} to ${afterFit.playhead}`);
      }
      // A folder that holds a ledger has to say on screen that its claims cannot be attached
      // yet, rather than looking like a folder with no claims at all.
      if (process.env['KEPLER_JOIN'] === 'required' && afterFit.join === null) {
        throw new Error('the folder holds a claim ledger and the inspector says nothing about it');
      }

      for (const state of ['take', 'fit-before', 'fit-after']) {
        // The tempo of a frame is the tempo it was captured at, so it is set again here
        // rather than left to whatever the last press did.
        await click(webContents, `[data-tempo="${state === 'take' ? 'take' : 'fit'}"]`);
        if (state === 'fit-before') {
          await click(webContents, '.strip-iteration');
        } else if (state === 'fit-after') {
          await click(webContents, `[data-iteration="${afterFit.selected}"]`);
        }
        await sleep(SETTLE_MS);
        const image = await webContents.capturePage();
        const png = image.toPNG();
        const file = path.join(outputDir, `fit-${state}-${size.name}.png`);
        writeFileSync(file, png);
        const { width, height } = image.getSize();
        written.push({ file, width, height, bytes: png.length, state, probe: await probe(webContents) });
      }
    }

    console.log(
      `KEPLER_FIT=${JSON.stringify(
        { take, beforeTake, beforeFit, afterFit, written },
        null,
        2,
      )}`,
    );
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-fit: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
