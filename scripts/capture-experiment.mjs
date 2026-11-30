#!/usr/bin/env node
/**
 * The loop's surface, driven through the real window and read from the DOM.
 *
 * One sentence the arm cannot do, then one it can, typed into the station's own field and submitted
 * with its own form. What is written here is the probe, not the picture: this machine's hidden
 * window does not repaint, so a PNG from it is decoration and every claim in the report is a value
 * read out of the page beside the frame it was read at.
 *
 * The run is sampled while it is going, so the report carries the nine rows as they advanced rather
 * than as they looked at the end. Two sizes are probed, because a surface that fits at 1440 and
 * loses its rows at the minimum window is a surface nobody can use on the laptop it ships on.
 *
 * Nothing is spent on the refusal: the harness checks that the profile's experiment folder is still
 * empty and that no scene, dataset or claim was written, because "the refusal comes first" is a claim
 * about spend and not about layout.
 *
 *   KEPLER_PRESENCE=absent ~/.capy/work/kepler-mutex.sh loop-probe npx electron scripts/capture-experiment.mjs renders/KEPL-117
 */
import { app, BrowserWindow } from 'electron';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-loop-probe-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
/** A render asks nobody: a dialog here would be a window on the person's own screen. */
process.env['KEPLER_PRESENCE'] = 'absent';
process.env['KEPLER_HIDDEN'] = '1';
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];

const IMPOSSIBLE = 'pick up the wide cup';
const POSSIBLE = 'make the SO-101 pick up the red cup and put it in the drawer';

const outputDir = path.resolve(process.argv[2] ?? 'renders/KEPL-117');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const EXPERIMENTS = path.join(USER_DATA, 'experiments');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** What the surface says about itself right now, read from the page rather than from a picture. */
const PROBE = `(() => {
  const text = (selector) => document.querySelector(selector)?.textContent ?? null;
  const rows = [...document.querySelectorAll('[data-loop-step]')];
  return {
    station: text('#loop-title'),
    phase: document.querySelector('[data-loop-phase]')?.getAttribute('data-loop-phase') ?? null,
    answer: text('[data-loop-answer]'),
    refused: document.querySelector('[data-loop-refusal]')?.getAttribute('data-loop-refusal') ?? null,
    progress: text('[data-loop-progress]'),
    states: rows.map((row) => ({
      step: row.getAttribute('data-loop-step'),
      state: row.getAttribute('data-state'),
      ms: row.querySelector('[data-loop-ms]')?.getAttribute('data-loop-ms') ?? null,
      clock: row.querySelector('[data-loop-ms]')?.textContent ?? '',
      sentence: row.querySelector('[data-loop-sentence]')?.textContent ?? null,
      note: row.querySelector('[data-loop-note]')?.getAttribute('data-loop-note') ?? null,
      height: Math.round(row.getBoundingClientRect().height),
    })),
    rate: document.querySelector('[data-loop-rate]')?.getAttribute('data-loop-rate') ?? null,
    what: text('[data-loop-what]'),
    floor: document.querySelector('[data-loop-what]')?.getAttribute('data-loop-floor') ?? null,
    interval: text('[data-loop-interval]'),
    method: text('[data-loop-method]'),
    policy: document.querySelector('[data-loop-policy]')?.getAttribute('data-loop-policy') ?? null,
    labels: [...document.querySelectorAll('[data-loop-label]')].map((label) => ({
      id: label.getAttribute('data-loop-label'),
      text: label.textContent,
    })),
    failures: [...document.querySelectorAll('[data-loop-failure]')].map((row) => row.textContent),
    claim: document.querySelector('[data-loop-claim]')?.getAttribute('data-loop-claim') ?? null,
    claimPath: text('[data-loop-claim-path]'),
    verify: text('[data-loop-verify]'),
    unsigned: text('[data-loop-unsigned]'),
    foot: text('[data-loop-asked]'),
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    overflowY: document.documentElement.scrollHeight - document.documentElement.clientHeight,
  };
})()`;

/** Everything the profile holds under the experiment folder, so "nothing was spent" is checked. */
function experimentsOnDisk() {
  const walk = (folder) => {
    if (!existsSync(folder)) return [];
    return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(folder, entry.name);
      return entry.isDirectory() ? walk(full) : [path.relative(EXPERIMENTS, full)];
    });
  };
  return walk(EXPERIMENTS);
}

async function type(webContents, sentence) {
  return webContents.executeJavaScript(`(() => {
    const input = document.querySelector('[data-loop-sentence]');
    if (!input) return 'no field';
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(sentence)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return input.value;
  })()`);
}

