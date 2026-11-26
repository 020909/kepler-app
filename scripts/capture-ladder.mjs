#!/usr/bin/env node
/**
 * Renders the release ladder: the versioned task suite with its reference set root, the claims
 * measured over those initial states with their intervals and machines, and the tag gate pressed
 * twice — once on a version it refuses and names the two policies it cannot count, once on a
 * version it lets out.
 *
 * The suites and the registry were written by the application's own writers into this profile
 * (`seed-ladder.mjs`), and every press here goes through the live channels: the key that opens the
 * drawer, `kepler:ladder:read` for the page and `kepler:ladder:gate` for the verdict. The probe
 * prints the DOM and the verdict file's own content beside it.
 *
 *   ~/.capy/work/kepler-mutex.sh ladder-render npx electron scripts/capture-ladder.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = import.meta.dirname;
const USER_DATA = path.join(os.tmpdir(), `kepler-ladder-render-${process.pid}`);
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

const seeded = JSON.parse(
  execFileSync(
    process.execPath,
    ['--experimental-strip-types', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', path.resolve(here, 'seed-ladder.mjs'), '--profile', USER_DATA],
    { encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } },
  )
    .split('\n')
    .find((line) => line.startsWith('KEPLER_LADDER_SEED='))
    .slice('KEPLER_LADDER_SEED='.length),
);
console.log(`KEPLER_LADDER_SEEDED=${JSON.stringify(seeded)}`);

/** The verdict file the gate writes, read from disk so the probe compares two independent records. */
function verdictOnDisk(id, suiteVersion) {
  const file = path.join(USER_DATA, 'releases', `${id}@${suiteVersion}.json`);
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const all = (selector) => [...document.querySelectorAll(selector)].map((row) => row.textContent);
    return {
      state: document.querySelector('[data-ladder]')?.getAttribute('data-ladder') ?? null,
      summary: text('[data-ladder-summary]'),
      suite: document.querySelector('[name="ladder-suite"]')?.value ?? null,
      root: text('[data-ladder-root]'),
      absence: text('[data-ladder-absence]'),
      tasks: [...document.querySelectorAll('[data-ladder-task]')].map((row) => ({
        episode: row.getAttribute('data-ladder-task'),
        text: row.textContent,
      })),
      policies: [...document.querySelectorAll('[data-ladder-policy]')].map((row) => row.getAttribute('data-ladder-policy')),
      rungs: [...document.querySelectorAll('[data-ladder-rung]')].map((row) => ({
        address: row.getAttribute('data-ladder-rung'),
        status: row.getAttribute('data-rung-status'),
        text: row.textContent,
      })),
      gate: document.querySelector('[data-ladder-gate]')?.getAttribute('data-ladder-gate') ?? null,
      gateOk: document.querySelector('[data-ladder-gate]')?.getAttribute('data-gate-ok') ?? null,
      gateLines: all('[data-ladder-gate-line]'),
      gateRefusals: [...document.querySelectorAll('[data-ladder-gate-refusal]')].map((row) => ({
        policy: row.getAttribute('data-ladder-gate-refusal'),
        text: row.textContent,
      })),
      gateAbsence: text('[data-ladder-gate-absence]'),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function selectSuite(webContents, id, suiteVersion) {
  await webContents.executeJavaScript(`(() => {
    const select = document.querySelector('[name="ladder-suite"]');
    if (select === null) return null;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
    setter?.call(select, ${JSON.stringify(`${id}@${suiteVersion}`)});
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return select.value;
  })()`);
  await sleep(SETTLE_MS + 300);
}

async function press(webContents, selector) {
  await webContents.executeJavaScript(`(document.querySelector('${selector}')?.click(), true)`);
  await sleep(SETTLE_MS + 600);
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
      if (name.startsWith('ladder-') && name.endsWith('.png')) rmSync(path.join(outputDir, name));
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

    // The key a person presses. From here every row is read from the suite file and the registry.
    await webContents.executeJavaScript(
      `(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', metaKey: true, shiftKey: true, bubbles: true, cancelable: true })), true)`,
    );
    await sleep(SETTLE_MS + 400);

    await selectSuite(webContents, seeded.refused.id, seeded.refused.suiteVersion);
    await shoot('ladder-suite', 'suite');

    // The gate, pressed on a version that names a policy the registry has no claim over.
    await press(webContents, '[data-ladder-press-gate]');
    console.log(`KEPLER_LADDER_REFUSED_FILE=${JSON.stringify(verdictOnDisk(seeded.refused.id, seeded.refused.suiteVersion))}`);
    await shoot('ladder-refused', 'refused');

    // And the version every claim in it covers, which the gate lets out.
    await selectSuite(webContents, seeded.passes.id, seeded.passes.suiteVersion);
    await press(webContents, '[data-ladder-press-gate]');
    console.log(`KEPLER_LADDER_PASSED_FILE=${JSON.stringify(verdictOnDisk(seeded.passes.id, seeded.passes.suiteVersion))}`);
    await shoot('ladder-passed', 'passed');

    console.log(`KEPLER_LADDER=${JSON.stringify(written, null, 2)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(here, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-ladder: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
