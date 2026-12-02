#!/usr/bin/env node
/**
 * A screenshot of a surface, with the page's own reading of that same moment written beside it.
 *
 * Two facts about this machine decide the shape of this file, and both were measured rather than
 * assumed:
 *
 * 1. A window created hidden does not composite, so `capturePage()` on it returns whatever frame
 *    the compositor last had. On a build that never showed, that is nothing, and the PNG is black.
 *    An offscreen window does not composite at all, so the pixels come from the `paint` event —
 *    the frame Chromium actually produced — and the image a paint hands over is only valid inside
 *    the callback, so the PNG is taken there and never reconstructed later.
 *
 * 2. An offscreen window stops delivering new pixels after its first few frames. Its paint events
 *    keep firing, but the buffer behind them stops changing: a background flipped to red and then
 *    to green produced byte-identical frames both times. So one window is one picture, and a scene
 *    gets its own window with painting held (`stopPainting`) until the scene is ready — the first
 *    frame after `startPainting` is the state the clicks left behind.
 *
 * A picture is not evidence on its own. Every capture writes a `.probe.txt` beside the PNG: the
 * station, the surface state attribute, the heading, the row count and the length of the page's
 * text. A PNG with no probe is decoration, and two scenes that produce the same bytes did not
 * produce two frames — both checks fail the run rather than writing a file that looks right.
 *
 *   ~/.capy/work/kepler-mutex.sh l10-captures npx electron scripts/capture-surface.mjs [outDir] [scene...]
 *
 * With no scene named it takes every scene in SCENES. Output is `docs/captures/<scene>.png` and
 * `docs/captures/<scene>.probe.txt`.
 */
import { app, BrowserWindow, nativeImage } from 'electron';
import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * A private profile per run: sharing the default one is how a harness collides with somebody
 * else's Electron on the same laptop.
 */
const USER_DATA = path.join(os.tmpdir(), `kepler-capture-surface-${process.pid}`);
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();
/** One CSS pixel is one PNG pixel, so 1280x800 means 1280x800 and not the Retina double. */
app.commandLine.appendSwitch('force-device-scale-factor', '1');

const SETTLE_MS = 700;
const outputDir = path.resolve(process.argv[2] ?? 'docs/captures');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const preload = path.resolve(import.meta.dirname, '../out/preload/index.js');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The scenes: what to open, what to click, and the selector whose row count makes the frame
 * checkable. `zoom` is a claim about the frame as much as `size` is, so a 200% scene is its own
 * size rather than a later rendering of the same one.
 */
