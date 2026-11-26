#!/usr/bin/env node
/**
 * Renders the editor on a launch file and reads what the launch reader put on screen.
 *
 * The launch fixture names a package no `package.xml` declares and uses an `$(arg)` the file
 * never declares, so the reader has two sentences with lines to give. The proof is the probe:
 * the squiggles in the editor's own overlay, the rendered text of the lines they sit on, and the
 * same count on a config file in the same project, which must be zero because a config is not a
 * launch file and the editor clears the markers it set. The PNGs beside it are decoration — this
 * machine's hidden window does not repaint, so no picture here is evidence.
 *
 *   ~/.capy/work/kepler-mutex.sh launch-reader npx electron scripts/capture-launch-reader.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-launch-reader-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
process.env['KEPLER_HIDDEN'] = '1';
app.disableHardwareAcceleration();

const WIDTH = 1440;
const HEIGHT = 900;
const SETTLE_MS = 1200;

const outputDir = path.resolve(process.argv[2] ?? 'renders/launch');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const project = path.resolve(import.meta.dirname, '../fixtures/demo');
const launch = path.join(project, 'launch/bringup.launch.xml');
const config = path.join(project, 'config/train_diffusion_unet_real_image_workspace.yaml');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const lines = [...document.querySelectorAll('.view-line')].map((element) => {
      const rect = element.getBoundingClientRect();
      return { text: element.textContent, top: rect.top, bottom: rect.bottom };
    });
    const squiggles = [...document.querySelectorAll('.view-overlays .squiggly-error, .view-overlays .squiggly-warning, .squiggly-error, .squiggly-warning')].map((element) => {
      const rect = element.getBoundingClientRect();
      const kind = element.classList.contains('squiggly-error') ? 'error' : 'warning';
      let nearest = null;
      let distance = Infinity;
      for (const line of lines) {
        const candidate = Math.abs(rect.top - line.top);
        if (candidate < distance) {
          distance = candidate;
          nearest = line;
        }
      }
      return { kind, line: nearest?.text ?? null, offset: Math.round(distance) };
    });
    const unique = [];
    for (const entry of squiggles) {
      if (unique.some((seen) => seen.kind === entry.kind && seen.line === entry.line)) continue;
      unique.push(entry);
    }
    return {
      active: document.querySelector('[data-tab][aria-current="true"]')?.getAttribute('data-tab') ?? null,
      ready: document.querySelector('[data-workbench-ready]')?.getAttribute('data-workbench-ready') ?? null,
      editor: document.querySelectorAll('.monaco-editor').length,
      errors: unique.filter((entry) => entry.kind === 'error').length,
      warnings: unique.filter((entry) => entry.kind === 'warning').length,
      marked: unique,
      firstLine: lines[0]?.text ?? null,
    };
  })()`);
}

async function waitFor(webContents, selector, attempts = 60) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const found = await webContents.executeJavaScript(
      `document.querySelector(${JSON.stringify(selector)}) !== null`,
    );
    if (found === true) return true;
    await sleep(250);
  }
  return false;
}

async function render(file, name) {
  const window = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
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
  await window.loadFile(indexFile, {
    hash: `project=${encodeURIComponent(project)}&file=${encodeURIComponent(file)}`,
  });
  await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
  const ready = await waitFor(webContents, '[data-workbench-ready="workbench"]');
  await sleep(SETTLE_MS);
  const image = await webContents.capturePage();
  const shot = path.join(outputDir, `${name}.png`);
  writeFileSync(shot, image.toPNG());
  const measured = await probe(webContents);
  window.destroy();
  return { ready, shot, measured };
}

await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    for (const created of BrowserWindow.getAllWindows()) created.destroy();
    mkdirSync(outputDir, { recursive: true });
    if (!existsSync(launch)) throw new Error(`no launch fixture at ${launch}`);

    const onLaunch = await render(launch, 'launch-reader');
    const onConfig = await render(config, 'launch-reader-config');

    const probeFile = path.join(outputDir, 'launch-reader-probe.json');
    const report = {
      head: process.env['KEPLER_HEAD'] ?? null,
      launch: onLaunch.measured,
      config: onConfig.measured,
      evidence: 'the probe is the proof; the PNGs are not',
    };
    writeFileSync(probeFile, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({ probe: probeFile, ...report }, null, 2));

    const ok =
      onLaunch.ready &&
      onConfig.ready &&
      onLaunch.measured.errors >= 1 &&
      onLaunch.measured.warnings >= 1 &&
      onConfig.measured.errors === 0 &&
      onConfig.measured.warnings === 0;
    rmSync(USER_DATA, { recursive: true, force: true });
    if (!ok) {
      console.error('launch reader capture: the probe does not show the reader on screen');
      app.exit(1);
      return;
    }
    app.exit(0);
  } catch (error) {
    console.error('launch reader capture failed:', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
