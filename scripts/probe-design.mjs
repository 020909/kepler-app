#!/usr/bin/env node
/**
 * The design card's readings, reached by writing through the live form and read from the live DOM.
 *
 * A picture of this card is not evidence on this machine — a hidden window does not repaint — so the
 * probe is the proof. It opens the demo's own folder on the Replay station and reads three things:
 *
 *   1. a number with no design of ours: `design unknown`, ruled over a number nothing here designed;
 *   2. a design written from the form: the six-field line, and the membership sentence joined from
 *      the sample's own states against the evaluation's own per-episode list;
 *   3. a post-start write that changes the number per arm: refused, with the sentence naming the
 *      field that moved and the time the design in force was written.
 *
 *   ~/.capy/work/kepler-mutex.sh e1-design-probe ./node_modules/.bin/electron scripts/probe-design.mjs
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

await import(path.join(import.meta.dirname, '../out/main/index.js'));

const USER_DATA = path.join(os.tmpdir(), `kepler-design-probe-${process.pid}`);
app.setPath('userData', USER_DATA);
app.disableHardwareAcceleration();

const HOME = process.env.HOME ?? '';
const lab = process.env.KEPLER_LAB ?? path.join(HOME, '.capy/work/kepler-demo-workspace');
const dataset = process.env.KEPLER_DATASET ?? path.join(HOME, '.capy/work/kepler-demo-workspace');
const outputDir = path.resolve(process.argv[2] ?? path.join(HOME, '.capy/work/kepler-design-probe'));
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const card = document.querySelector('[data-design]');
    return {
      card: card?.getAttribute('data-design') ?? null,
      line: text('.design-line'),
      note: text('.design-note'),
      membership: document.querySelector('[data-membership]')?.getAttribute('data-membership') ?? null,
      membershipLine: text('.design-membership'),
      sampleSource: document.querySelector('[data-sample-source]')?.getAttribute('data-sample-source') ?? null,
      sampleNote: text('.sample-source') ?? text('[data-sample-refusal]'),
      formState: document.querySelector('[data-design-form]')?.getAttribute('data-design-form') ?? null,
      draftLine: text('[data-design-line]'),
      refusal: text('[data-design-refusal]'),
    };
  })()`);
}

async function waitFor(webContents, expression, what) {
  for (let attempt = 0; attempt < 240; attempt += 1) {
    const ready = await webContents.executeJavaScript(expression).catch(() => false);
    if (ready) return;
    await sleep(250);
  }
  throw new Error(`the window never reached ${what}`);
}

async function setField(webContents, field, value) {
  return webContents.executeJavaScript(`(() => {
    const element = document.querySelector('[data-design-field="${field}"]');
    if (element === null) return false;
    const prototype = element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, ${JSON.stringify(value)});
    element.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
}

async function clickWrite(webContents) {
  return webContents.executeJavaScript(
    `(() => { const button = document.querySelector('[data-design-write]'); if (button === null) return false; button.click(); return true; })()`,
  );
}

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    if (!existsSync(lab)) throw new Error(`no lab folder at ${lab}`);
    mkdirSync(outputDir, { recursive: true });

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

    // The station is persisted between runs; ask for Replay by name so the probe reads the card.
    await waitFor(webContents, `document.querySelector('[data-station="replay"]') !== null`, 'a rail');
    await webContents.executeJavaScript(`document.querySelector('[data-station="replay"]').click()`);
    await waitFor(webContents, `document.querySelector('[data-design]') !== null`, 'the design card');
    await waitFor(
      webContents,
      `document.querySelector('[data-sample-source]') !== null || document.querySelector('[data-sample-refusal]') !== null`,
      'a sample read',
    );

    const readings = {};

    // 1. Nothing has written a design for this sample on a fresh profile.
    readings.unknown = await probe(webContents);

    // 2. A design written from the form, over the sample the station read.
    const filled = {
      perArm: await setField(webContents, 'perArm', '50'),
      statistic: await setField(webContents, 'statistic', 'Wilson 95'),
      resolves: await setField(webContents, 'resolves', '11'),
      strata: await setField(webContents, 'strata', 'task 4\nrig 2'),
    };
    await sleep(200);
    readings.filled = { ...filled, draft: await probe(webContents) };
    await clickWrite(webContents);
    await waitFor(
      webContents,
      `document.querySelector('[data-design]')?.getAttribute('data-design') === 'known'`,
      'a design written from the form',
    );
    await waitFor(
      webContents,
      `document.querySelector('[data-membership]') !== null`,
      'a membership reading',
    );
    readings.designed = await probe(webContents);

    // 3. A second write that moves the number per arm: refused, naming the field.
    await setField(webContents, 'perArm', '60');
    await sleep(200);
    await clickWrite(webContents);
    await waitFor(webContents, `document.querySelector('[data-design-refusal]') !== null`, 'a refusal');
    readings.refused = await probe(webContents);

    const file = path.join(outputDir, 'design-probe.json');
    writeFileSync(file, `${JSON.stringify({ lab, dataset, readings }, null, 2)}\n`);
    console.log(JSON.stringify(readings, null, 2));
    console.log(`probe written to ${file}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  } finally {
    for (const created of BrowserWindow.getAllWindows()) created.destroy();
    app.quit();
  }
});
