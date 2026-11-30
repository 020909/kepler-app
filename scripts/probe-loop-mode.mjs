#!/usr/bin/env node
/**
 * The world control on the loop, read out of the live DOM at both sizes.
 *
 * A picture from a hidden window on this Mac is not evidence — the window does not repaint and
 * `capturePage` hands back whatever frame the compositor had — so every claim here is a value read
 * from the page: the control's own attributes, the cost strings, the note's text, the computed sizes,
 * and the mode the finished result says it was measured in. The PNGs are written beside the JSON and
 * hashed against each other, and identical bytes are called out rather than counted as two frames.
 *
 * What it proves, in order:
 *
 *   1. the control starts on `kinematic`, which is what the loop does by default, and both states are
 *      on screen with their measured cost beside them before anybody presses run;
 *   2. choosing `physics` really steps a simulator: the cost beside it is produced by
 *      `kepler:experiment:cost`, which runs one stepped episode through `sim/physics.py`, so the
 *      number appearing at all is the backend running in this window's main process;
 *   3. the one line under the control says what the difference is, and changes with the choice;
 *   4. with `--run`, the run itself is physics end to end and the result prints the mode it was
 *      measured in.
 *
 *   KEPLER_PYTHON=<interpreter> ~/.capy/work/kepler-mutex.sh kep120-probe \
 *     ./node_modules/.bin/electron scripts/probe-loop-mode.mjs [--run] [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

await import(path.join(import.meta.dirname, '../out/main/index.js'));

const USER_DATA = path.join(os.tmpdir(), `kepler-loop-mode-${process.pid}`);
app.setPath('userData', USER_DATA);
app.disableHardwareAcceleration();

const HOME = process.env.HOME ?? '';
const args = process.argv.slice(2);
const withRun = args.includes('--run');
const outputDir = path.resolve(args.find((argument) => !argument.startsWith('--')) ?? path.join(HOME, '.capy/work/kepler-loop-mode'));
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const READ = String.raw`(() => {
  const el = (selector) => document.querySelector(selector);
  const style = (selector, property) => {
    const node = el(selector);
    return node === null ? null : getComputedStyle(node).getPropertyValue(property);
  };
  const num = (value) => (value === null ? null : Number.parseFloat(value));
  const box = (selector) => {
    const node = el(selector);
    if (node === null) return null;
    const rect = node.getBoundingClientRect();
    return { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
  };
  const text = (selector) => el(selector)?.textContent ?? null;
  const options = [...document.querySelectorAll('[data-loop-mode-option]')];
  return {
    page: {
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    },
    mode: {
      selected: el('[data-loop-mode]')?.getAttribute('data-loop-mode') ?? null,
      group: box('.loop-mode'),
      pair: box('.loop-mode-pair'),
      note: { text: text('[data-loop-mode-note]'), size: num(style('[data-loop-mode-note]', 'font-size')), color: style('[data-loop-mode-note]', 'color'), height: box('[data-loop-mode-note]')?.height ?? null },
      options: options.map((option) => ({
        id: option.getAttribute('data-loop-mode-option'),
        state: option.getAttribute('data-loop-mode-state'),
        refused: option.getAttribute('data-loop-mode-refused'),
        costMs: option.getAttribute('data-loop-mode-ms'),
        name: option.querySelector('.loop-mode-name')?.textContent ?? null,
        cost: option.querySelector('.loop-mode-cost')?.textContent ?? null,
        checked: option.getAttribute('aria-checked'),
        disabled: option.disabled,
        size: num(getComputedStyle(option).fontSize),
        height: Math.round(option.getBoundingClientRect().height),
        colour: getComputedStyle(option).color,
        background: getComputedStyle(option).backgroundColor,
      })),
      runButton: { text: text('[data-loop-run]'), disabled: el('[data-loop-run]')?.disabled ?? null },
    },
    result: {
      present: el('[data-loop-result="present"]') !== null,
      mode: el('[data-loop-result-mode]')?.getAttribute('data-loop-result-mode') ?? null,
      sentence: text('[data-loop-result-mode]'),
      rate: text('.loop-rate'),
      interval: text('[data-loop-interval]'),
      what: text('[data-loop-what]'),
      phase: el('[data-station-body="loop"]')?.getAttribute('data-loop-phase') ?? null,
      answer: text('[data-loop-answer]'),
      detail: text('[data-loop-detail]'),
      foot: text('[data-loop-asked]'),
    },
  };
})()`;

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex').slice(0, 16);
}

async function waitFor(webContents, expression, what, attempts = 240) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const ready = await webContents.executeJavaScript(expression).catch(() => false);
    if (ready) return;
    await sleep(250);
  }
  throw new Error(`the window never reached ${what}`);
}

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    mkdirSync(outputDir, { recursive: true });

    process.env['KEPLER_HIDDEN'] = '1';
    process.env['KEPLER_PRESENCE'] ??= 'absent';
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
    await window.loadFile(indexFile, { hash: 'adopt=none' });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await waitFor(webContents, `document.querySelector('[data-loop-mode-option="physics"]') !== null`, 'the world control');
    // The physics cost is a real stepped episode; give it the time a probe owes a simulator.
    await waitFor(webContents, `document.querySelector('[data-loop-cost="physics"]')?.textContent !== 'measuring'`, 'the physics cost', 160);

    const shots = [];
    const readings = [];
    const frame = async (size, label) => {
      window.setContentSize(size.width, size.height);
      await sleep(400);
      const probe = await webContents.executeJavaScript(READ);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `${label}-${size.name}.png`);
      writeFileSync(file, png);
      shots.push({ label, size: size.name, file: path.relative(outputDir, file), bytes: png.length, sha: sha256(png) });
      readings.push({ label, size: size.name, probe });
      return probe;
    };

    // 1. The state the loop starts in.
    for (const size of SIZES) await frame(size, 'kinematic');

    // 2. Choosing physics: the cost beside it came from a stepped episode in this process.
    const switched = await webContents.executeJavaScript(`(async () => {
      const button = document.querySelector('[data-loop-mode-option="physics"]');
      if (button === null) return null;
      button.click();
      await new Promise((resolve) => setTimeout(resolve, 120));
      return {
        selected: document.querySelector('[data-loop-mode]')?.getAttribute('data-loop-mode') ?? null,
        note: document.querySelector('[data-loop-mode-note]')?.textContent ?? null,
      };
    })()`);
    for (const size of SIZES) await frame(size, 'physics');

    // 3. Back to the default, so the control is not left on the slower world.
    await webContents.executeJavaScript(`(() => {
      document.querySelector('[data-loop-mode-option="kinematic"]')?.click();
      return true;
    })()`);
    for (const size of SIZES) await frame(size, 'kinematic-again');

    // 4. Optional: a physics run, end to end, through the surface's own channel.
    let ran = null;
    if (withRun) {
      await webContents.executeJavaScript(`(() => {
        document.querySelector('[data-loop-mode-option="physics"]')?.click();
        const input = document.querySelector('[data-loop-sentence]');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, 'pick up the red cup and put it in the drawer');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('[data-loop-form]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        return true;
      })()`);
      const began = Date.now();
      /**
       * Wait for a rate or a refusal, and say what the surface is doing while it waits.
       *
       * A run that stalls is a fact the probe should print rather than a timeout with no evidence:
       * the phase, the rows that have landed and the newest row's own sentence are read every five
       * seconds, so a stall is named by the step it stopped in.
       */
      const trail = [];
      let done = false;
      for (let attempt = 0; attempt < 60 && !done; attempt += 1) {
        const snapshot = await webContents
          .executeJavaScript(`(() => ({
            phase: document.querySelector('[data-station-body="loop"]')?.getAttribute('data-loop-phase') ?? null,
            done: document.querySelector('[data-loop-result="present"]') !== null || document.querySelector('[data-loop-detail]') !== null,
            rows: [...document.querySelectorAll('[data-loop-step]')].map((row) => row.getAttribute('data-step-state') ?? row.getAttribute('data-state')).join(','),
            newest: document.querySelector('[data-loop-step] p[data-loop-row-sentence]')?.textContent ?? null,
          }))()`)
          .catch(() => ({ phase: null, done: false, rows: '', newest: null }));
        trail.push({ atMs: Date.now() - began, ...snapshot });
        if (snapshot.done === true) done = true;
        else await sleep(5000);
      }
      ran = { wallClockMs: Date.now() - began, reached: done, trail };
      for (const size of SIZES) await frame(size, 'physics-run');
    }

    const repeated = shots.filter((shot, index) => index > 0 && shots.some((other, at) => at < index && other.sha === shot.sha));

    const record = {
      at: new Date().toISOString(),
      interpreter: process.env['KEPLER_PYTHON'] ?? null,
      withRun,
      switched,
      ran,
      readings,
      shots,
      repeatedShots: repeated.map((shot) => `${shot.label}-${shot.size}`),
      note:
        repeated.length === 0
          ? 'no two frames were byte-identical here, but on this Mac a hidden window does not repaint, so the probe values are the evidence and the PNGs are decoration'
          : `these frames are byte-identical to an earlier one and are NOT evidence: ${repeated.map((shot) => shot.label).join(', ')}`,
    };
    writeFileSync(path.join(outputDir, 'loop-mode-probe.json'), `${JSON.stringify(record, null, 2)}\n`);
    console.log(JSON.stringify({ outputDir, selected: readings.map((reading) => `${reading.label}-${reading.size}:${reading.probe.mode.selected}`), costs: readings[0]?.probe.mode.options.map((option) => `${option.id}=${option.cost}`), note: readings.map((reading) => reading.probe.mode.note.text), ran, repeated: record.repeatedShots }, null, 2));
    app.exit(0);
  } catch (error) {
    console.error(`probe failed: ${error instanceof Error ? error.message : String(error)}`);
    app.exit(1);
  }
});
