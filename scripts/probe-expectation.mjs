#!/usr/bin/env node
/**
 * The expectation row's readings, reached through the real channel and read from the live DOM.
 *
 * A picture of this row is not evidence on this machine — a hidden window does not repaint — so the
 * probe is the proof. It opens the demo's own folder, writes expectations through
 * `kepler:expectation:write` for the attempt each selected iteration names, and reads back what the
 * row says: no expectation at all, a band the result lands inside, a confident miss whose accept has
 * to wait for the prose, and the confirmation after the accept is pressed.
 *
 * The fourth reading — a run with no result yet — is not reachable from this folder through the live
 * DOM, because every iteration the brief can select is built from an evaluation that has an interval.
 * It is covered by `tests/expectation-gate.test.tsx` and `tests/expectation-record.test.ts` instead of
 * being faked here.
 *
 *   ~/.capy/work/kepler-mutex.sh e1-expectation-probe ./node_modules/.bin/electron scripts/probe-expectation.mjs
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

await import(path.join(import.meta.dirname, '../out/main/index.js'));

const USER_DATA = path.join(os.tmpdir(), `kepler-expectation-probe-${process.pid}`);
app.setPath('userData', USER_DATA);
app.disableHardwareAcceleration();

const HOME = process.env.HOME ?? '';
const lab = process.env.KEPLER_LAB ?? path.join(HOME, '.capy/work/kepler-demo-workspace');
const dataset = process.env.KEPLER_DATASET ?? path.join(HOME, '.capy/work/kepler-demo-workspace');
const outputDir = path.resolve(process.argv[2] ?? '/tmp/expectation-probe');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const row = document.querySelector('.expectation-row');
    const button = document.querySelector('[data-expectation-accept]');
    return {
      attempt: document.querySelector('[data-brief-iteration]')?.getAttribute('data-brief-iteration') ?? null,
      verdict: row?.getAttribute('data-expectation-verdict') ?? null,
      amber: row?.getAttribute('data-amber') ?? null,
      confirmed: row?.getAttribute('data-confirmed') ?? null,
      sentence: text('.expectation-row-sentence'),
      recordLine: text('[data-expectation-record-line]'),
      gate: text('[data-expectation-gate]'),
      gateState: document.querySelector('[data-expectation-gate]')?.getAttribute('data-expectation-gate') ?? null,
      acceptDisabled: button === null ? null : button.disabled,
      acceptLabel: button?.textContent ?? null,
      surpriseBox: document.querySelector('[data-expectation-surprise]') !== null,
      absent: text('[data-expectation-absent]'),
    };
  })()`);
}

async function write(webContents, request) {
  return webContents.executeJavaScript(
    `window.kepler.expectationWrite(${JSON.stringify(request)}).then((read) => read.record, (error) => String(error && error.message ? error.message : error))`,
  );
}

/**
 * Reload the window, so the row is read back from the record rather than from the render that was
 * already on screen when the write happened.
 *
 * A station that stays mounted does not re-read on a record it did not see written, so the honest
 * way to test "the brief reads the attempt's expectation" is to come back to the brief as a stranger:
 * a fresh window, the same profile, the same record.
 */
async function reloadToBrief(webContents) {
  webContents.reload();
  await sleep(800);
  await webContents.executeJavaScript('document.fonts.ready.then(() => true)').catch(() => false);
  // The station is persisted, and after a reload it is whatever was last written: ask for the brief.
  await webContents.executeJavaScript(`document.querySelector('[data-station="evaluate"]')?.click()`).catch(() => false);
  for (let attempt = 0; attempt < 200; attempt += 1) {
    await sleep(150);
    const ready = await webContents
      .executeJavaScript(`document.querySelector('[data-brief]')?.getAttribute('data-brief') === 'ready'`)
      .catch(() => false);
    if (ready) return;
  }
  throw new Error('the brief did not come back after a reload');
}