async function submit(webContents) {
  return webContents.executeJavaScript(`(() => {
    const form = document.querySelector('[data-loop-form]');
    if (!form) return 'no form';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    return 'submitted';
  })()`);
}

await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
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

    await window.loadFile(indexFile, { hash: 'launch=ready&adopt=none' });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await sleep(2200);

    /**
     * The first screen, before any key is pressed: the station the application opens on and whether
     * its only field already holds the cursor. This is what "a person's first screen is the product"
     * has to mean, and it is read rather than assumed.
     */
    const boot = await webContents.executeJavaScript(`(() => ({
      station: document.querySelector('#loop-title')?.textContent ?? null,
      focused: document.activeElement?.getAttribute('data-loop-sentence') !== null,
      focusedTag: document.activeElement?.tagName ?? null,
      rows: document.querySelectorAll('[data-loop-step]').length,
    }))()`);

    /** The loop is the seventh station: the rail's own digit, and it is already the open one. */
    await webContents.executeJavaScript(
      `(window.dispatchEvent(new KeyboardEvent('keydown', { key: '7', metaKey: true, bubbles: true, cancelable: true })), true)`,
    );
    await sleep(700);

    const report = { boot, sentence: {}, sizes: {}, samples: [], evidence: {} };

    // --- the refusal, before anything is spent ------------------------------------------------
    const typed = await type(webContents, IMPOSSIBLE);
    const at = performance.now();
    await submit(webContents);
    let refused = null;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await sleep(50);
      refused = await webContents.executeJavaScript(PROBE);
      if (refused.refused === 'yes' || refused.phase === 'refused') break;
    }
    const refusalMs = Math.round(performance.now() - at);
    report.sentence = { typed, refused };
    report.evidence['refusalMs'] = refusalMs;
    report.evidence['wroteAfterRefusal'] = experimentsOnDisk();
    await sleep(400);

    // --- the run a person watches -------------------------------------------------------------
    await type(webContents, POSSIBLE);
    await submit(webContents);
    const started = performance.now();
    let last = null;
    for (let attempt = 0; attempt < 600; attempt += 1) {
      await sleep(250);
      const sample = await webContents.executeJavaScript(PROBE);
      const shape = sample.states.map((row) => row.state).join(',');
      if (last === null || shape !== last) {
        report.samples.push({
          atMs: Math.round(performance.now() - started),
          phase: sample.phase,
          progress: sample.progress,
          states: sample.states.map((row) => ({ step: row.step, state: row.state, clock: row.clock })),
        });
        last = shape;
      }
      if (sample.phase === 'done' || sample.phase === 'failed') break;
    }
    report.evidence['runMs'] = Math.round(performance.now() - started);

    const frames = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(500);
      const state = await webContents.executeJavaScript(PROBE);
      const png = (await webContents.capturePage()).toPNG();
      const file = path.join(outputDir, `loop-${size.name}.png`);
      writeFileSync(file, png);
      frames.push({
        size: size.name,
        file: path.basename(file),
        /** Not evidence on this machine: recorded so a repeated frame is visible as one. */
        sha256: createHash('sha256').update(png).digest('hex').slice(0, 16),
        probe: state,
      });
    }
    report.sizes = frames;
    report.evidence['wroteAfterRun'] = experimentsOnDisk().length;
    report.evidence['runFolder'] = EXPERIMENTS;

    writeFileSync(path.join(outputDir, 'loop-probe.json'), `${JSON.stringify(report, null, 2)}\n`);
    console.log(
      JSON.stringify(
        {
          boot,
          refusalMs: report.evidence['refusalMs'],
          refusal: report.evidence['refusalMs'] === undefined ? null : report.sentence.refused?.answer,
          wroteAfterRefusal: report.evidence['wroteAfterRefusal'],
          runMs: report.evidence['runMs'],
          transitions: report.samples.length,
          rate: frames[0]?.probe.rate,
          interval: frames[0]?.probe.interval,
          claim: frames[0]?.probe.claim,
          verify: frames[0]?.probe.verify,
          unsigned: frames[0]?.probe.unsigned,
          overflowX: frames.map((frame) => ({ size: frame.size, x: frame.probe.overflowX, y: frame.probe.overflowY })),
          rowHeights: frames.map((frame) => ({ size: frame.size, heights: frame.probe.states.map((row) => row.height) })),
        },
        null,
        2,
      ),
    );
  } catch (error) {
    console.error(`kepler-loop: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    process.exitCode = 1;
  } finally {
    rmSync(USER_DATA, { recursive: true, force: true });
    app.quit();
  }
});