const SCENES = {
  'shell-1280x800': { size: [1280, 800], rows: '.rail-station[data-station]' },
  'shell-1440x900': { size: [1440, 900], rows: '.rail-station[data-station]' },
  'shell-200pct': { size: [1280, 800], zoom: 2, rows: '.rail-station[data-station]' },
  /**
   * The Data station reading a folder on disk. The repository's only dataset metadata is
   * `fixtures/vocabulary/data/pusht_vocab`, which carries no `meta/episodes`, so the station's
   * answer is its error state naming that file: a live read of a real folder, and the frame says so.
   */
  'data-1280x800': { size: [1280, 800], station: 'data', dataset: 'fixtures/vocabulary/data/pusht_vocab', rows: '[data-episode-row]', errorState: true, settle: 2500 },
  /** The Deploy station: Train's second view, with the target, the envelope and the stop. */
  'deploy-1280x800': { size: [1280, 800], station: 'train', trainView: 'deploy', rows: '[data-deploy-state]' },
  /**
   * The latched stop. No project in this beta can reach it — there is no policy to load, so the arm
   * gate never closes — so the frame is of the fixture the surface labels *recorded fixture*, and
   * the probe carries the same word. It is a picture of the latch, not of a person reaching it.
   */
  'deploy-halt-1280x800': { size: [1280, 800], station: 'train', trainView: 'deploy', deploy: 'halt', rows: '[data-deploy-state]', scrollTo: '[data-deploy-halt]' },
  /**
   * The same station after a person has done everything the checklist asks: acknowledge, validate,
   * dry run. The two rows that stay closed say why in their own sentences, which is the finding this
   * picture carries.
   */
  'deploy-refused-1280x800': {
    size: [1280, 800],
    station: 'train',
    trainView: 'deploy',
    clicks: ['[data-deploy-ack]', '[data-deploy-validate]', '[data-deploy-dry-run]'],
    rows: '[data-deploy-state]',
    scrollTo: '[data-deploy-arm]',
  },
  /**
   * The first-launch screen, where the Gatekeeper note is, from the machine's own scan.
   *
   * This is the one scene that wants the adoption overlay: every other scene names `adopt=none`,
   * because the scan finishes a few seconds after the window loads and takes the whole frame.
   */
  'first-launch-1280x800': { size: [1280, 800], rows: '[data-adopt] li', heading: '.adopt-title', adopt: true, settle: 4000 },
  /**
   * The cross-simulator comparison, from the door a person has: the Replay station, then the panel's
   * own Compare control, which asks the main process to step both regimes. On a machine with no
   * MuJoCo interpreter the answer is the sentence naming that, which is what this frame carries: the
   * panel mounted, both labels on it, and the refusal that says why there is no report beside them.
   */
  'cross-sim-1280x800': {
    size: [1280, 800],
    panel: '.cross-sim',
    station: 'replay',
    clicks: ['.cross-sim-run'],
    rows: '.cross-sim-refusal',
    scrollTo: '.cross-sim',
    waitFor: '.cross-sim-refusal',
    settle: 1500,
  },
  /**
   * The attribution panel over the recorded fixture pair in `fixtures/attribution` — two step logs
   * and the ablation rows, which `scripts/attribution-fixture.mjs` writes from the same planted
   * divergence `scripts/attribute-bench.mjs` measures. Every number in the frame is computed by
   * `attributionPanel` from those three files at capture time; the fixture is what makes a page of
   * rankings exist on a machine with no physics run to attribute.
   */
  'attribution-1280x800': {
    size: [1280, 800],
    panel: '.attribution',
    station: 'replay',
    params: {
      'attribution-failed': path.resolve('fixtures/attribution/failed.jsonl'),
      'attribution-baseline': path.resolve('fixtures/attribution/baseline.jsonl'),
      'attribution-ablations': path.resolve('fixtures/attribution/ablations.json'),
    },
    rows: '[data-attribution-verdict]',
    scrollTo: '.attribution',
    waitFor: '[data-attribution-verdict]',
    settle: 1500,
  },
  /**
   * The physical diff, over two committed models: the gripper with its jaws stacked on each other and
   * the same gripper with them where they belong. The rows are `physicalDiff`'s own, read through the
   * importer's parser; the source side is the unified diff of the same two files.
   */
  'physical-1280x800': {
    size: [1280, 800],
    panel: '.physical',
    station: 'code',
    params: {
      proposal: 'accepted',
      'physical-before': path.resolve('fixtures/lies/self-collision-zero/robot.xml'),
      'physical-after': path.resolve('fixtures/lies/self-collision-clear/robot.xml'),
      'physical-file': 'models/gripper.xml',
    },
    rows: '[data-physical-row]',
    scrollTo: '.physical',
    waitFor: '[data-physical-row]',
    settle: 1500,
  },
  /**
   * The Settings sheet the rail's settings control opens, scrolled to its Updates section, which is
   * where `UpdatePanel` lives. The frame is of the door a person actually has: the rail control, not
   * a hash and not a fixture.
   */
  'update-1280x800': { size: [1280, 800], settings: true, checkUpdate: true, rows: '[data-settings-update]', heading: '[aria-label="Updates"] .cred-section-title' },
};

const log = (line) => process.stderr.write(`capture-surface: ${line}\n`);
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

