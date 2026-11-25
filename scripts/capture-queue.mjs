#!/usr/bin/env node
/**
 * Renders the fit and the queue: the form refusing an empty request, the form with its bill, the
 * confirm act, and the list with a service run, a submission nobody has heard from, and a local
 * one — which is the same shape a person meets after they press submit.
 *
 * Nothing here presses the confirming act: on a real build that would submit a job to a real
 * service, and a capture must never spend somebody's quota to make a picture.
 *
 *   ~/.capy/work/kepler-mutex.sh fit-queue-render npx electron scripts/capture-queue.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-queue-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;

const outputDir = path.resolve(process.argv[2] ?? 'renders/queue');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const panel = document.querySelector('.fit');
    const rows = [...document.querySelectorAll('.queue-row')];
    return {
      fit: panel?.getAttribute('data-fit') ?? null,
      phase: document.querySelector('[data-fit-phase]')?.getAttribute('data-fit-phase') ?? null,
      refusal: text('[data-fit-refusal]'),
      bill: text('[data-fit-bill]'),
      queue: document.querySelector('[data-queue]')?.getAttribute('data-queue') ?? null,
      count: text('[data-queue-count]'),
      rows: rows.map((row) => ({
        attempt: row.getAttribute('data-attempt'),
        service: row.getAttribute('data-service'),
        state: row.getAttribute('data-state'),
        seen: row.querySelector('.queue-seen')?.textContent ?? null,
        note: row.querySelector('[data-queue-note]')?.textContent ?? null,
      })),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

/** Types through the same path a person does, so React sees one value per edit. */
function type(webContents, name, value) {
  return webContents.executeJavaScript(`(() => {
    const field = document.querySelector('[name="${name}"]');
    if (field === null) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(field, ${JSON.stringify(value)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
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
    await window.loadFile(indexFile, { hash: 'launch=ready&adopt=none&queue=listed' });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await webContents.executeJavaScript(`document.querySelector('[data-station="train"]')?.click()`);
    await sleep(SETTLE_MS + 600);

    mkdirSync(outputDir, { recursive: true });
    for (const name of readdirSync(outputDir)) {
      if (name.startsWith('queue-') && name.endsWith('.png')) rmSync(path.join(outputDir, name));
    }

    const written = [];
    const shoot = async (state, size) => {
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `queue-${state}-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, state, probe: await probe(webContents) });
    };

    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);

      // The form as it opens, refusing in a sentence rather than disabling the button.
      await webContents.executeJavaScript(`document.querySelector('.fit')?.scrollIntoView({ block: 'center' })`);
      await sleep(SETTLE_MS);
      await shoot('required', size);

      await type(webContents, 'takes', '/Users/alymaknojiya/.capy/work/kepler-demo-workspace/takes');
      await type(webContents, 'episodes', '10');
      await type(webContents, 'epochs', '40');
      await type(webContents, 'slug', 'aly/pusht-fit');
      await click(webContents, '[name="gpu"]');
      await sleep(SETTLE_MS);
      await shoot('ready', size);

      await click(webContents, '[data-fit-phase="ready"] button');
      await sleep(SETTLE_MS);
      await shoot('confirm', size);

      // Back, so the next size starts from the same state rather than from the confirm act.
      await webContents.executeJavaScript(
        `([...document.querySelectorAll('.fit button')].find((one) => one.textContent === 'Back')?.click(), true)`,
      );
      await sleep(SETTLE_MS);
    }

    console.log(`KEPLER_QUEUE=${JSON.stringify(written, null, 2)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-queue: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
