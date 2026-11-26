#!/usr/bin/env node
/**
 * Renders the lanes (spec 2.9 and 2.13) against a run that recorded a stall.
 *
 * The window boots the application's own main process, so `kepler:lanes:read` is answered by the
 * real reader over a real folder and by the real sampler for this machine's own numbers. The run
 * folder is built in the scratch area with a `metrics.jsonl` whose shape is the one a training loop
 * writes: one object per step, with the step time climbing and the loss flattening — the stall this
 * panel exists to name before it eats the night.
 *
 *   ~/.capy/work/kepler-mutex.sh lanes-render npx electron scripts/capture-lanes.mjs [out]
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-lanes-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const DATASET = process.env['KEPLER_LANES_DATASET'] ?? path.join(os.homedir(), '.capy/work/kepler-datasets/libero');
const SETTLE_MS = 800;
const STEPS = 60;

const outputDir = path.resolve(process.argv[2] ?? 'renders/KEPL-80');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A run that stalls: the loss falls and then flattens while the step time climbs from 0.31 s to
 * 1.4 s. The dataloader wait climbs with it, which is the mechanism the panel's sentence names.
 */
function buildRun() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'kepler-lanes-run-'));
  const lines = [];
  let elapsed = 0;
  for (let step = 0; step < STEPS; step += 1) {
    const late = step / (STEPS - 1);
    const stepSeconds = 0.31 + late * 1.09;
    const loss = 1.85 - 1.1 * Math.min(1, step / 18) - late * 0.04;
    const wait = 0.02 + late * 0.55;
    elapsed += stepSeconds * 1000;
    lines.push(
      JSON.stringify({ step, step_s: Number(stepSeconds.toFixed(3)), loss: Number(loss.toFixed(3)), dataloader_wait: Number(wait.toFixed(3)), t_ms: Math.round(elapsed) }),
    );
  }
  writeFileSync(path.join(root, 'metrics.jsonl'), `${lines.join('\n')}\n`);
  writeFileSync(path.join(root, 'train_config.json'), JSON.stringify({ batch_size: 8, epochs: 40, seed: 1000 }));
  return root;
}

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    return {
      state: document.querySelector('[data-lanes]')?.getAttribute('data-lanes') ?? null,
      verdict: document.querySelector('[data-lanes]')?.getAttribute('data-verdict') ?? null,
      line: text('[data-lanes-line]'),
      window: text('[data-lanes-window]'),
      lanes: [...document.querySelectorAll('[data-lane]')].map((lane) => ({
        id: lane.getAttribute('data-lane'),
        state: lane.getAttribute('data-state'),
        marks: lane.querySelectorAll('[data-sample]').length,
        value: lane.querySelector('[data-lane-value]')?.textContent ?? null,
        hollow: lane.querySelector('[data-hollow]')?.getAttribute('data-hollow') ?? null,
      })),
      machineLanes: document.querySelector('[data-lanes-machine]')?.getAttribute('data-lanes-machine') ?? null,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

const run = buildRun();

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    if (!existsSync(path.join(DATASET, 'meta/info.json'))) throw new Error(`${DATASET} is not a v3 dataset`);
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

    await window.loadFile(indexFile, {
      hash: `launch=ready&adopt=none&dataset=${encodeURIComponent(DATASET)}&shelf=${encodeURIComponent(run)}`,
    });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await sleep(SETTLE_MS + 1500);

    /** The Train station, by the keystroke a person presses. */
    await webContents.executeJavaScript(
      `(window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', metaKey: true, bubbles: true, cancelable: true })), true)`,
    );
    await sleep(SETTLE_MS + 2500);

    const frames = [];
    const at = async (size, name) => {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const state = await probe(webContents);
      const file = path.join(outputDir, `${name}-${size.name}.png`);
      writeFileSync(file, (await webContents.capturePage()).toPNG());
      frames.push({ name, size: size.name, file: path.basename(file) });
      return state;
    };

    const drawn = await at(SIZES[0], 'lanes-drawn');
    await at(SIZES[1], 'lanes-drawn');

    writeFileSync(path.join(outputDir, 'lanes-report.json'), JSON.stringify({ run: 'a run that stalls', frames, drawn }, null, 2));
    console.log(JSON.stringify(drawn, null, 2));
  } catch (error) {
    console.error(`kepler-lanes: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  } finally {
    rmSync(run, { recursive: true, force: true });
    rmSync(USER_DATA, { recursive: true, force: true });
    app.quit();
  }
});