/** The page's own account of the frame, read out of the live DOM. */
function readProbe(selector, headingSelector, panelSelector) {
  return `(() => {
    const text = (s) => {
      const found = document.querySelector(s);
      return found === null ? null : (found.textContent ?? '').trim().replace(/\\s+/g, ' ').slice(0, 160);
    };
    const attr = (s, a) => document.querySelector(s)?.getAttribute(a) ?? null;
    const state = document.querySelector('[data-surface-state]');
    const active = document.querySelector('.rail-station[aria-current="true"]');
    return {
      title: document.title,
      station: (active === null ? null : active.getAttribute('data-station')) ?? attr('[data-station-body]', 'data-station-body') ?? text('#station-title'),
      surfaceState: state === null ? null : state.getAttribute('data-surface-state'),
      heading: text(${JSON.stringify(headingSelector ?? 'h1')}),
      subheading: text('h2'),
      rows: document.querySelectorAll(${JSON.stringify(selector)}).length,
      datasetId: attr('[data-dataset-id]', 'data-dataset-id'),
      errorFile: attr('[data-error-file]', 'data-error-file'),
      errorSentence: (document.querySelector('.data-error p:not([data-error-file])')?.textContent ?? '').trim().slice(0, 200),
      textLength: (document.body.innerText ?? '').length,
      adopt: attr('[data-adopt]', 'data-adopt'),
      deployState: attr('[data-deploy-state]', 'data-deploy-state'),
      deploySource: attr('[data-deploy-source]', 'data-deploy-source'),
      deployHalt: (document.querySelector('[data-deploy-halt]')?.textContent ?? '').trim(),
      deployDryRun: attr('[data-dry-run]', 'data-dry-run'),
      deployFixtureNote: (document.querySelector('[data-deploy-fixture]')?.textContent ?? '').trim().slice(0, 200),
      /** The stop is at the foot of a tall station: whether the frame contains it is a fact, not a hope. */
      deployHaltInView: (() => {
        const stop = document.querySelector('[data-deploy-halt]');
        if (stop === null) return null;
        const box = stop.getBoundingClientRect();
        return box.top >= 0 && box.bottom <= window.innerHeight;
      })(),
      armRefusal: attr('[data-arm-refusal]', 'data-arm-refusal'),
      armRefusalSentence: text('[data-arm-refusal]'),
      checklistReady: attr('[data-checklist-ready]', 'data-checklist-ready'),
      settingsDialog: document.querySelector('[role="dialog"][aria-label="Settings"]') === null ? 'closed' : 'open',
      updatesSection: (document.querySelector('[aria-label="Updates"]')?.innerText ?? '').trim().replace(/\\s+/g, ' ').slice(0, 240),
      updateCheck: document.querySelector('[data-settings-check-update]') === null ? 'absent' : document.querySelector('[data-settings-check-update]').disabled ? 'disabled' : 'live',
      updateStatus: document.querySelector('[data-settings-update-status]')?.getAttribute('data-settings-update-status') ?? null,
      updateSentence: (document.querySelector('[data-settings-update-status]')?.textContent ?? document.querySelector('[data-settings-update-unavailable]')?.textContent ?? '').trim().slice(0, 240),
      /**
       * Whether the panel a scene photographs is actually inside the frame. A picture of a station
       * scrolled past its subject is a picture of something else.
       */
      panelInView: (() => {
        const selector = ${JSON.stringify(panelSelector ?? null)};
        const found = selector === null ? null : document.querySelector(selector);
        if (found === null) return null;
        const box = found.getBoundingClientRect();
        return selector + ' ' + (box.top >= 0 && box.bottom <= window.innerHeight ? 'in' : 'out of') + ' view';
      })(),
      /** The cross-sim panel's own words: both labels, and the refusal when this machine cannot run it. */
      crossSimLabel: text('.cross-sim-label'),
      crossSimComingSoon: text('[data-cross-sim-coming-soon]'),
      crossSimRefusal: text('[data-cross-sim-refusal]'),
      /** The attribution panel: its state, the marker, the ranked causes and the verdict it drew. */
      attributionState: attr('.attribution', 'data-attribution'),
      attributionMarker: text('[data-attribution-marker]'),
      attributionCauses: document.querySelectorAll('.attribution-cause').length,
      attributionLead: text('.attribution-cause-line'),
      attributionVerdict: attr('[data-attribution-verdict]', 'data-attribution-verdict'),
      /** The physical diff: its state, the file it reviewed, the rows and one assumption. */
      physicalState: attr('.physical', 'data-physical'),
      physicalRows: document.querySelectorAll('[data-physical-row]').length,
      physicalFile: text('[data-physical-file]'),
      physicalAssumption: text('[data-physical-assumptions] li'),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`;
}

