#!/usr/bin/env node
/**
 * Renders the registry: the policies this profile admitted, one opened to its bundle, its claim's
 * pins and the five-line conformance report — plus the admit press that runs the suite here, once
 * on a bundle that is admitted and once on one that is refused for a named reason.
 *
 * The two rows the panel opens on were admitted in this profile by the real admission function,
 * and everything the capture presses goes through the live channels: the key that opens the drawer,
 * `dialog:open-folder` for the choice (its answer supplied by KEPLER_PICK_FOLDER, because a machine
 * cannot answer a dialog), and `kepler:registry:admit` for the check. The probe prints the DOM and
 * the store's own listing side by side, so a reader can see they agree rather than be told they do.
 *
 *   ~/.capy/work/kepler-mutex.sh registry-render npx electron scripts/capture-registry.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = import.meta.dirname;
const USER_DATA = path.join(os.tmpdir(), `kepler-registry-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;
const HASH = 'launch=ready&adopt=none';

const outputDir = path.resolve(process.argv[2] ?? 'renders/KEPL-82');
const indexFile = path.resolve(here, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The bundles, written and partly admitted by the application's own writers, in this profile. */
const seeded = JSON.parse(
  execFileSync(
    process.execPath,
    ['--experimental-strip-types', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', path.resolve(here, 'seed-registry.mjs'), '--profile', USER_DATA],
    { encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } },
  )
    .split('\n')
    .find((line) => line.startsWith('KEPLER_REGISTRY_SEED='))
    .slice('KEPLER_REGISTRY_SEED='.length),
);
console.log(`KEPLER_REGISTRY_SEEDED=${JSON.stringify(seeded)}`);

function probe(webContents) {
  return webContents.executeJavaScript(`(async () => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const lines = (scope) => [...document.querySelectorAll(scope + ' [data-registry-line]')].map((row) => row.textContent);
    const channel = await window.kepler.registry().catch((error) => ({ failed: String(error) }));
    return {
      state: document.querySelector('[data-registry]')?.getAttribute('data-registry') ?? null,
      summary: text('[data-registry-summary]'),
      chosen: text('[data-registry-chosen]'),
      admitted: document.querySelector('[data-registry-admitted]')?.getAttribute('data-registry-admitted') ?? null,
      answer: text('[data-registry-admitted] .reg-answer-line'),
      admissionReport: lines('[data-registry-report="admission"]'),
      entries: [...document.querySelectorAll('[data-registry-entry]')].map((row) => ({
        address: row.getAttribute('data-registry-entry'),
        status: row.getAttribute('data-entry-status'),
        machine: row.querySelector('.reg-machine')?.textContent ?? null,
        checked: row.querySelector('.reg-checked')?.textContent ?? null,
      })),
      opened: document.querySelector('[data-registry-opened]')?.getAttribute('data-registry-opened') ?? null,
      files: [...document.querySelectorAll('[data-registry-file]')].map((row) => row.textContent),
      pins: [...document.querySelectorAll('[data-registry-pin]')].map((row) => row.getAttribute('data-registry-pin')),
      report: lines('[data-registry-report="entry"]'),
      channel: channel.failed === undefined
        ? { entries: channel.entries.length, unreadable: channel.unreadable.length }
        : channel,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function press(webContents, selector) {
  await webContents.executeJavaScript(`(document.querySelector('${selector}')?.click(), true)`);
  await sleep(SETTLE_MS);
}

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(here, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    for (const created of BrowserWindow.getAllWindows()) created.destroy();

    const window = new BrowserWindow({
      width: SIZES[0].width,
      height: SIZES[0].height,
      show: false,
      webPreferences: {
        preload: path.resolve(here, '../out/preload/index.js'),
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
    for (const name of readdirSync(outputDir)) {
      if (name.startsWith('registry-') && name.endsWith('.png')) rmSync(path.join(outputDir, name));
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

    // The key a person presses. Everything after this is read from the store over the channel.
    await webContents.executeJavaScript(
      `(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', metaKey: true, shiftKey: true, bubbles: true, cancelable: true })), true)`,
    );
    await sleep(SETTLE_MS + 400);

    // One admitted policy opened: its bundle, its claim's pins, and the report that admitted it.
    await webContents.executeJavaScript(
      `(document.querySelector('[data-registry-entry] button')?.click(), true)`,
    );
    await sleep(SETTLE_MS);
    await shoot('registry-admitted', 'admitted');

    // The way in, pressed: a bundle chosen through the picker, then the admit button.
    process.env['KEPLER_PICK_FOLDER'] = seeded.ready;
    await press(webContents, '[data-registry-choose]');
    await press(webContents, '[data-registry-admit]');
    await sleep(SETTLE_MS + 600);
    await shoot('registry-admit', 'admit');

    // And a bundle the suite refuses, with the report it refused on.
    process.env['KEPLER_PICK_FOLDER'] = seeded.noSet;
    await press(webContents, '[data-registry-choose]');
    await press(webContents, '[data-registry-admit]');
    await sleep(SETTLE_MS + 600);
    await shoot('registry-refused', 'refused');

    console.log(`KEPLER_REGISTRY=${JSON.stringify(written, null, 2)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(here, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-registry: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
