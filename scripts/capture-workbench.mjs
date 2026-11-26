#!/usr/bin/env node
/**
 * Renders the workbench on the demo fixture's real Hydra config.
 *
 * The window is the application's own main process: the capture imports the built `out/main`
 * so every channel a person's click reaches is registered, then loads the renderer with a
 * `#project=` hash naming a folder on disk. The hash chooses the folder the way a harness
 * chooses one; the tree, the file, the composition and the provenance all come from the
 * project channels over IPC, which is what this script is evidence for.
 *
 *   ~/.capy/work/kepler-mutex.sh workbench-render npx electron scripts/capture-workbench.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-workbench-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 900;

const outputDir = path.resolve(process.argv[2] ?? 'renders/workbench');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const project = path.resolve(import.meta.dirname, '../fixtures/demo');
const config = path.join(project, 'config/train_diffusion_unet_real_image_workspace.yaml');
const typo = path.join(project, 'config/train_typo.yaml');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const rows = [...document.querySelectorAll('[data-binding]')].map((row) => ({
      path: row.getAttribute('data-binding'),
      source: row.getAttribute('data-source'),
      target: row.getAttribute('data-target'),
      line: row.getAttribute('data-line'),
      value: row.querySelector('.wb-binding-value')?.textContent ?? null,
      chip: row.querySelector('.wb-binding-source')?.textContent ?? null,
    }));
    return {
      workbench: document.querySelector('[data-workbench]')?.getAttribute('data-workbench') ?? null,
      ready: document.querySelector('[data-workbench-ready]')?.getAttribute('data-workbench-ready') ?? null,
      project: document.querySelector('[data-workbench]')?.getAttribute('data-project') ?? null,
      files: document.querySelectorAll('[data-project-file]').length,
      tabs: [...document.querySelectorAll('[data-tab]')].map((tab) => tab.getAttribute('data-tab')),
      active: document.querySelector('[data-tab][aria-current="true"]')?.getAttribute('data-tab') ?? null,
      defaults: text('[data-defaults]'),
      bindings: document.querySelector('[data-bindings]')?.getAttribute('data-bindings') ?? null,
      rows,
      monacoEditor: document.querySelectorAll('.monaco-editor').length,
      firstLine: document.querySelector('.view-line')?.textContent ?? null,
      squiggles: document.querySelectorAll('.squiggly-error').length,
      definitions: document.querySelectorAll('[data-definition]').length,
      renames: document.querySelectorAll('[data-rename]').length,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function waitFor(webContents, selector, attempts = 40) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const found = await webContents.executeJavaScript(
      `document.querySelector(${JSON.stringify(selector)}) !== null`,
    );
    if (found === true) return true;
    await sleep(250);
  }
  return false;
}

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    if (!existsSync(config)) throw new Error(`no fixture config at ${config}`);
    for (const created of BrowserWindow.getAllWindows()) created.destroy();
    mkdirSync(outputDir, { recursive: true });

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
    const hash = `project=${encodeURIComponent(project)}&file=${encodeURIComponent(config)}`;
    await window.loadFile(indexFile, { hash });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    const ready = await waitFor(webContents, '[data-workbench-ready="workbench"]');
    await sleep(SETTLE_MS);

    const written = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const file = path.join(outputDir, `workbench-${size.name}.png`);
      writeFileSync(file, image.toPNG());
      written.push(file);
    }
    const measured = await probe(webContents);
    const probeFile = path.join(outputDir, 'workbench-probe.json');
    writeFileSync(probeFile, `${JSON.stringify({ ready, ...measured }, null, 2)}\n`);
    console.log(JSON.stringify({ ready, written, probe: probeFile, measured }, null, 2));

    /**
     * The diagnostic, on the same project: a config with one symbol misspelled. A second window
     * is used rather than a hash change, because loading the same file with a different hash is
     * an in-page navigation and the workbench would keep the config it already had.
     */
    if (!existsSync(typo)) throw new Error(`no typo fixture at ${typo}`);
    const typoWindow = new BrowserWindow({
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
    const typoContents = typoWindow.webContents;
    await typoWindow.loadFile(indexFile, {
      hash: `project=${encodeURIComponent(project)}&file=${encodeURIComponent(typo)}`,
    });
    await typoContents.executeJavaScript('document.fonts.ready.then(() => true)');
    const typoReady = await waitFor(typoContents, '[data-workbench-ready="workbench"]');
    await sleep(SETTLE_MS);
    const typoImage = await typoContents.capturePage();
    const typoFile = path.join(outputDir, `workbench-typo-${SIZES[0].name}.png`);
    writeFileSync(typoFile, typoImage.toPNG());
    const typoMeasured = await probe(typoContents);
    const typoProbe = path.join(outputDir, 'workbench-typo-probe.json');
    writeFileSync(typoProbe, `${JSON.stringify({ ready: typoReady, ...typoMeasured }, null, 2)}\n`);
    console.log(JSON.stringify({ ready: typoReady, file: typoFile, probe: typoProbe, measured: typoMeasured }, null, 2));
    typoWindow.destroy();

    window.destroy();
    rmSync(USER_DATA, { recursive: true, force: true });
    if (!ready || !typoReady) {
      console.error('workbench capture: a surface never announced itself');
      app.exit(1);
      return;
    }
    app.exit(0);
  } catch (error) {
    console.error('workbench capture failed:', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