/** Click the iteration strip's second row, so the brief is a view of a different attempt. */
async function selectSecondIteration(webContents) {
  return webContents.executeJavaScript(`(() => {
    const rows = [...document.querySelectorAll('[data-iteration]')];
    if (rows.length < 2) return rows.length;
    rows[1].click();
    return rows.length;
  })()`);
}

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    if (!existsSync(lab)) throw new Error(`no lab folder at ${lab}`);

    process.env['KEPLER_HIDDEN'] = '1';
    await sleep(200);
    for (const created of BrowserWindow.getAllWindows()) created.destroy();

    const window = new BrowserWindow({
      width: 1280,
      height: 800,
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
    await window.loadFile(indexFile, { hash: `fossils=${lab}&dataset=${dataset}&adopt=none` });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');

    let briefReady = false;
    for (let attempt = 0; attempt < 400; attempt += 1) {
      briefReady = await webContents.executeJavaScript(
        `document.querySelector('[data-brief]')?.getAttribute('data-brief') === 'ready'`,
      );
      if (briefReady) break;
      await sleep(250);
    }
    if (!briefReady) {
      // The station may still be on whatever was persisted: ask for the brief by name and wait again.
      await webContents.executeJavaScript(`document.querySelector('[data-station="evaluate"]')?.click()`);
      for (let attempt = 0; attempt < 400; attempt += 1) {
        briefReady = await webContents.executeJavaScript(
          `document.querySelector('[data-brief]')?.getAttribute('data-brief') === 'ready'`,
        );
        if (briefReady) break;
        await sleep(250);
      }
    }
    if (!briefReady) throw new Error('the brief never reached ready over the demo folder');

    const readings = {};
    mkdirSync(outputDir, { recursive: true });

    // The attempt the brief is showing, and the interval it is showing beside it.
    // Wait for the brief to name an iteration: the attribute is absent until the record is read.
    let first = { scope: null, attempt: null };
    for (let attempt = 0; attempt < 100; attempt += 1) {
      first = await webContents.executeJavaScript(`(() => {
        const scope = document.querySelector('[data-brief-iteration]')?.getAttribute('data-brief-iteration') ?? null;
        const id = scope === null || scope === 'none' ? null : String(scope).split('/')[0].replace(/^#/, '');
        return { scope, attempt: id };
      })()`);
      if (first.attempt !== null && first.attempt !== 'undefined') break;
      await sleep(150);
    }
    if (first.attempt === null || first.attempt === 'undefined') {
      throw new Error('the brief is showing no iteration, so there is no attempt to predict about');
    }

    // 1. no expectation on the record at all.
    readings.absent = await probe(webContents);

    // 2. a band the result lands inside: the widest band there is.
    readings.consistentWrite = await write(webContents, {
      attemptId: first.attempt,
      change: 'probe: a band the result should land inside',
      expectedRate: 50,
      tolerancePoints: 50,
      episodes: [],
    });
    await reloadToBrief(webContents);
    readings.consistent = await probe(webContents);
    readings.consistentReadBack = await webContents.executeJavaScript(
      `window.kepler.expectationRead({ attemptIds: [${JSON.stringify(first.attempt)}] }).then((read) => read.record, (error) => String(error))`,
    );

    // 3. the accept, pressed on the consistent row: the record then carries the confirmation.
    await webContents.executeJavaScript(`document.querySelector('[data-expectation-accept]')?.click()`);
    await sleep(500);
    readings.confirmed = await probe(webContents);

    // 4. a second, different attempt, whose band the result is nowhere near.
    const strip = await selectSecondIteration(webContents);
    await sleep(600);
    const second = await webContents.executeJavaScript(`(() => {
      const scope = document.querySelector('[data-brief-iteration]')?.getAttribute('data-brief-iteration');
      return scope === null || scope === 'none' || scope === undefined ? null : String(scope).split('/')[0].replace(/^#/, '');
    })()`);
    if (second === null || second === 'undefined') throw new Error(`the strip offered ${strip} iterations and none of them resolved to an attempt`);
    await write(webContents, {
      attemptId: second,
      change: 'probe: a band the result is nowhere near',
      expectedRate: 99,
      tolerancePoints: 1,
      episodes: [],
    });
    const refusal = await write(webContents, {
      attemptId: second,
      change: 'probe: a changed mind',
      expectedRate: 40,
      tolerancePoints: 1,
      episodes: [],
    });
    readings.changedWrite = typeof refusal === 'string' ? refusal : 'accepted, which is the defect';
    await reloadToBrief(webContents);
    await selectSecondIteration(webContents);
    await sleep(600);
    readings.miss = await probe(webContents);

    writeFileSync(path.join(outputDir, 'expectation-probe.json'), JSON.stringify(readings, null, 2));
    console.log(`KEPLER_EXPECTATION_PROBE=${JSON.stringify(readings)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(0);
  } catch (error) {
    console.error('probe-expectation: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
