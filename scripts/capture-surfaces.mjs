#!/usr/bin/env node
/**
 * Renders the three surfaces that used to be reachable only from a hash: the Code station's
 * composer and its bill, the Train station's expectation, and the Compare station's design form.
 *
 * These frames are the **default state with no folder open**, which is what a person sees when they
 * open the build: every field is there, every button is live, and the sentences say what each
 * surface needs (a folder to load a config from, a dataset to check an expectation against, a
 * dataset whose initial states a design is about). Nothing is typed into them for the picture —
 * a filled frame would need a folder this capture does not have, and a frame that lies about being
 * connected is worse than one that shows the door.
 *
 *   ~/.capy/work/kepler-mutex.sh surfaces-render npx electron scripts/capture-surfaces.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-surfaces-render-${process.pid}`);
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

const outputDir = path.resolve(process.argv[2] ?? 'renders/surfaces');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents, selectors) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const present = (selector) => document.querySelector(selector) !== null;
    return {
      station: document.querySelector('.station-title')?.textContent ?? null,
      body: document.querySelector('[data-station-body]')?.getAttribute('data-station-body') ?? null,
      ${selectors}
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function go(webContents, station) {
  await webContents.executeJavaScript(
    `(document.querySelector('[data-station="${station}"]')?.click(), true)`,
  );
  await sleep(SETTLE_MS + 300);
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
    await sleep(2500);

    mkdirSync(outputDir, { recursive: true });
    for (const name of readdirSync(outputDir)) {
      if (name.startsWith('surfaces-') && name.endsWith('.png')) rmSync(path.join(outputDir, name));
    }

    const written = [];
    const shoot = async (prefix, state, selectors) => {
      for (const size of SIZES) {
        window.setContentSize(size.width, size.height);
        await sleep(SETTLE_MS);
        const image = await webContents.capturePage();
        const png = image.toPNG();
        const file = path.join(outputDir, `${prefix}-${size.name}.png`);
        writeFileSync(file, png);
        const { width, height } = image.getSize();
        written.push({ file, width, height, bytes: png.length, state, probe: await probe(webContents, selectors) });
      }
    };

    await go(webContents, 'code');
    await shoot(
      'surfaces-compose',
      'compose',
      `composer: present('[data-compose]'),
       composeGo: present('[data-compose-go]'),
       composeLine: text('[data-compose-line]'),
       bill: text('.bill-strip, [data-bill]'),`,
    );

    await go(webContents, 'train');
    await shoot(
      'surfaces-expectation',
      'expectation',
      `box: present('[data-expectation]'),
       check: present('[data-expectation-check]'),
       note: text('.expectation-check-note'),
       explanation: text('.expectation-refusal'),`,
    );

    // Replay is where two evaluations are read together, which is the station the design card
    // belongs to: the rail has no `compare`, and a capture that clicked a station that is not
    // there photographed the previous one twice.
    await go(webContents, 'replay');
    await shoot(
      'surfaces-design',
      'design',
      `form: present('[data-design-form]'),
       write: present('[data-design-write]'),
       designLine: text('[data-design-line]'),
       design: text('.design-line'),`,
    );

    console.log(`KEPLER_SURFACES=${JSON.stringify(written, null, 2)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-surfaces: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