/** How many distinct colours a frame carries, and what share of it is one colour. */
function frameStats(image) {
  const { width, height } = image.getSize();
  const bmp = image.toBitmap();
  const counts = new Map();
  let sampled = 0;
  const step = Math.max(4, Math.floor(bmp.length / 4 / 40000) * 4);
  for (let i = 0; i + 3 < bmp.length; i += step) {
    const key = (bmp[i] << 16) | (bmp[i + 1] << 8) | bmp[i + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
    sampled++;
  }
  let top = 0;
  for (const value of counts.values()) top = Math.max(top, value);
  return { width, height, colors: counts.size, dominantPct: +((100 * top) / sampled).toFixed(1) };
}

/**
 * The frame as 60x24 characters of luminance, printed to the terminal. This is not the evidence —
 * the PNG and the probe are — it is the check that the evidence has the shape of a window: a rail
 * down one side, a canvas, a strip.
 */
function preview(png) {
  const image = nativeImage.createFromBuffer(png);
  const { width, height } = image.getSize();
  const bmp = image.toBitmap();
  const ramp = ' .:-=+*#%@';
  const lines = [];
  for (let r = 0; r < 24; r++) {
    let line = '';
    for (let c = 0; c < 60; c++) {
      const x = Math.min(width - 1, Math.floor((c + 0.5) * (width / 60)));
      const y = Math.min(height - 1, Math.floor((r + 0.5) * (height / 24)));
      const i = (y * width + x) * 4;
      const lum = (bmp[i] * 0.11 + bmp[i + 1] * 0.59 + bmp[i + 2] * 0.3) / 255;
      line += ramp[Math.min(ramp.length - 1, Math.floor(lum * ramp.length))];
    }
    lines.push(line);
  }
  return lines.join('\n');
}

/** Click a selector if it is there, and say so if it is not: a missing control is a reading. */
async function click(webContents, selector) {
  const found = await webContents.executeJavaScript(
    `(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (e === null) return false; e.click(); return true; })()`,
  );
  if (!found) log(`no element for ${selector}`);
  return found;
}

/**
 * One scene, one window. The window is created with painting stopped, so nothing is rasterised
 * until the scene has finished moving; then painting starts and the first frame after it is the
 * one written.
 */
async function capture(name) {
  const scene = SCENES[name];
  if (scene === undefined) throw new Error(`unknown scene ${name}`);
  const [width, height] = scene.size;

  const window = new BrowserWindow({
    width,
    height,
    useContentSize: true,
    show: false,
    backgroundColor: '#07080A',
    webPreferences: { offscreen: true, backgroundThrottling: false, preload, sandbox: false, contextIsolation: true, nodeIntegration: false },
  });
  const webContents = window.webContents;
  webContents.setFrameRate(30);
  webContents.stopPainting();

  let paints = 0;
  let frame = null;
  webContents.on('paint', (_event, _dirty, image) => {
    paints++;
    frame = image.toPNG();
  });

  try {
    const params = [];
    if (scene.dataset !== undefined) params.push(`dataset=${path.resolve(scene.dataset)}`);
    /** A scene that photographs a fixture names it here, and the surface and probe both say so. */
    if (scene.deploy !== undefined) params.push(`deploy=${scene.deploy}`);
    /** A scene that names files the window reads passes them here, resolved from this checkout. */
    for (const [key, value] of Object.entries(scene.params ?? {})) params.push(`${key}=${value}`);
    if (scene.adopt !== true) params.push('adopt=none');
    const hash = params.join('&');
    await window.loadFile(indexFile, hash === '' ? {} : { hash });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await sleep(scene.settle ?? SETTLE_MS * 2);

    if (scene.zoom !== undefined) await webContents.setZoomFactor(scene.zoom);
    if (scene.station !== undefined) {
      await click(webContents, `[data-station="${scene.station}"]`);
      await sleep(SETTLE_MS);
    }
    if (scene.trainView !== undefined) {
      await click(webContents, `[data-train-view="${scene.trainView}"]`);
      await sleep(SETTLE_MS);
    }
    /** The presses a scene makes before the frame, in the order a person makes them. */
    for (const selector of scene.clicks ?? []) {
      await click(webContents, selector);
      await sleep(SETTLE_MS / 3);
    }
    /**
     * A scene whose content arrives over the bridge waits for it by selector rather than by clock: a
     * fixed sleep is how a frame gets written of a page that had not answered yet.
     */
    if (scene.waitFor !== undefined) {
      for (let waited = 0; waited < 15000; waited += 200) {
        const there = await webContents.executeJavaScript(
          `document.querySelector(${JSON.stringify(scene.waitFor)}) !== null`,
        );
        if (there) break;
        await sleep(200);
      }
    }
    /** A station taller than the window: the scene says which part of it the frame is of. */
    if (scene.scrollTo !== undefined) {
      const scrolled = await webContents.executeJavaScript(
        `(() => { const e = document.querySelector(${JSON.stringify(scene.scrollTo)}); if (e === null) return false; e.scrollIntoView({ block: 'center' }); return true; })()`,
      );
      if (!scrolled) log(`no element to scroll to: ${scene.scrollTo}`);
      await sleep(SETTLE_MS);
    }
    if (scene.settings === true) {
      await click(webContents, '[data-rail-settings]');
      await sleep(SETTLE_MS);
      /** The sheet is taller than the window, so the Updates section is brought into the frame. */
      const scrolled = await webContents.executeJavaScript(
        `(() => { const section = document.querySelector('[aria-label="Updates"]'); if (section === null) return false; section.scrollIntoView({ block: 'center' }); return true; })()`,
      );
      if (!scrolled) log('no Updates section in the settings sheet');
      await sleep(SETTLE_MS);
      /**
       * The row is about the update check, so the frame is taken after it has been asked: the
       * sentence the check produced is the thing a person would read, and a picture of a button
       * nobody pressed proves only that a button exists.
       */
      if (scene.checkUpdate === true) {
        await click(webContents, '[data-settings-check-update]');
        for (let waited = 0; waited < 8000; waited += 250) {
          const answered = await webContents.executeJavaScript(
            `document.querySelector('[data-settings-update-status]') !== null || document.querySelector('[data-settings-update-unavailable]') !== null`,
          );
          if (answered) break;
          await sleep(250);
        }
        await sleep(SETTLE_MS);
      }
    }
    await sleep(SETTLE_MS);

    webContents.startPainting();
    for (let waited = 0; frame === null && waited < 5000; waited += 100) await sleep(100);
    if (frame === null) throw new Error(`scene ${name}: the window painted nothing after painting started`);
    /** Let the first frame settle into the composed one before the probe and the picture are taken. */
    await sleep(SETTLE_MS);

    const probe = await webContents.executeJavaScript(readProbe(scene.rows, scene.heading, scene.panel));
    const png = frame;
    const image = nativeImage.createFromBuffer(png);
    const stats = frameStats(image);
    log(
      `${name}: ${stats.width}x${stats.height}, ${stats.colors} colours, ${stats.dominantPct}% dominant, ` +
        `sha=${sha(png).slice(0, 12)}, station=${String(probe.station)}, rows=${probe.rows}, text=${probe.textLength}, paints=${paints}`,
    );
    log(`\n${preview(png)}\n`);

    /**
     * A frame that is one colour is the failure this harness exists for: it is what a stale or
     * absent compositor hands back, and written to disk it looks exactly like a screenshot.
     */
    if (stats.colors < 64 || stats.dominantPct > 98.5) {
      throw new Error(
        `scene ${name}: the frame carries ${stats.colors} colours with ${stats.dominantPct}% of them the same pixel, ` +
          'so it is not a rendered surface and will not be written',
      );
    }
    if (probe.textLength < 200) {
      throw new Error(`scene ${name}: the page read back ${probe.textLength} characters, so there is no surface in the frame`);
    }
    /**
     * A scene promises what its frame is of. An ordinary station must have drawn its rows; a scene
     * that photographs a refusal must have drawn the refusal, and the file it names is how that is
     * checked rather than assumed.
     */
    if (scene.errorState === true ? probe.errorFile === null : probe.rows === 0) {
      throw new Error(`scene ${name}: the page read back ${probe.rows} rows and error file ${String(probe.errorFile)}, which is not the surface this scene claims`);
    }

    const file = path.join(outputDir, `${name}.png`);
    const probeFile = path.join(outputDir, `${name}.probe.txt`);
    await writeFile(file, png);
    const lines = [
      `scene: ${name}`,
      `image: ${path.relative(process.cwd(), file)}`,
      `pixels: ${stats.width}x${stats.height}`,
      `sha256: ${sha(png)}`,
      `frame: ${stats.colors} distinct colours, ${stats.dominantPct}% dominant`,
      `taken: ${new Date().toISOString()}`,
      '',
      `title: ${String(probe.title)}`,
      `station: ${String(probe.station)}`,
      `surface-state: ${String(probe.surfaceState)}`,
      `heading: ${String(probe.heading)}`,
      `subheading: ${String(probe.subheading)}`,
      `rows: ${probe.rows}`,
      `dataset id: ${String(probe.datasetId)}`,
      `error file: ${String(probe.errorFile)}`,
      `error sentence: ${String(probe.errorSentence)}`,
      `text length: ${probe.textLength}`,
      `adopt: ${String(probe.adopt)}`,
      `deploy-state: ${String(probe.deployState)}`,
      `deploy source: ${String(probe.deploySource)}`,
      `deploy halt label: ${String(probe.deployHalt)}`,
      `deploy dry run: ${String(probe.deployDryRun)}`,
      `deploy fixture note: ${String(probe.deployFixtureNote)}`,
      `deploy halt in view: ${String(probe.deployHaltInView)}`,
      `arm refusal: ${String(probe.armRefusal)} — ${String(probe.armRefusalSentence)}`,
      `checklist ready: ${String(probe.checklistReady)}`,
      `settings dialog: ${String(probe.settingsDialog)}`,
      `updates section: ${String(probe.updatesSection)}`,
      `update check: ${String(probe.updateCheck)}`,
      `update status: ${String(probe.updateStatus)}`,
      `update sentence: ${String(probe.updateSentence)}`,
      `panel in view: ${String(probe.panelInView)}`,
      `cross-sim label: ${String(probe.crossSimLabel)}`,
      `cross-sim coming soon: ${String(probe.crossSimComingSoon)}`,
      `cross-sim refusal: ${String(probe.crossSimRefusal)}`,
      `attribution state: ${String(probe.attributionState)}`,
      `attribution marker: ${String(probe.attributionMarker)}`,
      `attribution causes: ${probe.attributionCauses}`,
      `attribution lead: ${String(probe.attributionLead)}`,
      `attribution verdict: ${String(probe.attributionVerdict)}`,
      `physical state: ${String(probe.physicalState)}`,
      `physical rows: ${probe.physicalRows}`,
      `physical file: ${String(probe.physicalFile)}`,
      `physical assumption: ${String(probe.physicalAssumption)}`,
      `horizontal overflow: ${probe.overflowX}px`,
      '',
    ];
    await writeFile(probeFile, lines.join('\n'));
    return { scene: name, file: path.relative(process.cwd(), file), probe: path.relative(process.cwd(), probeFile), sha256: sha(png), ...stats };
  } finally {
    await window.destroy();
  }
}

await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  const written = [];
  try {
    await mkdir(outputDir, { recursive: true });
    const wanted = process.argv.length > 3 ? process.argv.slice(3) : Object.keys(SCENES);
    for (const name of wanted) {
      const result = await capture(name);
      /**
       * The guard the last lane did not have: two scenes that produced the same bytes did not
       * produce two frames. A harness that writes both and reports success hands back an hour-old
       * picture that looks like the thing working.
       */
      const sameAs = written.find((entry) => entry.sha256 === result.sha256);
      if (sameAs !== undefined) {
        throw new Error(`scene ${name} produced the same bytes as ${sameAs.scene}: the frame did not change, so neither is evidence`);
      }
      written.push(result);
    }
    console.log(JSON.stringify({ written }, null, 2));
    await rm(USER_DATA, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
    app.exit(0);
  } catch (error) {
    console.error(`capture-surface: failed: ${String(error?.stack ?? error)}`);
    await rm(USER_DATA, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
    app.exit(1);
  }
});
