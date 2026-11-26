#!/usr/bin/env node
/**
 * Renders the identity rows in the inspector, open on a seeded book.
 *
 * The window is the application's own main process, so the rows come from
 * `kepler:run-sheet:read` — the same call the inspector makes — over a throwaway profile whose
 * book holds three attempts: two that share a policy, a checkpoint and a set, and a third that
 * differs in the checkpoint alone. That third one is the point: if the join matched on the policy
 * name rather than on the whole value, it would appear under `policy` beside the other two, and
 * the row would be claiming one experiment where there are two.
 *
 * The first frame is the four rows, the second is the policy row opened on what it shares.
 *
 *   ~/.capy/work/kepler-mutex.sh kepler-run-sheet-render npx electron scripts/capture-run-sheet.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-run-sheet-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 900;

const outputDir = path.resolve(process.argv[2] ?? 'renders/run-sheet');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const takes = path.resolve(import.meta.dirname, '../fixtures/hypotheses/takes');
const CARD = `task: put the cube in the box
goal: pick the red cube up and place it inside the open box
variations:
  - vary: cube position
    next: move the cube 10 cm to the left
takes: 8
success:
  key: is_success
  at_least: 1
`;
const SET = 'lerobot/pusht@v3.1';
const CHECKPOINT = 'sha256:9f3c1a2b7d4e0000';
const OTHER = 'sha256:9f3d000000000000';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Three attempts, written the way the book writes them, so the sheet reads a real book.
 *
 * The values are the fixture's, not a machine's: a capture of a surface needs rows, and every row
 * here is one the channel computes rather than one the surface composed.
 */
function seed() {
  const book = new Database(path.join(USER_DATA, 'attempts.db'));
  book.exec(`
    CREATE TABLE IF NOT EXISTS attempt (
      id TEXT PRIMARY KEY, state TEXT NOT NULL, argv TEXT NOT NULL, cwd TEXT NOT NULL,
      config_file TEXT NOT NULL, command_line TEXT NOT NULL, pid INTEGER, recorded_at TEXT NOT NULL,
      started_at INTEGER, ended_at TEXT, exit_code INTEGER, lines INTEGER NOT NULL DEFAULT 0,
      take TEXT, bill_key TEXT, expectation_ids TEXT, note TEXT, dataset TEXT, checkpoint TEXT, policy TEXT
    );
  `);
  const insert = book.prepare(`INSERT INTO attempt (id, state, argv, cwd, config_file, command_line, recorded_at, dataset, checkpoint, policy)
    VALUES (@id, 'exited', @argv, @cwd, 'config.yaml', @command, @recorded, @dataset, @checkpoint, @policy)`);
  const rows = [
    { id: 'render-a1', checkpoint: CHECKPOINT, recorded: '2026-11-24T10:00:00.000Z' },
    { id: 'render-a2', checkpoint: CHECKPOINT, recorded: '2026-11-24T11:00:00.000Z' },
    { id: 'render-a3', checkpoint: OTHER, recorded: '2026-11-24T12:00:00.000Z' },
  ];
  for (const row of rows) {
    const argv = JSON.stringify(['run', '--env', SET, '--policy', 'diffusion', '--checkpoint', row.checkpoint, '--out', takes]);
    insert.run({
      id: row.id,
      argv,
      command: `kepler run --env ${SET} --policy diffusion --checkpoint ${row.checkpoint} --out ${takes}`,
      recorded: row.recorded,
      cwd: path.join(USER_DATA, 'lab'),
      dataset: SET,
      checkpoint: row.checkpoint,
      policy: 'diffusion',
    });
  }
  book.close();
  /**
   * One rig, for the attempt in view: a version one record, which the profile upgrades on read.
   * It is named as a fixture so the fingerprint the row prints is never mistaken for hardware.
   */
  /**
   * A card beside the attempts, so the protocol row reads a value: the fifth key is a property of
   * the folder a run ran in, and a capture of it needs a folder that holds one.
   */
  mkdirSync(path.join(USER_DATA, 'lab', 'tasks'), { recursive: true });
  writeFileSync(path.join(USER_DATA, 'lab', 'tasks', 'index.yaml'), CARD);
  mkdirSync(path.join(USER_DATA, 'rigs'), { recursive: true });
  writeFileSync(
    path.join(USER_DATA, 'rigs', 'render-a1.json'),
    `${JSON.stringify(
      {
        version: 1,
        attemptId: 'render-a1',
        hostname: 'kepler-render-fixture',
        platform: 'fixture',
        arch: 'fixture',
        cpu: 'fixture',
        cores: 1,
        memoryGb: 1,
        python: null,
        pythonPath: null,
        torch: null,
        gpu: null,
        recordedAt: '2026-11-24T10:00:00.000Z',
      },
      null,
      2,
    )}\n`,
  );
}

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const rows = [...document.querySelectorAll('[data-run-sheet-row]')].map((row) => ({
      kind: row.getAttribute('data-run-sheet-row'),
      text: row.querySelector('button')?.textContent ?? null,
      value: row.querySelector('button')?.getAttribute('data-run-sheet-value') ?? null,
      dimmed: (row.querySelector('button')?.className ?? '').includes('is-unknown'),
    }));
    return {
      panel: document.querySelector('[data-run-sheet]')?.getAttribute('data-run-sheet') ?? null,
      rows,
      card: document.querySelector('[data-run-sheet-card]')?.textContent ?? null,
      refusal: document.querySelector('[data-run-sheet-refusal]')?.textContent ?? null,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function waitFor(webContents, selector, attempts = 60) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const found = await webContents.executeJavaScript(`document.querySelector(${JSON.stringify(selector)}) !== null`);
    if (found === true) return true;
    await sleep(250);
  }
  return false;
}

