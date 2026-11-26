#!/usr/bin/env node
/**
 * Renders the take query surface (spec 2.7) against a real dataset.
 *
 * The window is the application: the real main process boots, so `kepler:takes:table` is answered
 * by the same reader a person's session uses. The hash names only *which folder* is open — it is
 * the harness's stand-in for the native folder picker — and the panel then opens by the keystroke a
 * person presses, switches by the tab a person clicks, and builds the question by the buttons a
 * person clicks. Every row on every frame comes from that dataset's own parquet, and the chip comes
 * from the real `saveTakeChip` channel writing the profile's chip file.
 *
 * The report printed at the end is the DOM probe: what the panel says, which rows it answered, and
 * the measured read time, which no fixture can have.
 *
 *   ~/.capy/work/kepler-mutex.sh takes-render npx electron scripts/capture-takes.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-takes-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const DATASET = process.env['KEPLER_TAKES_DATASET'] ?? path.join(os.homedir(), '.capy/work/kepler-datasets/libero');
const SETTLE_MS = 800;

const outputDir = path.resolve(process.argv[2] ?? 'renders/KEPL-80');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    return {
      state: document.querySelector('[data-takes]')?.getAttribute('data-takes') ?? null,
      summary: text('[data-takes-summary]'),
      absence: text('[data-takes-absence]'),
      refusal: text('[data-takes-refusal]'),
      note: text('[data-takes-note]'),
      columns: [...document.querySelectorAll('[data-take-column]')]
        .filter((node) => node.getAttribute('aria-pressed') === 'true')
        .map((node) => node.getAttribute('data-take-column')),
      filters: [...document.querySelectorAll('[data-take-filter]')].map((node) => ({
        column: node.getAttribute('data-take-filter'),
        op: node.querySelector('select')?.value ?? null,
        value: node.querySelector('input')?.value ?? null,
      })),
      rows: [...document.querySelectorAll('[data-take-row]')].map((row) => row.getAttribute('data-take-row')),
      cells: [...document.querySelectorAll('[data-take-row]')].slice(0, 3).map((row) =>
        [...row.querySelectorAll('td')].map((cell) => cell.textContent),
      ),
      chips: [...document.querySelectorAll('[data-take-chip]')].map((chip) => ({
        id: chip.getAttribute('data-take-chip'),
        name: chip.querySelector('button')?.textContent ?? null,
      })),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function click(webContents, expression) {
  return webContents.executeJavaScript(
    `(() => { const at = ${expression}; if (!at) return false; at.click(); return true; })()`,
  );
}

async function type(webContents, selector, value) {
  return webContents.executeJavaScript(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
}

async function pick(webContents, selector, value) {
  return webContents.executeJavaScript(`(() => {
    const select = document.querySelector(${JSON.stringify(selector)});
    if (!select) return false;
    select.value = ${JSON.stringify(value)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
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

    /** The folder, named for the harness exactly as `#project=` names a workbench. */
    const hash = `launch=ready&adopt=none&dataset=${encodeURIComponent(DATASET)}`;
    await window.loadFile(indexFile, { hash });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await sleep(SETTLE_MS + 1500);

    const ready = await webContents.executeJavaScript(`(() => {
      const facts = document.querySelector('.episode-facts')?.textContent ?? '';
      return { station: document.querySelector('[data-station-body]')?.getAttribute('data-station-body') ?? null, facts };
    })()`);
    console.log(`kepler-takes: dataset opened ${JSON.stringify(ready)}`);

    /** The drawer, by the keystroke a person presses. */
    await webContents.executeJavaScript(
      `(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', metaKey: true, shiftKey: true, bubbles: true, cancelable: true })), true)`,
    );
    await sleep(SETTLE_MS);
    const drawer = await webContents.executeJavaScript(`document.querySelector('[data-corpus-tab="takes"]') !== null`);
    console.log(`kepler-takes: drawer open by Cmd Shift F: ${drawer}`);
    if (!drawer) throw new Error('the corpus drawer did not open on the keystroke');

    /** The tab a person clicks, which is what asks the main process for the table. */
    await click(webContents, `document.querySelector('[data-corpus-tab="takes"]')`);
    await sleep(4000);

    const frames = [];
    const at = async (size, name) => {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const state = await probe(webContents);
      const file = path.join(outputDir, `${name}-${size.name}.png`);
      writeFileSync(file, (await webContents.capturePage()).toPNG());
      frames.push({ name, size: size.name, file: path.basename(file), probe: state });
      return state;
    };

    const open = await at(SIZES[0], 'takes-open');

    /** `every take where the gripper stalled`: the filter a person adds, then `true`. */
    await pick(webContents, 'select[name="take-add-column"]', 'stalled');
    await sleep(300);
    await click(webContents, `[...document.querySelectorAll('button')].find((b) => b.textContent === 'add filter')`);
    await sleep(600);
    await type(webContents, 'input[name="take-value-0"]', 'true');
    await sleep(900);
    const stalled = await at(SIZES[0], 'takes-stalled');

    /** …and the task was stack the blocks: a second filter, a substring rather than an equality. */
    await pick(webContents, 'select[name="take-add-column"]', 'task');
    await sleep(300);
    await click(webContents, `[...document.querySelectorAll('button')].find((b) => b.textContent === 'add filter')`);
    await sleep(600);
    await pick(webContents, 'select[name="take-op-1"]', 'contains');
    await sleep(300);
    await type(webContents, 'input[name="take-value-1"]', 'Kobayashi');
    await sleep(900);
    const asked = await at(SIZES[1], 'takes-asked');

    /** The question kept, through the real chip channel. */
    await type(webContents, 'input[name="take-chip-name"]', 'stalled, Kobayashi');
    await sleep(300);
    await click(webContents, `document.querySelector('[data-takes-save]')`);
    await sleep(1500);
    const saved = await at(SIZES[0], 'takes-chip');

    /** A number column asked for a word: the refusal is the panel's own, and no row is drawn. */
    await pick(webContents, 'select[name="take-add-column"]', 'frames');
    await sleep(300);
    await click(webContents, `[...document.querySelectorAll('button')].find((b) => b.textContent === 'add filter')`);
    await sleep(600);
    await type(webContents, 'input[name="take-value-2"]', 'many');
    await sleep(900);
    const refused = await at(SIZES[0], 'takes-refusal');

    const chipFile = path.join(USER_DATA, 'take-queries.json');
    console.log(
      `kepler-takes: report ${JSON.stringify({
        dataset: DATASET,
        frames: frames.map((frame) => ({ name: frame.name, size: frame.size, file: frame.file })),
        open,
        stalled,
        asked,
        saved: saved.chips,
        refused: { state: refused.state, refusal: refused.refusal, rows: refused.rows.length },
        overflowX: frames.map((frame) => frame.probe.overflowX),
      })}`,
    );
    console.log(
      `kepler-takes: ${readdirSync(outputDir).filter((name) => name.endsWith('.png')).length} frames in ${outputDir}, chip file written=${existsSync(chipFile)}`,
    );
    window.destroy();
  } catch (error) {
    console.log(`kepler-takes: FAILED ${error instanceof Error ? error.stack : String(error)}`);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
});
