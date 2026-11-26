#!/usr/bin/env node
/**
 * Renders the checkpoint shelf (spec 2.10) against a run folder laid out the way LeRobot writes one.
 *
 * The window boots the application's own main process, so `kepler:shelf:read` is answered by the
 * real reader: the kinds come from which files sit beside the weights, the parameter count comes
 * from the safetensors header, `last` is the symlink it is, and the metric and the marks are read
 * from the files the run left. Nothing here is a fixture of the panel's shape — the folder is the
 * input, and the shelf is whatever the reader says about it.
 *
 * The checkpoint folder is built in the scratch area rather than beside the dataset, so a capture
 * never writes into a run a person owns, and it is removed when the harness exits.
 *
 *   ~/.capy/work/kepler-mutex.sh shelf-render npx electron scripts/capture-shelf.mjs [out]
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-shelf-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const DATASET = process.env['KEPLER_SHELF_DATASET'] ?? path.join(os.homedir(), '.capy/work/kepler-datasets/libero');
const SETTLE_MS = 800;

const outputDir = path.resolve(process.argv[2] ?? 'renders/KEPL-80');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A safetensors header for a model of ACT's published shape, sized to the megabytes it claims. */
function weightsAt(file, shapes, megabytes) {
  const header = {};
  let offset = 0;
  for (const [name, shape] of Object.entries(shapes)) {
    const bytes = shape.reduce((product, size) => product * size, 1) * 4;
    header[name] = { dtype: 'F32', shape, data_offsets: [offset, offset + bytes] };
    offset += bytes;
  }
  const json = Buffer.from(JSON.stringify(header), 'utf8');
  const prefix = Buffer.alloc(8);
  prefix.writeBigUInt64LE(BigInt(json.length));
  writeFileSync(file, Buffer.concat([prefix, json]));
  const bytes = megabytes * 1024 * 1024;
  truncateSync(file, Math.max(8 + json.length, bytes));
  return offset;
}

/** The tensors a small ACT policy holds, which is what a libero fit of forty epochs leaves. */
const ACT = {
  'backbone.body.0.weight': [64, 3, 3, 3],
  'backbone.body.1.weight': [64, 64, 3, 3],
  'transformer.layers.0.self_attn.in_proj_weight': [384, 128],
  'transformer.layers.1.self_attn.in_proj_weight': [384, 128],
  'action_head.weight': [7, 128],
};

/**
 * A run folder: six steps, one of them weights only (an upload that stopped before the optimizer
 * was written), one with no metric because the run wrote none, and `last` pointing at the newest.
 */
function buildRun() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'kepler-shelf-run-'));
  const steps = [
    { step: '001000', weights: 84, kept: ['weights', 'optimizer', 'state'], metric: 0.18, marks: ['gripper opens on frame 3'] },
    { step: '002000', weights: 84, kept: ['weights', 'optimizer', 'state'], metric: 0.31, marks: [] },
    { step: '004000', weights: 84, kept: ['weights'], metric: 0.44, marks: ['stalled at frame 41 of 60'] },
    { step: '006000', weights: 84, kept: ['weights', 'optimizer', 'state'], metric: 0.52, marks: [] },
    { step: '008000', weights: 84, kept: ['weights', 'optimizer', 'state'], metric: 0.61, marks: ['held the cube'] },
    { step: '010000', weights: 84, kept: ['weights', 'optimizer', 'state'], metric: null, marks: [] },
  ];
  for (const one of steps) {
    const dir = path.join(root, 'checkpoints', one.step);
    mkdirSync(dir, { recursive: true });
    weightsAt(path.join(dir, 'model.safetensors'), ACT, one.weights);
    if (one.kept.includes('optimizer')) {
      writeFileSync(path.join(dir, 'optimizer.pt'), '');
      truncateSync(path.join(dir, 'optimizer.pt'), 336 * 1024 * 1024);
    }
    if (one.kept.includes('state')) {
      writeFileSync(path.join(dir, 'training_state.pt'), '');
      truncateSync(path.join(dir, 'training_state.pt'), 12 * 1024 * 1024);
    }
    if (one.metric !== null) writeFileSync(path.join(dir, 'metrics.json'), JSON.stringify({ coverage: one.metric }));
    if (one.marks.length > 0) writeFileSync(path.join(dir, 'marks.txt'), `${one.marks.join('\n')}\n`);
  }
  writeFileSync(path.join(root, 'train_config.json'), '{"batch_size":8,"epochs":40}');
  symlinkSync(path.join(root, 'checkpoints', '010000'), path.join(root, 'checkpoints', 'last'));
  return root;
}

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    return {
      state: document.querySelector('[data-shelf]')?.getAttribute('data-shelf') ?? null,
      line: text('[data-shelf-line]'),
      budget: text('[data-shelf-budget]'),
      absence: text('[data-shelf-absence]'),
      total: text('[data-shelf-total]'),
      diff: {
        state: document.querySelector('[data-shelf-diff]')?.getAttribute('data-shelf-diff') ?? null,
        line: text('[data-shelf-diff]'),
      },
      cells: [...document.querySelectorAll('[data-shelf-cell]')].map((cell) => ({
        name: cell.getAttribute('data-shelf-cell'),
        kind: cell.getAttribute('data-kind'),
        line: cell.querySelector('.shelf-cell-line')?.textContent ?? null,
        acts: [...cell.querySelectorAll('[data-shelf-act]')].map((button) => button.getAttribute('data-shelf-act')),
      })),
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
    await sleep(SETTLE_MS + 1200);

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

    const listed = await at(SIZES[0], 'shelf-listed');
    await at(SIZES[1], 'shelf-listed');

    /** The resume on a step that kept all three files, then the refusal on the one that did not. */
    const resumed = await webContents.executeJavaScript(`(() => {
      const button = document.querySelector('[data-shelf-act="008000:resume"]');
      if (!button) return 'no resume button';
      button.click();
      return 'pressed resume';
    })()`);
    await sleep(700);
    const afterResume = await at(SIZES[0], 'shelf-resumed');

    const offeredExport = await webContents.executeJavaScript(`(() => {
      const cell = document.querySelector('[data-shelf-cell="004000"]');
      if (!cell) return 'no weights-only cell';
      const resume = cell.querySelector('[data-shelf-act="004000:resume"]');
      const exportButton = cell.querySelector('[data-shelf-act="004000:export"]');
      return { resume: resume !== null, export: exportButton !== null };
    })()`);

    const difference = await webContents.executeJavaScript(`(() => {
      const left = document.querySelector('[data-shelf-act="002000:diff"]');
      const right = document.querySelector('[data-shelf-act="008000:diff"]');
      if (!left || !right) return 'no compare buttons';
      left.click();
      right.click();
      return 'pressed compare';
    })()`);
    await sleep(700);
    const compared = await at(SIZES[0], 'shelf-compared');

    writeFileSync(
      path.join(outputDir, 'shelf-report.json'),
      JSON.stringify({ run, resumed, offeredExport, difference, frames, listed, afterResume, compared }, null, 2),
    );
    console.log(JSON.stringify({ resumed, offeredExport, difference, listed, afterResume, compared }, null, 2));
  } catch (error) {
    console.error(`kepler-shelf: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  } finally {
    rmSync(run, { recursive: true, force: true });
    rmSync(USER_DATA, { recursive: true, force: true });
    app.quit();
  }
});