function click(webContents, selector) {
  return webContents.executeJavaScript(`(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    if (node === null) return false;
    node.click();
    return true;
  })()`);
}

seed();
process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    if (!existsSync(takes)) throw new Error(`no take folder at ${takes}`);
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
    await window.loadFile(indexFile, { hash: 'attempt=render-a1' });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    const ready = await waitFor(webContents, '[data-run-sheet-row]');
    if (!ready) throw new Error('the inspector never rendered an identity row');
    await sleep(SETTLE_MS);

    const listed = await probe(webContents);

    /** The second frame is a row opened: the key, its value, and the attempts that share it. */
    await click(webContents, '[data-run-sheet-row="policy"] button');
    await sleep(400);
    const opened = await probe(webContents);

    const written = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const file = path.join(outputDir, `run-sheet-${size.name}.png`);
      writeFileSync(file, image.toPNG());
      written.push(file);
    }

    /**
     * A hidden window on this Mac does not repaint, so a frame can be an hour old and still be
     * handed back as this run's. The probe above is the evidence; these hashes say whether the
     * pictures changed at all, and a repeat is printed as what it is rather than passed off as a
     * fresh render.
     */
    const hashes = {};
    for (const file of written) hashes[path.basename(file)] = createHash('sha256').update(readFileSync(file)).digest('hex');
    const hashFile = path.join(outputDir, 'run-sheet-hashes.json');
    const previous = existsSync(hashFile) ? JSON.parse(readFileSync(hashFile, 'utf8')) : null;
    const repeats = previous === null ? [] : written.map((file) => path.basename(file)).filter((name) => previous[name] === hashes[name]);
    writeFileSync(hashFile, `${JSON.stringify(hashes, null, 2)}\n`);
    if (repeats.length > 0) console.log(`run sheet capture: identical bytes to the previous run: ${repeats.join(', ')} — the PNG is not evidence, the probe is`);

    const probeFile = path.join(outputDir, 'run-sheet-probe.json');
    writeFileSync(probeFile, `${JSON.stringify({ ready, listed, opened, written, hashes, repeats }, null, 2)}\n`);
    console.log(JSON.stringify({ ready, listed, opened, written, hashes, repeats, probe: probeFile }, null, 2));

    window.destroy();
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(0);
  } catch (error) {
    console.error('run sheet capture:', error instanceof Error ? error.message : String(error));
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
