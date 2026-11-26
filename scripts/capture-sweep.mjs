#!/usr/bin/env node
/**
 * Renders the sweep surface: the definition a person edits, the quota it states before it runs, the
 * boundary the sequential stop reads, and the rows its runs reported — including the run that
 * produced no checkpoint and therefore no metric, and the winner with `promote` on it.
 *
 * The boundary frames are the two states the stopping rule has: a sweep still deciding, which shows
 * how many more pairs a resolution would take, and a sweep the boundary stopped, which shows the
 * pair count it stopped at. Both are drawn from the fixture's paired counts through the panel's own
 * helpers, and `tests/seq-fixture.test.ts` asks the sidecar for the same boundary so the numbers on
 * the frame are the product's arithmetic rather than typed onto a picture.
 *
 * The frames are drawn over the fixture in `sweep-fixtures.ts` because a hidden window on this
 * machine has no sweep book and no GPU to spend; a capture of the empty panel would prove nothing.
 * Every sentence on the frame is computed from those records by the panel's own helpers, so what a
 * reader checks is the product's arithmetic — only the inputs are typed.
 *
 * The polish frames are the two things 3.3 adds: the parallel coordinates strip over the swept knobs,
 * which is shot here across two knobs and four trials including one that measured nothing, and the
 * pruned row, which is drawn as a short bar with a cut end because the rule abandoned it at step two.
 *
 *   ~/.capy/work/kepler-mutex.sh sweep-render npx electron scripts/capture-sweep.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-sweep-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;
const HASH = 'launch=ready&adopt=none&sweep=fixture';

const outputDir = path.resolve(process.argv[2] ?? 'renders/KEPL-82');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    return {
      state: document.querySelector('[data-sweep]')?.getAttribute('data-sweep') ?? null,
      summary: text('[data-sweep-summary]'),
      base: text('[data-sweep-base]'),
      ask: text('[data-sweep-ask]'),
      stops: text('[data-sweep-stop-line]'),
      spend: text('[data-sweep-spend]'),
      winner: text('[data-sweep-winner]'),
      spent: text('[data-sweep-spent]'),
      definitions: [...document.querySelectorAll('[data-sweep-definition]')].map((row) => ({
        id: row.getAttribute('data-sweep-definition'),
        selected: row.getAttribute('data-selected'),
      })),
      fields: Object.fromEntries(
        [...document.querySelectorAll('[data-sweep-field]')].map((field) => [
          field.getAttribute('data-sweep-field'),
          field.type === 'checkbox' ? field.checked : field.value,
        ]),
      ),
      rows: [...document.querySelectorAll('[data-sweep-row]')].map((row) => ({
        id: row.getAttribute('data-sweep-row'),
        best: row.getAttribute('data-best'),
        measured: row.getAttribute('data-measured'),
        value: row.querySelector('[data-sweep-value]')?.textContent ?? null,
        promote: row.querySelector('[data-sweep-promote]') !== null,
        pruned: row.querySelector('[data-sweep-pruned]') !== null,
      })),
      coordinates: (() => {
        const strip = document.querySelector('[data-sweep-coordinates]');
        if (strip === null) return null;
        return {
          trials: strip.getAttribute('data-trials'),
          axes: [...strip.querySelectorAll('[data-sweep-axis]')].map((axis) => ({
            name: axis.getAttribute('data-sweep-axis'),
            range: axis.querySelector('.sweep-axis-range')?.textContent ?? null,
          })),
          drawn: [...strip.querySelectorAll('[data-sweep-trial]')].map((trial) => trial.getAttribute('data-sweep-trial')),
          key: text('[data-sweep-coordinates-key]'),
          absent: text('[data-sweep-coordinates-absent-trials]'),
          pruned: [...document.querySelectorAll('[data-sweep-pruned]')].map((bar) => bar.getAttribute('data-sweep-pruned')),
        };
      })(),
      metricLine: text('[data-sweep-metric-line]'),
      pruneLine: text('[data-sweep-prune-line]'),
      sequence: (() => {
        const strip = document.querySelector('[data-sweep-sequence]');
        if (strip === null) return null;
        const band = document.querySelector('[data-sweep-seq-band]');
        return {
          decided: strip.getAttribute('data-decided'),
          pairs: strip.getAttribute('data-pairs'),
          budget: strip.getAttribute('data-budget'),
          reading: text('[data-sweep-seq-reading]'),
          verdict: text('[data-sweep-seq-verdict]'),
          ties: text('[data-sweep-seq-ties]'),
          stopped: text('[data-sweep-seq-stop]'),
          ticks: [...document.querySelectorAll('[data-sweep-seq-tick]')].map((tick) => tick.getAttribute('data-sweep-seq-tick')),
          band: band === null ? null : { left: band.style.left, width: band.style.width },
        };
      })(),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function open(webContents) {
  await webContents.executeJavaScript(
    `(window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, shiftKey: true, bubbles: true, cancelable: true })), true)`,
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
    await window.loadFile(indexFile, { hash: HASH });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    // A cold mount: the keymap installs from the app's own effect, well after the load event.
    await sleep(2500);

    mkdirSync(outputDir, { recursive: true });
    const PREFIXES = ['sweep-definition', 'sweep-stopped', 'sweep-polish', 'sweep-unrun', 'sweep-refusal'];
    for (const name of readdirSync(outputDir)) {
      if (PREFIXES.some((prefix) => name.startsWith(`${prefix}-`)) && name.endsWith('.png')) {
        rmSync(path.join(outputDir, name));
      }
    }

    const written = [];
    const shoot = async (prefix, state) => {
      for (const size of SIZES) {
        window.setContentSize(size.width, size.height);
        await sleep(SETTLE_MS);
        const image = await webContents.capturePage();
        const png = image.toPNG();
        const file = path.join(outputDir, `${prefix}-${size.name}.png`);
        writeFileSync(file, png);
        const { width, height } = image.getSize();
        written.push({ file, width, height, bytes: png.length, state, probe: await probe(webContents) });
      }
    };

    // The definition the book holds, with three runs: two answers and one failure, and a boundary
    // still undecided with the pairs a resolution would take named under it.
    await open(webContents);
    await sleep(SETTLE_MS);
    await shoot('sweep-definition', 'definition');

    // The polished record: two knobs, four trials, one of them pruned at step two and one that
    // measured nothing. This is the frame for the parallel coordinates strip and the cut bar.
    await webContents.executeJavaScript(
      `(document.querySelector('[data-sweep-definition="sweep-loss-polish-fixture"]')?.click(), true)`,
    );
    await sleep(SETTLE_MS + 300);
    await shoot('sweep-polish', 'polish');
    // The sweep the boundary stopped: one run of thirty paired episodes, 24 to 6, and the second
    // plan was never asked. This is the frame that proves the stop rule is part of the card.
    await webContents.executeJavaScript(
      `(document.querySelector('[data-sweep-definition="sweep-episodes-stopped-fixture"]')?.click(), true)`,
    );
    await sleep(SETTLE_MS + 300);
    await shoot('sweep-stopped', 'stopped');

    // The other saved definition, which has never been run: the row that says so instead of a table
    // of zeroes.
    await webContents.executeJavaScript(
      `(document.querySelector('[data-sweep-definition="sweep-loss-by-epochs-fixture"]')?.click(), true)`,
    );
    await sleep(SETTLE_MS + 300);
    await shoot('sweep-unrun', 'unrun');

    // Back to the run definition and empty one knob: the refusal is a sentence naming the knob,
    // drawn in place of a spend line, rather than a button that does nothing.
    await webContents.executeJavaScript(
      `(document.querySelector('[data-sweep-definition="sweep-coverage-by-episodes-fixture"]')?.click(), true)`,
    );
    await sleep(SETTLE_MS + 300);
    const emptied = await webContents.executeJavaScript(`(() => {
      const field = document.querySelector('[data-sweep-field="episode-knob"]');
      if (field === null) return null;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(field, '');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      return field.value;
    })()`);
    console.log(`KEPLER_SWEEP_EMPTIED_KNOB=${JSON.stringify(emptied)}`);
    await sleep(SETTLE_MS + 300);
    await shoot('sweep-refusal', 'refusal');

    console.log(`KEPLER_SWEEP=${JSON.stringify(written, null, 2)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-sweep: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
