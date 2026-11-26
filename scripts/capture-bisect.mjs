#!/usr/bin/env node
/**
 * Renders the bisect (spec 2.16) against a record that holds two scored checkpoints.
 *
 * The window boots the application's own main process, so `kepler:bisect:read` is answered by the
 * real reader over the fossil store: the members are the attempts the record holds in the order
 * they happened, each read from its own `eval_info.json`'s `per_episode` list. Nothing here is a
 * fixture of the panel's shape, and the pairing is the reader's own check rather than a flag.
 *
 * The dataset is a scratch folder whose `data` is a symlink to the real one, so the capture never
 * writes into a dataset a person owns and never copies its bytes either.
 *
 *   ~/.capy/work/kepler-mutex.sh bisect-render npx electron scripts/capture-bisect.mjs [out]
 */
import { app, BrowserWindow } from 'electron';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-bisect-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SOURCE = process.env['KEPLER_BISECT_DATASET'] ?? path.join(os.homedir(), '.capy/work/kepler-datasets/libero');
const SETTLE_MS = 800;
const EPISODES = 12;
/** The episode whose outcome moves between the two checkpoints, which is the boundary. */
const FLIP_AT = 4;

const outputDir = path.resolve(process.argv[2] ?? 'renders/KEPL-80');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A v3 dataset root whose data is the real one, plus the two hours of history this capture reads. */
function buildRoot() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'kepler-bisect-run-'));
  cpSync(path.join(SOURCE, 'meta'), path.join(root, 'meta'), { recursive: true });
  symlinkSync(path.join(SOURCE, 'data'), path.join(root, 'data'));

  const attempts = [
    { stamp: '2025-11-24/09-12-00', slug: 'r31', epochs: 40 },
    { stamp: '2025-11-24/09-40-00', slug: 'r32', epochs: 40 },
  ];
  for (const attempt of attempts) {
    const dir = path.join(root, 'outputs', 'train', attempt.stamp);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'train_config.json'), JSON.stringify({ batch_size: 8, epochs: attempt.epochs, seed: 1000 }));
  }

  const evaluations = [
    { stamp: '2025-11-24/10-05-00', flipped: false },
    { stamp: '2025-11-24/11-20-00', flipped: true },
  ];
  for (const evaluation of evaluations) {
    const dir = path.join(root, 'outputs', 'eval', evaluation.stamp);
    mkdirSync(dir, { recursive: true });
    const perEpisode = [];
    for (let episode = 0; episode < EPISODES; episode += 1) {
      // Episode 9 fails in both; the flip is the one episode where the later checkpoint fails.
      const success = episode === 9 ? false : !(evaluation.flipped && episode === FLIP_AT);
      perEpisode.push({ episode_index: episode, seed: 1000 + episode, success, sum_reward: success ? 1 : 0, max_reward: 1 });
    }
    writeFileSync(
      path.join(dir, 'eval_info.json'),
      JSON.stringify({ overall: { pc_success: 0.9 }, per_episode: perEpisode }, null, 2),
    );
  }
  return root;
}

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    return {
      state: document.querySelector('[data-bisect]')?.getAttribute('data-bisect') ?? null,
      line: text('[data-bisect-line]'),
      pairing: text('[data-bisect-pairing]'),
      pairingState: document.querySelector('[data-bisect-pairing]')?.getAttribute('data-bisect-pairing') ?? null,
      rows: [...document.querySelectorAll('[data-bisect-row]')].map((row) => ({
        episode: row.getAttribute('data-bisect-row'),
        flipped: row.getAttribute('data-flipped'),
        before: row.querySelector('[data-side="before"]')?.textContent ?? null,
        after: row.querySelector('[data-side="after"]')?.textContent ?? null,
        rule: row.className.includes('is-boundary'),
      })),
      width: document.querySelector('[data-bisect]')?.getBoundingClientRect().width ?? null,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

const root = buildRoot();

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    if (!existsSync(path.join(root, 'meta/info.json'))) throw new Error(`${SOURCE} is not a v3 dataset`);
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

    await window.loadFile(indexFile, { hash: `launch=ready&adopt=none&dataset=${encodeURIComponent(root)}&fossils=${encodeURIComponent(root)}` });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await sleep(SETTLE_MS + 2500);

    /**
     * Evaluate is station six, and it is the station that opens the fossil record the bisect reads
     * (`fossils=` in the hash is the brief's own way in), so the capture visits it before Replay.
     */
    await webContents.executeJavaScript(
      `(window.dispatchEvent(new KeyboardEvent('keydown', { key: '6', metaKey: true, bubbles: true, cancelable: true })), true)`,
    );
    await sleep(SETTLE_MS + 2500);

    /** Replay is station five, and the bisect's own key is `B`. */
    await webContents.executeJavaScript(
      `(window.dispatchEvent(new KeyboardEvent('keydown', { key: '5', metaKey: true, bubbles: true, cancelable: true })), true)`,
    );
    await sleep(SETTLE_MS + 800);
    const pressed = await webContents.executeJavaScript(`(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true, cancelable: true }));
      return 'pressed b';
    })()`);
    await sleep(2500);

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

    const flipped = await at(SIZES[0], 'bisect-column');
    await at(SIZES[1], 'bisect-column');

    writeFileSync(
      path.join(outputDir, 'bisect-report.json'),
      JSON.stringify({ root: SOURCE, pressed, frames, flipped }, null, 2),
    );
    console.log(JSON.stringify({ pressed, flipped }, null, 2));
  } catch (error) {
    console.error(`kepler-bisect: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(USER_DATA, { recursive: true, force: true });
    app.quit();
  }
});
