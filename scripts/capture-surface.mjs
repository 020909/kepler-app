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
 *
 * The kit is taken a different way, because it is a page and not a station — see the tiling and focus
 * sections below. The whole of the owner's item 12 is one command per side of a pair:
 *
 *   npx electron scripts/capture-surface.mjs --tag before     # tiles + focus, into gallery/before/
 *   npx electron scripts/capture-surface.mjs --tag after      # the same scenes into gallery/after/,
 *                                                             # and pair.txt when before/ exists
 *   npx electron scripts/capture-surface.mjs --tiles --exact  # the negative control: plain steps
 */
import { app, BrowserWindow, nativeImage, session } from 'electron';
/** Deck-quality frames: KEPLER_CAPTURE_SCALE=2 draws every scene at twice the pixels, same layout. */
const CAPTURE_SCALE = Number(process.env.KEPLER_CAPTURE_SCALE ?? '1') || 1;
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * A private profile per run: sharing the default one is how a harness collides with somebody
 * else's Electron on the same laptop.
 */
const USER_DATA = path.join(os.tmpdir(), `kepler-capture-surface-${process.pid}`);
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
/**
 * The application must not open a window of its own, and this harness is not allowed to be the
 * thing that put one on the owner's screen.
 *
 * Importing `out/main/index.js` boots the real application, and its boot ends by creating a window
 * and calling `window.show()` on `ready-to-show` unless it was told this launch is automated
 * (`src/main/index.ts`). So a capture run that imported it plainly opened a full 1440x900 Kepler
 * window per scene, on his screen, while the frame it wrote came from its own offscreen window —
 * the pictures were right and a window appeared anyway. Both switches are set before the import:
 * `KEPLER_IPC_ONLY` stops the boot before it makes a window at all, and `KEPLER_HIDDEN` is the
 * guard the other harnesses use so that any window this process ever did create stays off screen.
 * `noWindowOnScreen` below checks both rather than trusting them.
 */
process.env['KEPLER_HIDDEN'] = '1';
process.env['KEPLER_IPC_ONLY'] = '1';
// K30: the simulated robot runs on the repository's .venv when it has one, so Record's connected
// state can be photographed on a machine with no arm.
if (process.env['KEPLER_RIG_PYTHON'] === undefined && existsSync(path.resolve('.venv/bin/python'))) {
  process.env['KEPLER_RIG_PYTHON'] = path.resolve('.venv/bin/python');
}
app.disableHardwareAcceleration();
/** One CSS pixel is one PNG pixel, so 1280x800 means 1280x800 and not the Retina double. */
app.commandLine.appendSwitch('force-device-scale-factor', '1');

const SETTLE_MS = 700;
/** Injected into every scene when set: the diagnostic hook described at the insert. */
const extraCss = process.env['KEPLER_CAPTURE_EXTRA_CSS'] ?? null;
/** A mode (`--icons`, `--crop`, `--compare`) names its folder after its own flag. */
const outputDir = path.resolve(process.argv[2]?.startsWith('--') === true ? (process.argv[3] ?? 'docs/captures') : (process.argv[2] ?? 'docs/captures'));
/** Where the pass's comparable lines go; `KEPLER_CAPTURE_MANIFEST` names another file for a second run. */
const manifestFile = path.resolve(process.env['KEPLER_CAPTURE_MANIFEST'] ?? path.join(outputDir, 'manifest.txt'));
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const preload = path.resolve(import.meta.dirname, '../out/preload/index.js');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The scenes: what to open, what to click, and the selector whose row count makes the frame
 * checkable. `zoom` is a claim about the frame as much as `size` is, so a 200% scene is its own
 * size rather than a later rendering of the same one.
 *
 * A scene may also carry `subject` (the thing the frame is a picture of), `expect` (probe field →
 * the value the page must read), `waitUntil` (a predicate for a frame taken mid-work) and `css`
 * (a token set to another value, to audit the drawing at that value).
 */
/** The rail mounts nine stations: eight plus Home, which is the loop that composes the others. */
const STATION_IDS = ['loop', 'project', 'code', 'record', 'train', 'data', 'visualise', 'replay', 'evaluate'];

/** Each station's own subject, so a frame is checked against what that station is for. */
const STATION_SUBJECT = {
  loop: '[data-loop-chip]',
  project: '[data-project-view]',
  code: '[data-code-view]',
  record: '[data-rig-cell]',
  train: '[data-fit-row]',
  data: '[data-way]',
  visualise: '[data-episode-open]',
  replay: '[data-compare-open]',
  evaluate: '[data-evaluate-open]',
};

/**
 * K16.21: every station, at the two sizes the product has to hold up in. A scene per station per
 * size, one fresh window each, and the probe has to agree that the station in the frame is the
 * station the scene is named for — a missing station would otherwise pass as a picture of the shell.
 */
const STATION_SCENES = Object.fromEntries(
  STATION_IDS.flatMap((id) =>
    [
      ['1280x800', 1280, 800],
      ['1440x900', 1440, 900],
    ].map(([label, width, height]) => [
      `station-${id}-${label}`,
      {
        size: [width, height],
        station: id,
        rows: '.rail-station[data-station]',
        subject: STATION_SUBJECT[id],
        expect: { station: id },
        settle: 1800,
      },
    ]),
  ),
);

/**
 * The kit, from the gallery route.
 *
 * K21.14 asks for the gallery captured with a probe that lists every component drawn. Six frames:
 * the two themes at each of the two sizes the product has to hold up in, and one lower half per
 * theme — 20 primitives and their states do not fit in 900 pixels, and a frame that claimed to be the
 * whole page would be a frame that lies. The probe reads the gallery's own manifest out of the DOM
 * and fails the run when a component or a state the inventory names is not in the frame.
 */
const GALLERY_SCENES = Object.fromEntries(
  [
    ['gallery-1440x900-dark', 1440, 900, 'dark', null],
    ['gallery-1440x900-light', 1440, 900, 'light', null],
    ['gallery-1440x900-dark-lower', 1440, 900, 'dark', 'table'],
    ['gallery-1440x900-light-lower', 1440, 900, 'light', 'table'],
    ['gallery-1280x800-dark', 1280, 800, 'dark', null],
    ['gallery-1280x800-light', 1280, 800, 'light', null],
  ].map(([label, width, height, theme, anchor]) => [
    label,
    {
      size: [width, height],
      params: anchor === null ? { gallery: theme } : { gallery: theme, anchor },
      rows: '[data-kit-specimen]',
      expect: { galleryTheme: theme, galleryMissing: '0', galleryComponents: '20' },
      settle: 1200,
      loadSettle: 1400,
    },
  ]),
);

/**
 * Beta checklist (5 Dec 2026): every station at both sizes in dark and light, empty, and the full
 * states on real public datasets (downloaded to ~/Desktop/kepler-refs/beta-data; see
 * docs/beta/datasets.md). `--beta` takes them all.
 */
const BETA_DATA = path.join(os.homedir(), 'Desktop/kepler-refs/beta-data');
const BETA_SIZES = [['1280x800', 1280, 800], ['1440x900', 1440, 900]];
const BETA_THEMES = ['dark', 'light'];
const BETA_FULL = {
  'data-mcap': { station: 'data', dataset: path.join(BETA_DATA, 'mcap-r2b-robotarm'), clicks: ['wait:2500'], settle: 3000 },
  'data-rlds': { station: 'data', dataset: path.join(BETA_DATA, 'droid_100'), clicks: ['wait:3000'], settle: 3000 },
  'data-zarr': { station: 'data', dataset: path.join(BETA_DATA, 'zarr/pusht/pusht_cchi_v7_replay.zarr'), clicks: ['wait:2500'], settle: 3000 },
  'visualise-mcap': { station: 'visualise', dataset: path.join(BETA_DATA, 'mcap-r2b-robotarm'), settle: 7000 },
  'visualise-hdf5': { station: 'visualise', dataset: path.join(BETA_DATA, 'aloha-hdf5'), settle: 6000 },
  'visualise-v3': { station: 'visualise', dataset: path.join(BETA_DATA, 'lerobot-v3-pusht'), settle: 6000 },
  'evaluate-result': { station: 'evaluate', modelTests: 'result', settle: 4000 },
  'train-project': { station: 'train', params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') }, settle: 2500 },
  'settings': { station: 'loop', clicks: ['[data-rail-settings]'], settle: 1500 },
  'agent': { station: 'loop', clicks: ['[data-rail-agent]'], settle: 1800 },
};
/** Launch: Home for three answers to "What do you work with?", and first launch asking it. */
const LAUNCH_SCENES = {
  'launch-home-ros2-isaac-1280x800': { size: [1280, 800], station: 'loop', storage: { 'kepler:stacks': '["ros2","isaac"]' }, rows: '.rail-station[data-station]', settle: 1800 },
  'launch-home-datasets-1440x900': { size: [1440, 900], station: 'loop', storage: { 'kepler:stacks': '["robomimic","diffusion","rlds"]' }, rows: '.rail-station[data-station]', settle: 1800 },
  'launch-home-lerobot-1280x800-light': { size: [1280, 800], station: 'loop', theme: 'light', storage: { 'kepler:stacks': '["lerobot","openpi"]' }, rows: '.rail-station[data-station]', settle: 1800 },
  'launch-flag-open-1280x800': { size: [1280, 800], station: 'data', dataset: path.resolve('examples/datasets/ros2-arm-takes'), clicks: ['wait:3300', '[data-quality-open="2"]', 'wait:4000'], rows: '.rail-station[data-station]', settle: 3000 },
  'launch-flag-list-1280x800': { size: [1280, 800], station: 'data', dataset: path.resolve('examples/datasets/ros2-arm-takes'), clicks: ['wait:3300'], rows: '.rail-station[data-station]', settle: 2500 },
  'launch-wall-1440x900': { size: [1440, 900], station: 'evaluate', modelTests: 'none', clicks: ['wait:2500', 'li:nth-of-type(2) > .model-test-row[data-model-test-run-row]', 'wait:500'], rows: '.rail-station[data-station]', settle: 6000 },
  'launch-watch-chart-1440x900': { size: [1440, 900], station: 'train', params: { watch: 'demo', project: path.resolve('fixtures/demo') }, rows: '.rail-station[data-station]', settle: 2500 },
  /**
   * The real thing, not the fixture: the finished Kaggle fine-tune is imported from its own folder
   * through the same bridge the Import results button calls, and its sweep is drawn from the rows.
   */
  'launch-watch-real-1440x900': {
    size: [1440, 900],
    station: 'evaluate',
    modelTests: 'none',
    importRun: path.join(os.homedir(), 'Desktop/kepler-refs/model-tests/kepler-mt-20261205-191758-d7a171'),
    waitFor: '[data-model-test-sweep]',
    rows: '.rail-station[data-station]',
    settle: 6000,
  },
  'launch-card-1280x800': { size: [1280, 800], station: 'evaluate', modelTests: 'none', clicks: ['wait:2500', '[data-model-test-card]', 'wait:6000'], rows: '.rail-station[data-station]', settle: 1500 },
  'launch-card-compare-1280x800': { size: [1280, 800], station: 'evaluate', modelTests: 'none', clicks: ['wait:2500', 'li:nth-of-type(2) > .model-test-row[data-model-test-run-row]', 'wait:3000', '[data-model-test-card]', 'wait:6000'], rows: '.rail-station[data-station]', settle: 1500 },
  'launch-first-launch-1280x800': { size: [1280, 800], rows: '[data-adopt] li', heading: '.adopt-title', adopt: true, settle: 4000 },
};

const BETA_SCENES = Object.fromEntries([
  ...STATION_IDS.flatMap((id) => BETA_SIZES.flatMap(([label, width, height]) => BETA_THEMES.map((theme) => [
    `beta-${id}-empty-${label}-${theme}`,
    { size: [width, height], station: id, theme, rows: '.rail-station[data-station]', expect: { station: id }, settle: 1800, ...(id === 'evaluate' ? { modelTests: 'none' } : {}) },
  ]))),
  ...Object.entries(BETA_FULL).flatMap(([key, scene]) => BETA_SIZES.flatMap(([label, width, height]) => BETA_THEMES.map((theme) => [
    `beta-${key}-full-${label}-${theme}`,
    { size: [width, height], theme, rows: '.rail-station[data-station]', ...scene },
  ]))),
]);

/**
 * Final SOTA pass: the surfaces this pass added, photographed where they are populated.
 *
 * Quality carries a 0–100 score and its breakdown, Inspect is opened from a Data row, and the model
 * row asks the local Ollama what it has. Four frames each (two sizes, both themes) with a probe, so a
 * claim about a new surface is a picture and a reading of the same moment rather than a promise.
 */
const V3_PUSHT = path.join(os.homedir(), 'Desktop/kepler-refs/beta-data/lerobot-v3-pusht');
const FINAL_SCENES = Object.fromEntries(
  [
    ['quality', { station: 'data', dataset: V3_PUSHT, clicks: ['wait:4500'], settle: 3000, subject: '[data-quality-score]' }],
    ['inspect', { station: 'data', dataset: V3_PUSHT, clicks: ['wait:4500', '[data-inspect-open-episode="0"]', 'wait:2500'], settle: 4500, subject: '[data-inspect-episode]' }],
    [
      'ollama',
      {
        station: 'loop',
        clicks: ['[data-rail-settings]', 'wait:900', '[data-settings-goto="settings-model"]', 'wait:900', '[data-ollama-check]', 'wait:1800'],
        scrollTo: '[data-ollama-state]',
        settle: 2000,
        subject: '[data-ollama-state]',
      },
    ],
  ].flatMap(([key, scene]) =>
    BETA_SIZES.flatMap(([label, width, height]) =>
      BETA_THEMES.map((theme) => [`final-${key}-${label}-${theme}`, { size: [width, height], theme, rows: '.rail-station[data-station]', ...scene }]),
    ),
  ),
);

/**
 * Stranger-ready pass: the surfaces this pass rebuilt or populated, at both sizes and both themes.
 * Inspect is opened from a Data row on the shipped PushT sample, the nearest replay runs on the same
 * folder, Data shows the audit and Surgery plan, Evaluate shows the paired export, first launch shows
 * the sample, and Home shows the Isaac stand-in chips.
 */
const STRANGER_SCENES = Object.fromEntries(
  [
    ['inspect', { station: 'data', dataset: path.resolve('examples/datasets/sample-pusht'), clicks: ['wait:5000', '[data-inspect-open-episode="5"]', 'wait:7000'], settle: 4000, subject: '[data-inspect-media]' }],
    ['replay', { station: 'data', dataset: path.resolve('examples/datasets/sample-pusht'), clicks: ['wait:5000', '[data-inspect-open-episode="5"]', 'wait:7000', '[data-nearest-run]', 'wait:9000'], settle: 4000, scrollTo: '[data-synced-replay]', scrollAlign: 'start', subject: '[data-synced-replay]' }],
    ['compare', { station: 'evaluate', modelTests: 'compare', clicks: ['wait:5000'], settle: 5000, subject: '[data-model-test-export-html]' }],
    ['compare-caveat', { station: 'evaluate', modelTests: 'none', clicks: ['wait:2500', 'li:nth-of-type(2) > .model-test-row[data-model-test-run-row]', 'wait:500'], waitFor: '[data-model-test-caveat]', settle: 5000, subject: '[data-model-test-caveat]' }],
    ['audit', { station: 'data', dataset: path.resolve('examples/datasets/sample-pusht'), clicks: ['wait:5000'], waitFor: '.data-audit-table', settle: 3000, scrollTo: '.data-audit-table', scrollAlign: 'start', subject: '.data-audit-table' }],
    ['lanes', { station: 'loop', clicks: ['wait:1800', '[data-loop-intent-option="ask"]', '[data-loop-lanes]'], typeInto: ['#loop-sentence', 'Compare the episode failures with the clean demonstrations', 'submit'], afterSubmit: 22000, waitFor: '[data-operation-lane="3"]', settle: 2500, subject: '[data-operation-lanes="4"]' }],
    ['badge-deploy', { station: 'train', trainView: 'deploy', params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') }, clicks: ['wait:3000'], waitFor: '.standin-badge', settle: 2500, subject: '.standin-badge' }],
    ['badge-record', { station: 'record', params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') }, clicks: ['[data-rig-connect]', 'wait:2000', '[data-rig-connect]', 'wait:2000'], waitFor: '[data-rig-equivalence]', settle: 2000, scrollTo: '.standin-badge', scrollOffset: 30, heading: '.record-layer .station-title', subject: '.standin-badge' }],
    ['badge-ssh', { station: 'evaluate', modelTests: 'none', clicks: ['wait:2500', '[data-model-test-open] > summary', 'wait:1600', '[data-model-test-model="lerobot/smolvla_libero"]', 'wait:3000', '[data-model-test-runner="ssh"]', 'wait:1200'], waitFor: '[data-standin-surface="ssh-slurm"]', settle: 2000, scrollTo: '.model-test-run', subject: '[data-standin-surface="ssh-slurm"]' }],
    ['badge-gr00t', { station: 'evaluate', modelTests: 'none', clicks: ['wait:2500', '[data-model-test-open] > summary', 'wait:1600'], waitFor: '[data-standin-surface="gr00t"]', settle: 1800, scrollTo: '[data-standin-surface="gr00t"]', subject: '[data-standin-surface="gr00t"]' }],
    ['badge-ros2', { station: 'loop', storage: { 'kepler:stacks': '["ros2"]' }, clicks: ['wait:1800'], waitFor: '[data-loop-chip="ros2-bringup"] .standin-badge', settle: 1800, scrollTo: '[data-loop-chip="ros2-bringup"]', scrollOffset: -40, subject: '[data-loop-chip="ros2-bringup"]' }],
    ['data', { station: 'data', dataset: path.resolve('examples/datasets/sample-pusht'), clicks: ['wait:8000', '[data-surgery-preview]', 'wait:3000'], settle: 3000, scrollTo: '[data-surgery-preview-plan]', subject: '[data-surgery-preview-plan]' }],
    ['start', { station: 'loop', adopt: true, clicks: ['wait:4500'], settle: 3000, subject: '[data-adopt-sample]' }],
    ['isaac', { station: 'loop', storage: { 'kepler:stacks': '["isaac"]' }, clicks: ['wait:1800'], settle: 2000, subject: '[data-loop-chip="isaac-newton"]' }],
  ].flatMap(([key, scene]) =>
    BETA_SIZES.flatMap(([label, width, height]) =>
      BETA_THEMES.map((theme) => [
        `stranger-${key}-${label}-${theme}`,
        {
          size: [width, height],
          theme,
          rows: '.rail-station[data-station]',
          ...scene,
          ...(key === 'replay' ? { scrollBottomSpace: 180, scrollTopPad: 0, spaceAfter: 260 } : {}),
        },
      ]),
    ),
  ),
);

/**
 * The 7 Dec 2026 overhaul: every surface it rebuilt, at both sizes and in both themes, plus the open
 * menus and popovers that used to draw transparent. `--overhaul` is not a flag; name the scenes, or
 * pass the prefix `ov-` through a shell glob of the manifest.
 */
const OV_SAMPLE = path.resolve('examples/datasets/ros2-arm-takes');
const OV_BASE = {
  home: { station: 'loop', settle: 1800 },
  code: { station: 'code', params: { project: path.resolve('fixtures/demo'), file: path.resolve('fixtures/demo/config/train_diffusion_unet_real_image_workspace.yaml') }, settle: 3500 },
  'code-empty': { station: 'code', settle: 1500 },
  'code-change': { station: 'code', params: { project: path.resolve('fixtures/demo') }, clicks: ['wait:2000', '[data-code-view="change"]', 'wait:900'], settle: 1500 },
  'code-change-empty': { station: 'code', clicks: ['wait:1500', '[data-code-view="change"]', 'wait:900'], settle: 1200 },
  'code-review': { station: 'code', params: { project: path.resolve('fixtures/demo') }, clicks: ['wait:2000', '[data-code-view="agent"]', 'wait:900'], settle: 1500 },
  'code-compose': { station: 'code', params: { project: path.resolve('fixtures/demo') }, clicks: ['wait:2000', '[data-code-view="change"]', 'wait:1200'], waitUntil: "(document.querySelector('.compose')?.scrollIntoView({ block: 'start' }), document.querySelector('.compose') !== null)", waitLimitMs: 4000, settle: 1000 },
  'model-pick': { station: 'loop', clicks: ['wait:1800', '[data-loop-intent-option="ask"]', 'wait:900', '[data-loop-model]', 'wait:1500'], settle: 900 },
  'start-hover': { station: 'loop', clicks: ['wait:800'], hover: '.rail-start-head', settle: 900 },
  'code-review-empty': { station: 'code', clicks: ['wait:1500', '[data-code-view="agent"]', 'wait:900'], settle: 1200 },
  data: { station: 'data', dataset: OV_SAMPLE, clicks: ['wait:3300'], settle: 2500 },
  'data-v3': { station: 'data', dataset: V3_PUSHT, clicks: ['wait:4500'], settle: 3000 },
  'data-sort': { station: 'data', dataset: OV_SAMPLE, clicks: ['wait:3300', '[data-data-sort]', 'wait:600'], waitUntil: "document.querySelector('[data-data-sort-option]') !== null", waitLimitMs: 4000, settle: 1200 },
  'data-more': { station: 'data', dataset: OV_SAMPLE, clicks: ['wait:3300', '[data-data-more]', 'wait:600'], waitUntil: "document.querySelector('[data-filter-skew]') !== null", waitLimitMs: 4000, settle: 1200 },
  'settings-appearance': { station: 'loop', clicks: ['[data-rail-settings]', 'wait:900'], settle: 1500 },
  'settings-models': { station: 'loop', clicks: ['[data-rail-settings]', 'wait:900', '[data-settings-goto="settings-model"]', 'wait:1600'], settle: 1500 },
  'settings-provider-open': { station: 'loop', clicks: ['[data-rail-settings]', 'wait:900', '[data-settings-goto="settings-model"]', 'wait:1600', '[data-provider-manual] > summary', 'wait:500', '[aria-label="Provider"]', 'wait:700'], settle: 1200 },
  'settings-cloud-open': { station: 'loop', clicks: ['[data-rail-settings]', 'wait:900', '[data-settings-goto="settings-model"]', 'wait:1600', '[data-provider-cloud] > summary', 'wait:500'], settle: 1200 },
  'start-open': { station: 'loop', clicks: ['wait:600', '.rail-start-head', 'wait:500'], settle: 900 },
  'settings-mcp': { station: 'loop', clicks: ['[data-rail-settings]', 'wait:900', '[data-settings-goto="settings-mcp"]', 'wait:1200'], settle: 1500 },
  'settings-profile': { station: 'loop', clicks: ['[data-rail-settings]', 'wait:900', '[data-settings-goto="settings-profile"]', 'wait:1200'], settle: 1500 },
  signin: { station: 'loop', clicks: ['wait:800', '[data-rail-account]', 'wait:1500'], settle: 1500 },
  more: { station: 'loop', clicks: ['wait:600', '[data-rail-more-toggle]', 'wait:500'], settle: 900 },
  palette: { station: 'loop', clicks: ['wait:600', '[data-strip-action="palette"]', 'wait:500'], settle: 900 },
  'ask-nomodel': { station: 'loop', clicks: ['wait:1800', '[data-loop-intent-option="ask"]'], typeInto: ['#loop-sentence', 'hey man whats up', 'submit'], afterSubmit: 3500, settle: 1500 },
  tour: { station: 'loop', storage: { 'kepler.tour': 'start' }, clicks: ['wait:2200'], settle: 1500 },
  // A real answer from the Ollama on this Mac: pick its first model from the setup card, then look away.
  'ask-ollama-away': { station: 'loop', clicks: ['wait:1800', '[data-loop-intent-option="ask"]'], typeInto: ['#loop-sentence', 'Write twelve numbered tips for collecting clean robot demonstrations.', 'submit'], afterSubmit: 2500, waitFor: '[data-model-setup-use]', then: ['[data-model-setup-use]', 'wait:2500', '[data-station="data"]', 'wait:1500'], settle: 600 },
  'ask-ollama-3s': { station: 'loop', clicks: ['wait:1800', '[data-loop-intent-option="ask"]'], typeInto: ['#loop-sentence', 'Write twelve numbered tips for collecting clean robot demonstrations.', 'submit'], afterSubmit: 2500, waitFor: '[data-model-setup-use]', then: ['[data-model-setup-use]', 'wait:700'], settle: 300 },
  'ask-ollama-done': { station: 'loop', clicks: ['wait:1800', '[data-loop-intent-option="ask"]'], typeInto: ['#loop-sentence', 'In one sentence, what is a robot policy?', 'submit'], afterSubmit: 2500, waitFor: '[data-model-setup-use]', then: ['[data-model-setup-use]', 'wait:25000'], settle: 800 },
  terms: { terms: true, adopt: true, heading: '#terms-title', settle: 1500 },
  'first-launch': { adopt: true, rows: '[data-signin-browser], [data-signin-email], [data-signin-local]', heading: '.adopt-welcome-title', settle: 4000 },
  'first-launch-stack': { adopt: true, clicks: ['wait:3000', '[data-signin-local]', 'wait:2500'], rows: '[data-adopt] li', heading: '.adopt-title', settle: 2500 },
  train: { station: 'train', settle: 1800 },
  evaluate: { station: 'evaluate', modelTests: 'none', settle: 2500 },
  project: { station: 'project', settle: 1800 },
  record: { station: 'record', settle: 1800 },
  visualise: { station: 'visualise', settle: 1800 },
  replay: { station: 'replay', settle: 1800 },
};
const OVERHAUL_SCENES = Object.fromEntries(
  Object.entries(OV_BASE).flatMap(([key, scene]) =>
    BETA_SIZES.flatMap(([label, width, height]) =>
      BETA_THEMES.map((theme) => [`ov-${key}-${label}-${theme}`, { size: [width, height], theme, rows: '.rail-station[data-station]', storage: { 'kepler.tour': 'done' }, ...scene }]),
    ),
  ),
);

const SCENES = {
  ...OVERHAUL_SCENES,
  ...STATION_SCENES,
  ...GALLERY_SCENES,
  ...BETA_SCENES,
  ...LAUNCH_SCENES,
  ...FINAL_SCENES,
  ...STRANGER_SCENES,
  /**
   * K31 Task 1.8: Test a model. The store is seeded per scene (`modelTests`) with stand-in run
   * folders (fixtures/model-test/standin-*, written by the job against the LeRobot stand-in with a
   * real small clip as every kept video), so the layout is real and the numbers are the stand-in's.
   */
  /** K31 (M2): Data with the real PushT dataset, ranked worst first, and Visualise with the recorded joints. */
  'm2-data-quality-1280x800': { size: [1280, 800], station: 'data', dataset: path.join(os.homedir(), 'Desktop/kepler-refs/datasets/lerobot-pusht'), clicks: ['wait:2500', '[data-filter-worst]'], rows: '.rail-station[data-station]', settle: 3000 },
  /** K31: a folder of ROS 2 / MCAP recordings opened in Data, ranked worst first. */
  'data-mcap-1280x800': { size: [1280, 800], station: 'data', dataset: path.resolve('fixtures/mcap/arm-takes'), clicks: ['wait:2500', '[data-filter-worst]'], rows: '.rail-station[data-station]', settle: 3000 },
  'm2-hub-import-1280x800': { size: [1280, 800], station: 'data', dataset: path.join(os.homedir(), 'Desktop/kepler-refs/datasets/lerobot-pusht'), clicks: ['[data-hub-import] > summary', 'wait:3000', '[data-hub-dataset]', 'wait:2500'], rows: '.rail-station[data-station]', settle: 2500 },
  /** K31: a ROS 2 recording's camera frame beside its joint plot. */
  'mcap-camera-1280x800': { size: [1280, 800], station: 'visualise', dataset: path.resolve('fixtures/mcap/camera'), rows: '.rail-station[data-station]', settle: 5000 },
  /** K31: the Home example's ROS 2 takes, with their drawn camera beside the joints. */
  /** K31: a LeRobot v2.1 dataset: episodes, plot and its per-episode video. */
  'lerobot-v21-1280x800': { size: [1280, 800], station: 'visualise', dataset: path.resolve('fixtures/lerobot-v21'), rows: '.rail-station[data-station]', settle: 6000 },
  'ros2-example-camera-1280x800': { size: [1280, 800], station: 'visualise', dataset: path.resolve('examples/datasets/ros2-arm-takes'), rows: '.rail-station[data-station]', settle: 6000 },
  /** K31: a robomimic HDF5 camera frame beside its joints. */
  'hdf5-camera-1280x800': { size: [1280, 800], station: 'visualise', dataset: path.resolve('fixtures/camera-arrays/robomimic.hdf5'), rows: '.rail-station[data-station]', settle: 5000 },
  'm2-visualise-plot-1280x800': { size: [1280, 800], station: 'visualise', dataset: path.join(os.homedir(), 'Desktop/kepler-refs/datasets/lerobot-pusht'), rows: '.rail-station[data-station]', settle: 5000 },
  'model-test-sheet-1280x800': { size: [1280, 800], station: 'evaluate', modelTests: 'none', clicks: ['[data-model-test-open] > summary'], rows: '.rail-station[data-station]', settle: 6000 },
  'model-test-pick-1280x800': { size: [1280, 800], station: 'evaluate', modelTests: 'none', clicks: ['[data-model-test-open] > summary', 'wait:3000', '[data-model-test-model="lerobot/smolvla_libero"]'], rows: '.rail-station[data-station]', settle: 9000 },
  'model-test-result-1280x800': { size: [1280, 800], station: 'evaluate', modelTests: 'result', rows: '.rail-station[data-station]', settle: 4000 },
  'model-test-result-light-1280x800': { size: [1280, 800], station: 'evaluate', modelTests: 'result', theme: 'light', rows: '.rail-station[data-station]', settle: 4000 },
  'model-test-compare-1280x800': { size: [1280, 800], station: 'evaluate', modelTests: 'compare', rows: '.rail-station[data-station]', settle: 4000 },
  'model-test-running-1280x800': { size: [1280, 800], station: 'evaluate', modelTests: 'running', rows: '.rail-station[data-station]', settle: 3000 },
  /** K31 (DX-D3): no tests of one's own yet, so Evaluate shows the shipped real run. */
  'model-test-example-1280x800': { size: [1280, 800], station: 'evaluate', modelTests: 'none', rows: '.rail-station[data-station]', settle: 5000 },
  /** K31: the Real robot sheet with three starts scored, the live interval beside Save. */
  'real-trials-sheet-1280x800': {
    size: [1280, 800],
    station: 'evaluate',
    modelTests: 'result',
    clicks: ['[data-real-trials] > summary', 'wait:500', 'button[title="Success (S)"]', 'button[title="Success (S)"]', 'button[title="Fail (F)"]'],
    rows: '.rail-station[data-station]',
    settle: 4000,
  },
  /** K31: Compare with… open on a finished result. */
  'compare-pick-1280x800': { size: [1280, 800], station: 'evaluate', modelTests: 'result', clicks: ['[data-model-test-compare-pick] > summary'], rows: '.rail-station[data-station]', settle: 4000 },
  'model-test-refused-1280x800': { size: [1280, 800], station: 'evaluate', modelTests: 'refused', rows: '.rail-station[data-station]', settle: 3000 },
  /** A failed remote run: the row that used to be a dead end now carries "Try again". */
  'model-test-retry-1280x800': { size: [1280, 800], station: 'evaluate', modelTests: 'failed', rows: '[data-model-test-retry]', settle: 4000 },
  /**
   * The shell at 200%, which is the width question the zoom asks. The shell at 1280 and 1440 is
   * `station-loop-1280x800` and `station-loop-1440x900`: Home is the station the window opens on, so
   * a separate scene for the same view would be one picture under two names.
   */
  /** project with the demo project and its record open, for the K25 eye pass. */
  'demo-project-1280x800': {
    size: [1280, 800],
    station: 'project',
    params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') },
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  /** evaluate with the demo project and its record open, for the K25 eye pass. */
  'demo-evaluate-1280x800': {
    size: [1280, 800],
    station: 'evaluate',
    params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') },
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  /** replay with the demo project and its record open, for the K25 eye pass. */
  'demo-replay-1280x800': {
    size: [1280, 800],
    station: 'replay',
    params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') },
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  /** visualise with the demo project and its record open, for the K25 eye pass. */
  'demo-visualise-1280x800': {
    size: [1280, 800],
    station: 'visualise',
    params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') },
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  /** record with the demo project and its record open, for the K25 eye pass. */
  'demo-record-1280x800': {
    size: [1280, 800],
    station: 'record',
    params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') },
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  /** loop with the demo project and its record open, for the K25 eye pass. */
  'demo-loop-1280x800': {
    size: [1280, 800],
    station: 'loop',
    params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') },
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  /** K30: a question asked in Ask mode, answered in Home's thread (Antigravity's thread values). */
  'ask-thread-1280x800': {
    size: [1280, 800],
    station: 'loop',
    params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') },
    rows: '.rail-station[data-station]',
    clicks: ['[data-loop-intent-option="ask"]'],
    typeInto: ['#loop-sentence', 'What makes a robot training dataset good?', 'submit'],
    afterSubmit: 6000,
    settle: 2000,
  },
  /** K30: Record after Connect robot, with the simulated rig standing in for an arm. */
  'record-connected-1280x800': {
    size: [1280, 800],
    station: 'record',
    params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') },
    rows: '.rail-station[data-station]',
    clicks: ['[data-rig-connect]'],
    waitFor: ".rig-board[data-connected='yes']",
    settle: 2000,
  },
  /** K30: `/` typed into Home's composer opens the skill menu. */
  'slash-skills-1280x800': {
    size: [1280, 800],
    station: 'loop',
    params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') },
    rows: '.rail-station[data-station]',
    typeInto: ['#loop-sentence', '/'],
    settle: 3000,
  },
  /** train with the demo project and its record open, for the K25 eye pass. */
  'demo-train-1280x800': {
    size: [1280, 800],
    station: 'train',
    params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') },
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  /** K31: Train's Watch a run sheet open, with the framework presets. */
  'watch-sheet-1280x800': {
    size: [1280, 800],
    station: 'train',
    params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') },
    clicks: ['[data-watch] > summary'],
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  /** The hover hint over Train's shortened run folder. */
  'hint-train-1280x800': {
    size: [1280, 800],
    station: 'train',
    params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') },
    hover: '.runbar-cwd [title], .runbar-cwd[title]',
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  /** Replay with a pair: a capture-only copy of the demo with a second evaluation on the same seeds. */
  'pair-replay-1440x900': {
    size: [1440, 900],
    station: 'replay',
    params: { project: path.join(os.homedir(), 'Desktop/kepler-refs/replay-pair'), fossils: path.join(os.homedir(), 'Desktop/kepler-refs/replay-pair') },
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  'light-demo-train-1280x800': {
    size: [1280, 800],
    station: 'train',
    theme: 'light',
    params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') },
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  'light-demo-code-1280x800': {
    size: [1280, 800],
    station: 'code',
    theme: 'light',
    params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') },
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  'light-demo-replay-1280x800': {
    size: [1280, 800],
    station: 'replay',
    theme: 'light',
    params: { project: path.join(os.homedir(), 'Desktop/kepler-refs/replay-pair'), fossils: path.join(os.homedir(), 'Desktop/kepler-refs/replay-pair') },
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  'light-demo-loop-1280x800': {
    size: [1280, 800],
    station: 'loop',
    theme: 'light',
    params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') },
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  /** The command palette, opened by its key, over Home. */
  'palette-1280x800': { size: [1280, 800], station: 'loop', params: { fossils: path.resolve('fixtures/demo') }, keys: ['Meta+K'], rows: '.rail-station[data-station]', settle: 2000 },
  /** The actions over the open folder, on ⌘⇧K; ⌘K is the palette above. */
  'actions-1280x800': { size: [1280, 800], station: 'loop', params: { fossils: path.resolve('fixtures/demo') }, keys: ['Meta+Shift+K'], rows: '.rail-station[data-station]', settle: 2000 },
  /** Settings, opened from the rail. */
  'settings-1280x800': { size: [1280, 800], station: 'loop', clicks: ['[data-rail-settings]'], rows: '.rail-station[data-station]', settle: 1500 },
  'light-loop-1280x800': { size: [1280, 800], station: 'loop', theme: 'light', rows: '.rail-station[data-station]', settle: 1800 },
  'light-data-1280x800': { size: [1280, 800], station: 'data', theme: 'light', rows: '.rail-station[data-station]', settle: 1800 },
  'light-code-1280x800': {
    size: [1280, 800],
    station: 'code',
    theme: 'light',
    params: { project: path.resolve('fixtures/demo'), file: path.resolve('fixtures/demo/source/train_diffusion_unet_image_workspace.py') },
    rows: '[data-workbench]',
    settle: 2500,
  },
  /** visualise with the real PushT dataset (206 episodes) from the conformance cache. */
  'pusht-visualise-1440x900': { size: [1440, 900], station: 'visualise', dataset: path.join(os.homedir(), 'Desktop/kepler-refs/datasets/lerobot-pusht'), rows: '.rail-station[data-station]', settle: 4000 },
  /** data with the real PushT dataset (206 episodes) from the conformance cache. */
  'pusht-data-1440x900': { size: [1440, 900], station: 'data', dataset: path.join(os.homedir(), 'Desktop/kepler-refs/datasets/lerobot-pusht'), rows: '.rail-station[data-station]', settle: 4000 },
  /** The same plot on the light theme: the neutral ramp and the labels were chosen on dark. */
  'light-pusht-visualise-1440x900': {
    size: [1440, 900],
    station: 'visualise',
    theme: 'light',
    dataset: path.join(os.homedir(), 'Desktop/kepler-refs/datasets/lerobot-pusht'),
    rows: '.rail-station[data-station]',
    settle: 4000,
  },
  /** The distributions, which sit below the episode list; the frame above never reaches them. */
  'pusht-data-stats-1440x900': {
    size: [1440, 900],
    station: 'data',
    dataset: path.join(os.homedir(), 'Desktop/kepler-refs/datasets/lerobot-pusht'),
    rows: '[data-histogram]',
    scrollTo: '[data-histogram]',
    settle: 5000,
  },
  /**
   * The distributions under the light theme, which the first visual pass left uncaptured. Taller
   * than 900 because the section is the last thing on a station whose table fills a 900-pixel
   * frame: at 900 the bars were cut by the window's edge, and a cut chart is not a picture of one.
   */
  'light-pusht-data-stats-1440x1200': {
    size: [1440, 1200],
    station: 'data',
    theme: 'light',
    dataset: path.join(os.homedir(), 'Desktop/kepler-refs/datasets/lerobot-pusht'),
    clicks: ['wait:2500'],
    waitFor: '[data-histogram]',
    rows: '[data-histogram]',
    scrollTo: '[data-histogram]',
    settle: 5000,
  },
  /** The recording transport (play, step, time) under the light theme, on a ROS 2 recording. */
  'light-ros2-transport-1440x900': {
    size: [1440, 900],
    station: 'visualise',
    theme: 'light',
    dataset: path.resolve('examples/datasets/ros2-arm-takes'),
    waitFor: '[data-recording-frame]',
    rows: '[data-recording-frame]',
    settle: 6000,
  },
  /** evaluate with the real PushT dataset (206 episodes) from the conformance cache. */
  'pusht-evaluate-1440x900': { size: [1440, 900], station: 'evaluate', dataset: path.join(os.homedir(), 'Desktop/kepler-refs/datasets/lerobot-pusht'), rows: '.rail-station[data-station]', settle: 4000 },
  /** replay with the real PushT dataset (206 episodes) from the conformance cache. */
  'pusht-replay-1440x900': { size: [1440, 900], station: 'replay', dataset: path.join(os.homedir(), 'Desktop/kepler-refs/datasets/lerobot-pusht'), rows: '.rail-station[data-station]', settle: 4000 },
  /** Evaluate with the honest A/B fixture loaded as the project's comparison.json. */
  'ab-evaluate-1440x900': {
    size: [1440, 900],
    station: 'evaluate',
    params: { project: path.join(os.homedir(), 'Desktop/kepler-refs/datasets/ab-project') },
    clicks: ['[data-empty-action]'],
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  'light-ab-evaluate-1280x800': {
    size: [1280, 800],
    station: 'evaluate',
    theme: 'light',
    params: { project: path.join(os.homedir(), 'Desktop/kepler-refs/datasets/ab-project') },
    clicks: ['[data-empty-action]'],
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  'light-settings-1280x800': { size: [1280, 800], station: 'loop', theme: 'light', clicks: ['[data-rail-settings]'], rows: '.rail-station[data-station]', settle: 1500 },
  'demo-train-lower-1440x900': {
    size: [1440, 900],
    station: 'train',
    params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') },
    scrollTo: '.fit',
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  'demo-project-lower-1440x900': {
    size: [1440, 900],
    station: 'project',
    params: { project: path.resolve('fixtures/demo'), fossils: path.resolve('fixtures/demo') },
    scrollTo: '.project-rescan',
    rows: '.rail-station[data-station]',
    settle: 3000,
  },
  /** Code with a real project open: the tree, a file in the editor, and the bindings beside it. */
  'code-project-1280x800': {
    size: [1280, 800],
    station: 'code',
    params: { project: path.resolve('fixtures/demo'), file: path.resolve('fixtures/demo/source/train_diffusion_unet_image_workspace.py') },
    rows: '[data-workbench]',
    settle: 2500,
  },
  'code-project-1440x900': {
    size: [1440, 900],
    station: 'code',
    params: { project: path.resolve('fixtures/demo'), file: path.resolve('fixtures/demo/source/train_diffusion_unet_image_workspace.py') },
    rows: '[data-workbench]',
    settle: 2500,
  },
  'code-change-1440x900': {
    size: [1440, 900],
    station: 'code',
    params: { project: path.resolve('fixtures/demo') },
    clicks: ['[data-code-view="change"]'],
    rows: '[data-code-view-body]',
    settle: 3000,
  },
  'shell-200pct': { size: [1280, 800], zoom: 2, station: 'loop', rows: '.rail-station[data-station]', expect: { station: 'loop' } },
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
  'update-1280x800': {
    size: [1280, 800],
    station: 'loop',
    settings: true,
    checkUpdate: true,
    rows: '[data-settings-update]',
    heading: '[aria-label="Updates"] .cred-section-title',
    /** The check's own status word, which is the evidence that this build has no feed to be offline from. */
    expect: { settingsDialog: 'open', updateStatus: 'manual' },
  },

  /**
   * K17.15: the rail's icons at the two sizes the audit names, from the same rail, with the one
   * variable the drawing is made of set to each. `--rail-glyph` is 16 in the build, so the 20 px
   * frame is the rail drawn at 20 and nothing else about the window changed.
   */
  'rail-icons-16': { size: [1280, 800], station: 'loop', rows: '.rail-station[data-station]', subject: '.rail-station[data-station] svg', glyphs: true, css: ':root, html, body { --rail-glyph: 16px !important; }', expect: { station: 'loop' } },
  'rail-icons-20': { size: [1280, 800], station: 'loop', rows: '.rail-station[data-station]', subject: '.rail-station[data-station] svg', glyphs: true, css: ':root, html, body { --rail-glyph: 20px !important; }', expect: { station: 'loop' } },

  /**
   * K17.21: the polished shell and two stations at three widths. The shell is a subject of its own
   * because the row names it, and a station at a width it was never drawn at is where a rail, a
   * context bar and a status bar find out whether they fit.
   */
  'polish-shell-1280x800': { size: [1280, 800], station: 'loop', clicks: ['[data-rail-agent]'], rows: '.rail-station[data-station]', subject: '[data-operation="pane"]', expect: { station: 'loop' }, settle: 1800 },
  'polish-shell-1440x900': { size: [1440, 900], station: 'loop', clicks: ['[data-rail-agent]'], rows: '.rail-station[data-station]', subject: '[data-operation="pane"]', expect: { station: 'loop' }, settle: 1800 },
  'polish-shell-1680x1050': { size: [1680, 1050], station: 'loop', clicks: ['[data-rail-agent]'], rows: '.rail-station[data-station]', subject: '[data-operation="pane"]', expect: { station: 'loop' }, settle: 1800 },
  'polish-data-1280x800': { size: [1280, 800], station: 'data', rows: '.rail-station[data-station]', subject: '[data-way]', expect: { station: 'data' }, settle: 1800 },
  'polish-data-1440x900': { size: [1440, 900], station: 'data', rows: '.rail-station[data-station]', subject: '[data-way]', expect: { station: 'data' }, settle: 1800 },
  'polish-data-1680x1050': { size: [1680, 1050], station: 'data', rows: '.rail-station[data-station]', subject: '[data-way]', expect: { station: 'data' }, settle: 1800 },
  'polish-train-1280x800': { size: [1280, 800], station: 'train', rows: '.rail-station[data-station]', subject: '[data-fit-row]', expect: { station: 'train' }, settle: 1800 },
  'polish-train-1440x900': { size: [1440, 900], station: 'train', rows: '.rail-station[data-station]', subject: '[data-fit-row]', expect: { station: 'train' }, settle: 1800 },
  'polish-train-1680x1050': { size: [1680, 1050], station: 'train', rows: '.rail-station[data-station]', subject: '[data-fit-row]', expect: { station: 'train' }, settle: 1800 },

  /**
   * K15.24: eight states at 1280x800.
   *
   * `docs/states.md` fixes the vocabulary at exactly eight words — empty, loading, partial, error,
   * permission, offline, cancelled, done — so those are the eight, and each scene names the surface
   * whose live behaviour is that state. Nothing here is a fixture: every one is a real surface
   * reached through the door a person uses, over a real folder, a real process or the real keychain.
   *
   * Two words are not here. `empty` is `station-project-1280x800`: the empty state at this size is
   * the Project station's own frame, and a second scene of it would be one picture under two names.
   * `cancelled` is not here because this build has no cancel a person can press — see
   * `docs/LAUNCH-PLAN.md` K15.24 for the one-line reason.
   */
  /**
   * Loading and partial are the same run at two moments: the loop's own nine steps, in the main
   * process, over a sentence typed into the field. `waitUntil` takes the frame at the tick the page
   * agrees, so the probe and the picture are the same moment — loading is the run that has landed
   * no row, partial is the run with rows in and more coming.
   */
  'state-loading-1280x800': {
    size: [1280, 800],
    station: 'train',
    /**
     * Five seconds, not two: the frame is taken a second after the predicate fires, and a command
     * that finished inside that second would be a picture of `exited` under a scene that says
     * `running`. The longer command is the slack that makes the reading true rather than lucky.
     */
    params: { run: 'sleep 5' },
    clicks: ['[data-runbar-start]', '[data-runbar-confirm-start]'],
    waitUntil: '/(^| · )running/.test(document.querySelector("[data-runbar-attempt]")?.textContent ?? "")',
    rows: '[data-runbar]',
    subject: '[data-runbar-attempt]',
    scrollTo: '[data-runbar-attempt]',
    expect: { station: 'train', attemptWord: 'running' },
    loadSettle: 2600,
    settle: 200,
  },
  'state-partial-1280x800': {
    size: [1280, 800],
    station: 'loop',
    runSentence: 'pick up the red cup and put it in the drawer',
    waitUntil: '/^[1-8]\\//.test((document.querySelector("[data-loop-progress]")?.textContent ?? "").trim())',
    rows: '[data-loop-chip]',
    subject: '[data-loop-step]',
    expect: { station: 'loop', loopPhase: 'running' },
    loadSettle: 2600,
    settle: 120,
  },
  /**
   * Done: a command a person started from the run bar, run by the main process, finished with its own
   * exit code read back out of the attempt book. The loop's own run reaches `done` too, but its
   * second step steps a simulator and this frame is about the word, not about the wait.
   */
  'state-done-1280x800': {
    size: [1280, 800],
    station: 'train',
    params: { run: 'echo l20-finished' },
    clicks: ['[data-runbar-start]', '[data-runbar-confirm-start]'],
    waitUntil: '/(^| · )exited( · |$)/.test((document.querySelector("[data-runbar-attempt]")?.textContent ?? ""))',
    rows: '[data-runbar]',
    subject: '[data-runbar-attempt]',
    scrollTo: '[data-runbar-attempt]',
    expect: { station: 'train', attemptWord: 'exited', attemptExit: 'exit 0' },
    loadSettle: 2600,
    settle: 200,
  },
  /** Error: the Data station reading a real folder whose index is not there, naming the file. */
  'state-error-1280x800': {
    size: [1280, 800],
    station: 'data',
    dataset: 'fixtures/vocabulary/data/pusht_vocab',
    rows: '[data-episode-row]',
    subject: '[data-data-state]',
    errorState: true,
    expect: { dataState: 'error' },
    settle: 2500,
  },
  /** Permission: the settings sheet's model row on a profile that holds no key. */
  /** K30: Settings scrolled to the connectors (MCP servers and their presets). */
  'settings-connectors-1280x800': {
    size: [1280, 800],
    station: 'loop',
    settings: true,
    rows: '[data-mcp-add], [data-slot="settings-row"]',
    scrollSettings: '[aria-label="MCP servers"]',
    settle: 1500,
  },
  /** K31 (M5, M9): Compute targets and the Profile and organisation section. */
  'settings-compute-1280x800': {
    size: [1280, 800],
    station: 'loop',
    settings: true,
    rows: '[data-slot="settings-row"]',
    scrollSettings: '[aria-label="Compute"]',
    settle: 1500,
  },
  'settings-profile-1280x800': {
    size: [1280, 800],
    station: 'loop',
    settings: true,
    rows: '[data-slot="settings-row"]',
    scrollSettings: '[aria-label="Profile and organisation"]',
    settle: 1500,
  },
  /** K30: the Skills gallery in Settings. */
  'settings-skills-1280x800': {
    size: [1280, 800],
    station: 'loop',
    settings: true,
    rows: '[data-skill], [data-slot="settings-row"]',
    scrollSettings: '[aria-label="Skills"]',
    settle: 1500,
  },
  'state-permission-1280x800': {
    size: [1280, 800],
    station: 'loop',
    settings: true,
    rows: '[data-model-row]',
    subject: '[data-model-sentence]',
    scrollSettings: '[aria-label="Model"]',
    expect: { settingsDialog: 'open', modelRow: 'unconfigured' },
    settle: 1500,
  },
  /**
   * There is no offline scene, and `update-1280x800` is why: an unsigned build's check answers
   * `manual`, so there is no feed for it to be offline from. The frame and its probe are the evidence
   * for leaving that word out of the eight.
   */
};

const log = (line) => process.stderr.write(`capture-surface: ${line}\n`);
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

/**
 * The page's own account of the frame, read out of the live DOM.
 *
 * `subject` is the scene's own subject — the thing that scene is a picture of — so a frame can be
 * checked against what it claims rather than against a generic count that every scene passes.
 */
function readProbe(selector, headingSelector, panelSelector, subjectSelector, glyphs) {
  return `(() => {
    const text = (s) => {
      const found = document.querySelector(s);
      return found === null ? null : (found.textContent ?? '').trim().replace(/\\s+/g, ' ').slice(0, 160);
    };
    const attr = (s, a) => document.querySelector(s)?.getAttribute(a) ?? null;
    const box = (s) => {
      const found = s === null ? null : document.querySelector(s);
      if (found === null) return null;
      const r = found.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    };
    const state = document.querySelector('[data-surface-state]');
    const active = document.querySelector('.rail-station[aria-current="true"]');
    const recordLayer = document.querySelector('[data-layer="record"]');
    /**
     * The gallery's own account of itself. A picture of a gallery that skipped a state looks
     * complete, so the frame is checked against the inventory the page publishes: the pairs the
     * registry asks for that are not in the DOM are the ones this run refuses to call drawn.
     */
    const gallery = (() => {
      const root = document.querySelector('[data-gallery-theme]');
      if (root === null) return null;
      const raw = document.getElementById('gallery-manifest')?.getAttribute('data-gallery-manifest') ?? null;
      let manifest = null;
      try {
        manifest = raw === null ? null : JSON.parse(raw);
      } catch {
        manifest = null;
      }
      const drawn = [...document.querySelectorAll('[data-kit-specimen]')].map(
        (node) => node.getAttribute('data-kit-component') + ':' + node.getAttribute('data-kit-state'),
      );
      const asked =
        manifest === null
          ? []
          : manifest.components.flatMap((component) =>
              component.states.map((name) => component.name + ':' + name),
            );
      return {
        theme: root.getAttribute('data-gallery-theme'),
        components: manifest === null ? null : manifest.components.length,
        sections: document.querySelectorAll('[data-gallery-section]').length,
        specimens: drawn.length,
        missing: asked.filter((one) => !drawn.includes(one)),
        extra: [...new Set(drawn)].filter((one) => !asked.includes(one)),
        islands: [...document.querySelectorAll('[data-gallery-island]')].map((node) => node.getAttribute('data-theme')),
        scrolled: Math.round(window.scrollY),
      };
    })();
    return {
      gallery,
      galleryTheme: gallery === null ? null : gallery.theme,
      galleryComponents: gallery === null ? null : gallery.components,
      gallerySections: gallery === null ? null : gallery.sections,
      gallerySpecimens: gallery === null ? null : gallery.specimens,
      galleryMissing: gallery === null ? null : gallery.missing.length,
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
      /** The scene's own subject: how many, what the first one says, and how it reads. */
      subjectCount: ${JSON.stringify(subjectSelector ?? null)} === null ? null : document.querySelectorAll(${JSON.stringify(subjectSelector ?? null)}).length,
      /** The words on the row a scene counts, for a state whose whole content is one control. */
      rowText: ${JSON.stringify(selector)} === null ? null : ((document.querySelector(${JSON.stringify(selector)})?.textContent ?? '').trim().replace(/\\s+/g, ' ')),
      subjectText: ${JSON.stringify(subjectSelector ?? null)} === null ? null : text(${JSON.stringify(subjectSelector ?? null)}),
      /** The station's own title, and the rectangle its canvas occupies: what a crop of this frame holds. */
      stationTitle: recordLayer === null ? text('.station-title') : text('.record-layer .station-title'),
      canvas: box('.station'),
      /** The stations' and the shell's own state attributes, one reading each. */
      dataState: attr('[data-data-state]', 'data-data-state'),
      workbench: attr('[data-workbench]', 'data-workbench'),
      agentPane: attr('[data-agent-pane]', 'data-agent-pane'),
      modelRow: attr('[data-model-row]', 'data-model-state'),
      modelValue: text('[data-model-value]'),
      modelSentence: text('[data-model-sentence]'),
      adoptState: attr('[data-adopt]', 'data-adopt'),
      /** The loop's run, phase by phase: the one surface in this build that shows work in progress. */
      loopPhase: attr('[data-loop-phase]', 'data-loop-phase'),
      loopWord: attr('[data-loop-state-word]', 'data-loop-state-word'),
      loopProgress: text('[data-loop-progress]'),
      loopSteps: document.querySelectorAll('[data-loop-step]').length,
      loopRunning: document.querySelectorAll('[data-loop-state="running"]').length,
      loopResult: attr('[data-loop-result]', 'data-loop-result'),
      loopAnswer: text('[data-loop-answer]'),
      /** A run started from the run bar: the attempt's own state, read back from the book. */
      attempt: attr('[data-runbar]', 'data-runbar'),
      attemptLine: text('[data-runbar-attempt]'),
      /**
       * The attempt book's own word for the process, read off the line it prints —
       * 'attempt <id> · running', 'attempt <id> · exited · exit 0'.
       */
      attemptWord: (() => {
        const line = text('[data-runbar-attempt]');
        const parts = line === null ? [] : line.split('·').map((part) => part.trim());
        return parts.length >= 2 ? parts[1] : null;
      })(),
      attemptExit: (() => {
        const line = text('[data-runbar-attempt]');
        const parts = line === null ? [] : line.split('·').map((part) => part.trim());
        return parts.length >= 3 ? parts[2] : null;
      })(),
      /**
       * The rail's icons, measured rather than eyeballed: the SVG's own box, the ink's box in user
       * units from getBBox, and where both sit inside the button. An audit of alignment is these
       * numbers, not an impression of a picture.
       */
      glyphs: ${glyphs === true ? `[...document.querySelectorAll('.rail-station[data-station]')].map((button) => {
        const svg = button.querySelector('svg');
        const paths = svg === null ? [] : [...svg.querySelectorAll('path, circle')];
        const buttonRect = button.getBoundingClientRect();
        const svgRect = svg === null ? null : svg.getBoundingClientRect();
        let ink = null;
        for (const path of paths) {
          const one = path.getBBox();
          ink = ink === null ? { x: one.x, y: one.y, w: one.width, h: one.height } : {
            x: Math.min(ink.x, one.x),
            y: Math.min(ink.y, one.y),
            w: Math.max(ink.x + ink.w, one.x + one.width) - Math.min(ink.x, one.x),
            h: Math.max(ink.y + ink.h, one.y + one.height) - Math.min(ink.y, one.y),
          };
        }
        const label = button.querySelector('.rail-label');
        const labelRect = label === null ? null : label.getBoundingClientRect();
        return {
          station: button.getAttribute('data-station'),
          buttonH: +buttonRect.height.toFixed(2),
          svgX: svgRect === null ? null : +(svgRect.x - buttonRect.x).toFixed(2),
          svgW: svgRect === null ? null : +svgRect.width.toFixed(2),
          svgH: svgRect === null ? null : +svgRect.height.toFixed(2),
          svgCentreDy: svgRect === null ? null : +(svgRect.y + svgRect.height / 2 - (buttonRect.y + buttonRect.height / 2)).toFixed(2),
          inkPadLeft: ink === null || svgRect === null ? null : +(ink.x / 16 * svgRect.width).toFixed(2),
          inkPadRight: ink === null || svgRect === null ? null : +((16 - ink.x - ink.w) / 16 * svgRect.width).toFixed(2),
          inkPadTop: ink === null || svgRect === null ? null : +(ink.y / 16 * svgRect.height).toFixed(2),
          inkPadBottom: ink === null || svgRect === null ? null : +((16 - ink.y - ink.h) / 16 * svgRect.height).toFixed(2),
          labelGap: labelRect === null || svgRect === null ? null : +(labelRect.x - (svgRect.x + svgRect.width)).toFixed(2),
          paths: paths.length,
        };
      })` : 'null'},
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
 * The two facts this machine cannot get wrong while somebody is using it: no window is on screen,
 * and no window exists that this harness did not make on purpose.
 *
 * `show: false` on the scene window is not enough on its own — the application's boot can make a
 * window of its own and show it on `ready-to-show`, which is exactly what happened before
 * `KEPLER_IPC_ONLY` was set above. So the check is on the process's window list, not on the config.
 */
function noWindowOnScreen(stage, mine) {
  const all = BrowserWindow.getAllWindows().filter((window) => !window.isDestroyed());
  const foreign = mine === null ? all : all.filter((window) => window !== mine);
  if (foreign.length > 0) {
    throw new Error(
      `${stage}: ${foreign.length} window(s) exist that this harness did not open — the application booted its own. ` +
        'KEPLER_IPC_ONLY must be set before out/main/index.js is imported',
    );
  }
  const visible = all.filter((window) => window.isVisible());
  if (visible.length > 0) throw new Error(`${stage}: a window is visible on screen, which this machine does not allow`);
}

/**
 * One scene, one window. The window is created with painting stopped, so nothing is rasterised
 * until the scene has finished moving; then painting starts and the first frame after it is the
 * one written.
 */
/** The model-test store a scene opens on: none, one finished test, a comparison, one running, one refused. */
async function seedModelTests(kind) {
  const base = {
    request: { modelId: 'lerobot/smolvla_libero', revision: null, benchmark: 'libero-spatial', episodes: 5, seed: 1000, runner: 'kaggle' },
    compareWith: null,
    startedAt: '2026-12-04T19:05:00.000Z',
    finishedAt: null,
    verified: false,
    kaggle: { slug: 'aly/kepler-mt-standin', foreignId: 'aly/kepler-mt-standin', attemptId: 'model-test-standin' },
    revisions: ['1611e7bf8e0769ca05e39c7604fdee32a96dd82d'],
  };
  const runs =
    kind === 'none'
      ? []
      : kind === 'result'
        ? [{ ...base, id: 'mt-standin-single', state: 'done', folder: path.resolve('fixtures/model-test/standin-single'), finishedAt: '2026-12-04T19:31:00.000Z', line: 'Done', sentence: 'Every episode ran and every file arrived intact.' }]
        : kind === 'compare'
          ? [{ ...base, id: 'mt-standin-compare', compareWith: 'lerobot/pi05_libero_finetuned_v044', state: 'done', folder: path.resolve('fixtures/model-test/standin-compare'), finishedAt: '2026-12-04T19:52:00.000Z', revisions: [...base.revisions, '7152f13e34c6c115d808aea0e5d08aca74eac14b'], line: 'Stopped early at 10 of 30', sentence: 'The comparison was decided early.' }]
          : kind === 'running'
            ? [{ ...base, id: 'mt-standin-running', kaggle: { ...base.kaggle, foreignId: null }, state: 'running', folder: path.resolve('fixtures/model-test/standin-single'), line: 'Running on Kaggle · seen 19:14', sentence: 'The job is running on a free T4.' }]
            : kind === 'failed'
              ? [{ ...base, id: 'mt-standin-failed', state: 'failed', folder: path.resolve('fixtures/model-test/standin-single'), finishedAt: '2026-12-04T20:40:00.000Z', line: '87 files did not arrive intact', sentence: 'Kepler refused the results because eval_info.json never arrived; a partial run is never scored.' }]
            : [{ ...base, id: 'mt-standin-refused', request: { ...base.request, modelId: 'lerobot/act_aloha_sim_transfer_cube_human', benchmark: 'pusht' }, kaggle: null, revisions: [], state: 'refused', folder: null, finishedAt: '2026-12-04T19:05:02.000Z', line: 'Expects a 14-number state', sentence: 'lerobot/act_aloha_sim_transfer_cube_human expects a robot state of 14 numbers and PushT gives 2, so it was trained for a different robot.' }];
  await mkdir(USER_DATA, { recursive: true });
  /** Atomically, as Kepler writes it: the app may be reading the store while the scene is seeded. */
  const store = path.join(USER_DATA, 'model-tests.json');
  await writeFile(`${store}.seed`, `${JSON.stringify({ version: 1, runs }, null, 2)}\n`);
  await rename(`${store}.seed`, store);
}

async function capture(name) {
  const scene = SCENES[name];
  if (scene.modelTests !== undefined) await seedModelTests(scene.modelTests);
  if (scene === undefined) throw new Error(`unknown scene ${name}`);
  const [width, height] = scene.size;

  const window = new BrowserWindow({
    width: width * CAPTURE_SCALE,
    height: height * CAPTURE_SCALE,
    useContentSize: true,
    show: false,
    backgroundColor: '#07080A',
    webPreferences: { offscreen: true, backgroundThrottling: false, preload, sandbox: true, contextIsolation: true, nodeIntegration: false, zoomFactor: CAPTURE_SCALE },
  });
  const webContents = window.webContents;
  webContents.setFrameRate(30);
  webContents.stopPainting();

  /** Beta checklist: the renderer's console errors in this scene, written into its probe. */
  const consoleErrors = [];
  webContents.on('console-message', (details, legacyLevel, legacyMessage) => {
    const level = typeof details?.level === 'string' ? details.level : legacyLevel === 3 ? 'error' : String(legacyLevel);
    const message = typeof details?.message === 'string' ? details.message : String(legacyMessage ?? '');
    if (level === 'error' || level === 3) consoleErrors.push(message.replace(/\s+/g, ' ').slice(0, 240));
  });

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
    if (scene.terms !== true) params.push('terms=none');
    const hash = params.join('&');
    await window.loadFile(indexFile, hash === '' ? {} : { hash });
    /** Launch: a scene can preset the window's own storage (such as the stack answer) and reload into it. */
    if (scene.storage !== undefined) {
      await webContents.executeJavaScript(`localStorage.clear(); ${Object.entries(scene.storage).map(([key, value]) => `localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(value)});`).join(' ')} true`);
      // A load of the same URL is a same-document navigation; a real reload re-reads storage.
      await new Promise((resolve) => {
        webContents.once('did-finish-load', resolve);
        webContents.reload();
      });
    }
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    /**
     * A scene that photographs an imported real run: it calls the same bridge the Import results
     * button calls, with a folder named here instead of a picker. The record that comes back is the
     * product's own, read from that folder — the scene writes no fixture for the shot.
     */
    if (scene.importRun !== undefined) {
      const imported = await webContents.executeJavaScript(
        `window.kepler.modelTestImport({ project: null, folder: ${JSON.stringify(scene.importRun)} }).then((run) => (run === null ? null : run.id))`,
      );
      if (imported === null) throw new Error(`scene ${name}: the folder import returned no record`);
      log(`scene ${name}: imported ${String(imported)}`);
    }
    /**
     * How long the page is given to mount before the scene drives it. It is separate from `settle`
     * because a scene that photographs work in progress wants a *short* settle after its predicate
     * fires and still has to wait for React to mount the station it is about.
     */
    await sleep(scene.loadSettle ?? scene.settle ?? SETTLE_MS * 2);

    if (scene.zoom !== undefined) await webContents.setZoomFactor(scene.zoom);
    /**
     * A scene may audit a *token at another value* rather than the value the build ships: the rail's
     * glyph at 20 px is a question about the drawing, and the way to ask it of the real rail is to
     * set the one variable it is drawn from and photograph the same rail again.
     */
    if (scene.css !== undefined) {
      await webContents.insertCSS(scene.css);
      await sleep(SETTLE_MS);
    }
    /**
     * A diagnostic hook, not a scene: `KEPLER_CAPTURE_EXTRA_CSS` is injected into every scene, so two
     * runs of one scene with and without a rule can answer a question about what moved between them
     * without a second harness. It is off unless somebody sets it.
     */
    if (extraCss !== null) await webContents.insertCSS(extraCss);
    /** A scene may photograph the light theme: the same attribute Settings writes on the root. */
    if (scene.theme !== undefined) {
      await webContents.executeJavaScript(`document.documentElement.setAttribute('data-theme', ${JSON.stringify(scene.theme)}); true`);
      await sleep(SETTLE_MS);
    }
    if (scene.station !== undefined) {
      await click(webContents, `[data-station="${scene.station}"]`);
      await sleep(SETTLE_MS);
    }
    if (scene.trainView !== undefined) {
      await click(webContents, `[data-train-view="${scene.trainView}"]`);
      await sleep(SETTLE_MS);
    }
    /** Keys a scene presses, as "Meta+K": dispatched on the window the way the shell listens for them. */
    for (const chord of scene.keys ?? []) {
      const parts = chord.split('+');
      const key = parts.pop();
      const init = { key: key.length === 1 ? key.toLowerCase() : key, metaKey: parts.includes('Meta'), ctrlKey: parts.includes('Control'), shiftKey: parts.includes('Shift'), bubbles: true };
      await webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent('keydown', ${JSON.stringify(init)})); true`);
      await sleep(SETTLE_MS / 3);
    }
    /**
     * Text typed into a field a scene has just opened (the palette), before the clicks that choose
     * from it. `typeInto` runs after the clicks for the composer cases, so a list that has to be
     * filtered before a row exists needs its own step rather than a longer sleep.
     */
    if (scene.typeFirst !== undefined) {
      await click(webContents, scene.typeFirst[0]);
      for (const ch of scene.typeFirst[1]) webContents.sendInputEvent({ type: 'char', keyCode: ch });
      await sleep(SETTLE_MS);
    }
    /** The presses a scene makes before the frame, in the order a person makes them. */
    for (const selector of scene.clicks ?? []) {
      /** `wait:<ms>` between presses, for a list that fills from the network before the next press. */
      if (selector.startsWith('wait:')) {
        await sleep(Number(selector.slice(5)));
        continue;
      }
      await click(webContents, selector);
      await sleep(SETTLE_MS / 3);
    }
    /**
     * Capture-only room under a dialog, so a section taller than the window can start at its own
     * top edge instead of being capped by the end of the scroll range. Nothing is written to disk:
     * this is the hidden capture window's DOM.
     */
    if (scene.scrollBottomSpace !== undefined && scene.scrollBottomSpace > 0) {
      await webContents.executeJavaScript(
        `(() => { const door = document.querySelector('.inspect-door'); if (door === null) return false; door.style.paddingBottom = ${JSON.stringify(`${String(scene.scrollBottomSpace)}px`)}; return true; })()`,
      );
    }
    /** Scroll a selector into view (a settings section below the fold), then settle. */
    if (scene.scrollTo !== undefined) {
      await webContents.executeJavaScript(`(() => { const el = document.querySelector(${JSON.stringify(scene.scrollTo)}); if (el === null) return false; el.scrollIntoView({ block: 'center' }); return true; })()`);
      await sleep(SETTLE_MS);
    }
    /** Text a scene types into one field, as [selector, text]: focus, then real key events. */
    if (scene.typeInto !== undefined) {
      await click(webContents, scene.typeInto[0]);
      for (const ch of scene.typeInto[1]) webContents.sendInputEvent({ type: 'char', keyCode: ch });
      await sleep(SETTLE_MS / 2);
      if (scene.typeInto[2] === 'submit') {
        await webContents.executeJavaScript(`document.querySelector(${JSON.stringify(scene.typeInto[0])})?.form?.requestSubmit(); true`);
        await sleep(scene.afterSubmit ?? SETTLE_MS * 3);
      }
    }
    /** A scene may rest the pointer on one element, to photograph its hover state and hint. */
    if (scene.hover !== undefined) {
      const at = await webContents.executeJavaScript(`(() => { const el = document.querySelector(${JSON.stringify(scene.hover)}); if (el === null) return null; el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
      if (at === null) throw new Error(`scene ${name}: nothing to hover at ${scene.hover}`);
      webContents.sendInputEvent({ type: 'mouseMove', x: at[0] - 40, y: at[1] });
      await sleep(80);
      webContents.sendInputEvent({ type: 'mouseMove', x: at[0], y: at[1] });
      await sleep(900);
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
    /** Presses after the awaited element appears (7 Dec 2026: pick a model, then look away). */
    for (const selector of scene.then ?? []) {
      if (selector.startsWith('wait:')) {
        await sleep(Number(selector.slice(5)));
        continue;
      }
      await click(webContents, selector);
      if (process.env['KEPLER_CAPTURE_DEBUG'] === '1') {
        log(`then ${selector}: ${await webContents.executeJavaScript(`(() => { const all = document.querySelectorAll(${JSON.stringify(selector)}); return 'task=' + String(document.querySelector('[data-rail-agent-task]') !== null) + ' pill=' + String(document.querySelector('[data-agent-live]')?.getAttribute('data-agent-live') ?? null) + ' · ' + all.length + ' match; ' + [...all].map((e) => (e.textContent || '').slice(0, 60) + (e.disabled ? ' [disabled]' : '') + (e.closest('[inert]') ? ' [inert]' : '')).join(' | '); })()`)}`);
      }
      await sleep(SETTLE_MS / 3);
    }
    /** A station taller than the window: the scene says which part of it the frame is of. */
    if (scene.scrollTo !== undefined) {
      /**
       * The station's own scroll window is not always the document, and a section that arrives over
       * the bridge changes the height under it after the first scroll. So the element is centred in
       * every scrollable ancestor, twice, a beat apart — the first pass finds the window, the second
       * keeps the element in the middle once the content above it has settled.
       */
      const align = scene.scrollAlign === 'start' ? 'start' : 'center';
      const place = `(() => { const e = document.querySelector(${JSON.stringify(scene.scrollTo)}); if (e === null) return false; const go = () => { e.scrollIntoView({ block: ${JSON.stringify(align)} }); for (let n = e.parentElement; n !== null; n = n.parentElement) { if (n.scrollHeight > n.clientHeight + 4) { const r = e.getBoundingClientRect(); const b = n.getBoundingClientRect(); n.scrollTop += r.top - b.top - (${align === 'start' ? '0' : '(n.clientHeight - r.height) / 2'}); } } }; go(); return true; })()`;
      const scrolled = await webContents.executeJavaScript(place);
      if (!scrolled) log(`no element to scroll to: ${scene.scrollTo}`);
      await sleep(700);
      if (scrolled) {
        await webContents.executeJavaScript(place);
        await sleep(500);
      }
      /** A section frame starts at the section, not in the middle of the row above it. */
      if (align === 'start') {
        await webContents.executeJavaScript(
          `(() => { const e = document.querySelector(${JSON.stringify(scene.scrollTo)}); const door = document.querySelector('.inspect-door'); if (e === null || door === null) return; door.scrollTop += e.getBoundingClientRect().top - door.getBoundingClientRect().top - ${JSON.stringify(scene.scrollTopPad ?? 16)}; })()`,
        );
        await sleep(300);
      }
      /** Capture-only shift, for a centred target that leaves a heading sliced at the frame edge. */
      if (scene.scrollOffset !== undefined) {
        await webContents.executeJavaScript(`(() => { const e = document.querySelector(${JSON.stringify(scene.scrollTo)}); if (e === null) return false; let moved = false; for (let n = e.parentElement; n !== null; n = n.parentElement) { if (n.scrollHeight > n.clientHeight + 4) { n.scrollTop += ${Number(scene.scrollOffset)}; moved = true; break; } } if (!moved) window.scrollBy(0, ${Number(scene.scrollOffset)}); return true; })()`);
        await sleep(300);
      }
      /** Capture-only room below a card, so unrelated content under it cannot leave a cut row. */
      if (scene.spaceAfter !== undefined && scene.spaceAfter > 0) {
        await webContents.executeJavaScript(
          `(() => { const e = document.querySelector(${JSON.stringify(scene.scrollTo)}); if (e === null) return false; const s = document.createElement('div'); s.style.height = ${JSON.stringify(`${String(scene.spaceAfter)}px`)}; s.style.flex = 'none'; s.setAttribute('data-capture-spacer', ''); e.insertAdjacentElement('afterend', s); return true; })()`,
        );
        await sleep(300);
      }
      await sleep(SETTLE_MS);
    }
    if (scene.settings === true) {
      await click(webContents, '[data-rail-settings]');
      await sleep(SETTLE_MS);
      /**
       * The sheet is taller than the window, so the section the frame is about is brought into it:
       * Updates for the update check, Model for the key.
       */
      const section = scene.scrollSettings ?? '[aria-label="Updates"]';
      const scrolled = await webContents.executeJavaScript(
        `(() => { const section = document.querySelector(${JSON.stringify(section)}); if (section === null) return false; section.scrollIntoView({ block: 'center' }); return true; })()`,
      );
      if (!scrolled) log(`no ${section} section in the settings sheet`);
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
    /**
     * A scene that photographs work in progress has to start the work the way a person does: type
     * the sentence into the field the loop owns and press the control beside it. The value goes in
     * through the native setter so React's own change tracking sees it — a plain `value =` assignment
     * leaves the field's state empty and the run refuses.
     */
    if (scene.runSentence !== undefined) {
      const typed = await webContents.executeJavaScript(`(() => {
        const field = document.querySelector('[data-loop-sentence]');
        if (field === null) return 'no field';
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(field, ${JSON.stringify(scene.runSentence)});
        field.dispatchEvent(new Event('input', { bubbles: true }));
        return field.value;
      })()`);
      if (typed !== scene.runSentence) throw new Error(`scene ${name}: the loop's field reads ${String(typed)} and not the sentence`);
      await sleep(SETTLE_MS / 2);
      await click(webContents, '[data-loop-run]');
    }
    /**
     * A scene that is a picture of work in progress cannot be reached by waiting a fixed time: the
     * run ends when it ends. It names a predicate instead — `the loop is running with two of nine
     * rows` — and the frame is taken at the first tick the page agrees, so the probe beside the
     * picture reads the same moment the picture is of.
     */
    if (scene.waitUntil !== undefined) {
      const deadline = Date.now() + (scene.waitLimitMs ?? 20000);
      let satisfied = false;
      while (Date.now() < deadline) {
        satisfied = await webContents.executeJavaScript(`(() => (${scene.waitUntil}))()`);
        if (satisfied) break;
        await sleep(60);
      }
      if (!satisfied) throw new Error(`scene ${name}: the page never reached the state this scene photographs (${scene.waitUntil})`);
    }
    await sleep(SETTLE_MS);

    webContents.startPainting();
    /** 7 Dec 2026: a full invalidation, so regions changed while painting was held are drawn, not reused. */
    webContents.invalidate();
    for (let waited = 0; frame === null && waited < 5000; waited += 100) await sleep(100);
    if (frame === null) throw new Error(`scene ${name}: the window painted nothing after painting started`);
    /** Let the first frame settle into the composed one before the probe and the picture are taken. */
    await sleep(SETTLE_MS);

    const probe = await webContents.executeJavaScript(readProbe(scene.rows, scene.heading, scene.panel, scene.subject, scene.glyphs));
    if (process.env.KEPLER_PROBE_JS !== undefined) {
      /** Debugging only: evaluate one expression in the page and print what it returns. */
      log(`${name} probe-js: ${JSON.stringify(await webContents.executeJavaScript(process.env.KEPLER_PROBE_JS))}`);
    }
    if (process.env.KEPLER_BUTTON_AUDIT !== undefined) {
      /** Audit only: every visible button's computed shape, so one button system can be checked. */
      const audit = await webContents.executeJavaScript(`JSON.stringify([...document.querySelectorAll('button, [role=button], a.k-btn')].filter((b) => b.getClientRects().length > 0).map((b) => { const c = getComputedStyle(b); const r = b.getBoundingClientRect(); return { cls: String(b.className).slice(0, 60), text: (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 24), h: Math.round(r.height), radius: c.borderRadius, bg: c.backgroundColor, border: c.borderTopWidth + ' ' + c.borderTopColor, color: c.color, font: c.fontSize + ' ' + c.fontWeight, pad: c.paddingLeft }; }))`);
      await writeFile(path.join(outputDir, `${name}.buttons.json`), audit);
    }
    const png = frame;
    const image = nativeImage.createFromBuffer(png);
    const stats = frameStats(image);
    log(
      `${name}: ${stats.width}x${stats.height}, ${stats.colors} colours, ${stats.dominantPct}% dominant, ` +
        `sha=${sha(png).slice(0, 12)}, station=${String(probe.station)}, rows=${probe.rows}, text=${probe.textLength}, paints=${paints}`,
    );
    log(`\n${preview(png)}\n`);
    if (CAPTURE_SCALE !== 1) await writeFile(path.join(outputDir, `${name}@${CAPTURE_SCALE}x.png`), png);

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
    if (scene.expect === undefined && (scene.errorState === true ? probe.errorFile === null : probe.rows === 0)) {
      throw new Error(`scene ${name}: the page read back ${probe.rows} rows and error file ${String(probe.errorFile)}, which is not the surface this scene claims`);
    }
    /**
     * A scene can also say what its frame must read — `this is the Data station`, `this is the
     * loop in its running phase`, `the key is absent` — and the run fails if the page disagrees.
     * Without it a scene is a picture of whatever the app happened to draw.
     */
    for (const [field, expected] of Object.entries(scene.expect ?? {})) {
      const read = String(probe[field] ?? 'null');
      if (read !== String(expected)) {
        throw new Error(`scene ${name}: the probe reads ${field} = ${read}, and this scene is only valid when it is ${String(expected)}`);
      }
    }
    noWindowOnScreen(`scene ${name}`, window);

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
      `station title: ${String(probe.stationTitle)}`,
      `canvas: ${probe.canvas === null ? 'null' : `${probe.canvas.w}x${probe.canvas.h} at ${probe.canvas.x},${probe.canvas.y}`}`,
      `data state: ${String(probe.dataState)}`,
      `workbench: ${String(probe.workbench)}`,
      `agent pane: ${String(probe.agentPane)}`,
      `model row: ${String(probe.modelRow)} — ${String(probe.modelValue)} — ${String(probe.modelSentence)}`,
      `adopt state: ${String(probe.adoptState)}`,
      `loop phase: ${String(probe.loopPhase)} — word ${String(probe.loopWord)}`,
      `loop progress: ${String(probe.loopProgress)}`,
      `loop steps: ${probe.loopSteps} (${probe.loopRunning} running)`,
      `loop result: ${String(probe.loopResult)} — ${String(probe.loopAnswer)}`,
      `attempt: ${String(probe.attempt)} — ${String(probe.attemptLine)} — word ${String(probe.attemptWord)} ${String(probe.attemptExit)}`,
      `subject: ${String(probe.subjectCount)} × ${String(probe.subjectText)}`,
      `gallery theme: ${probe.gallery === null ? 'none' : String(probe.gallery.theme)}`,
      `gallery components: ${probe.gallery === null ? 'none' : String(probe.gallery.components)}`,
      `gallery sections: ${probe.gallery === null ? 'none' : String(probe.gallery.sections)}`,
      `gallery specimens: ${probe.gallery === null ? 'none' : String(probe.gallery.specimens)}`,
      `gallery missing: ${probe.gallery === null ? 'none' : probe.gallery.missing.join(', ') || 'none'}`,
      `gallery extra: ${probe.gallery === null ? 'none' : probe.gallery.extra.join(', ') || 'none'}`,
      `gallery islands: ${probe.gallery === null ? 'none' : probe.gallery.islands.join(' + ')}`,
      `gallery scrolled: ${probe.gallery === null ? 'none' : String(probe.gallery.scrolled)}`,
      `horizontal overflow: ${probe.overflowX}px`,
      `console errors: ${consoleErrors.length}`,
      ...consoleErrors.map((message) => `  ${message}`),
      '',
    ];
    if (probe.glyphs !== null) {
      lines.push('glyphs: station | svg px | svg centre dy | ink padding L/R/T/B | label gap | paths');
      for (const one of probe.glyphs) {
        lines.push(
          `  ${one.station.padEnd(10)} | ${String(one.svgW)}x${String(one.svgH)} at x=${String(one.svgX)} | ${String(one.svgCentreDy)} | ` +
            `${String(one.inkPadLeft)}/${String(one.inkPadRight)}/${String(one.inkPadTop)}/${String(one.inkPadBottom)} | ` +
            `${String(one.labelGap)} | ${one.paths}`,
        );
      }
      lines.push('');
    }
    // Beta: a probe is committed, so the home folder is written as ~ (no username in the repository).
    await writeFile(probeFile, lines.join('\n').split(os.homedir()).join('~'));
    return {
      scene: name,
      file: path.relative(process.cwd(), file),
      probe: path.relative(process.cwd(), probeFile),
      sha256: sha(png),
      glyphs: probe.glyphs,
      ...stats,
      /** The comparable half: what the frame is, with nothing about when it was taken. */
      manifest: {
        scene: name,
        pixels: { w: stats.width, h: stats.height },
        colors: stats.colors,
        dominantPct: stats.dominantPct,
        sha256: sha(png),
        station: probe.station,
        state: scene.expect?.loopPhase ?? probe.surfaceState ?? probe.dataState ?? probe.loopPhase ?? probe.attempt ?? 'none',
        subject: `${probe.subjectCount}×${String(probe.subjectText ?? '').slice(0, 40)}`,
        /**
         * The page's own text length, so `--compare` can say the frame *reads* the same and not only
         * that it hashes the same: a raster that draws the same words a few pixels apart is the same
         * frame for every purpose a row can be ticked on, and this is what proves the words.
         */
        chars: probe.textLength,
      },
    };
  } finally {
    await window.destroy();
  }
}

await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

/**
 * The pass in one line per frame, with nothing that changes between two runs but the pixels.
 *
 * K17.22 asks for the pass twice and the two runs compared, so the comparable artefact cannot be
 * the probe — a probe records when it was taken, which is a fact about the run and not about the
 * frame. The manifest carries what a frame *is*: the scene, the pixels, the colours, the hash of the
 * PNG, the station and the state. Two manifests that are equal are two runs that drew the same
 * windows; a line that differs says which frame moved.
 */
function manifestLine(result) {
  const one = result.manifest;
  return [
    one.scene,
    `${one.pixels.w}x${one.pixels.h}`,
    `${one.colors}c`,
    `${one.dominantPct}%`,
    one.sha256.slice(0, 16),
    String(one.station),
    String(one.state),
    `${one.chars}ch`,
    String(one.subject),
  ].join(' | ');
}

/**
 * K16.22: the demo screens a landing page shows, cut out of the frames K16.21 took.
 *
 * A crop of a real frame is a crop of a rendered surface; a crop of a fixture is not, so this reads
 * the committed PNG and the probe taken beside it, and takes the rectangle the probe recorded for the
 * station's own canvas. The `.crop.txt` it writes names the source frame, that frame's hash and the
 * box — so the asset can be traced back to the capture it came from.
 */
async function cropDemoScreens(sources, names, outDir) {
  /**
   * The crops live in their own folder: they are assets cut out of frames, not frames, so a
   * `.probe.txt` of their own would be a lie about a page that never existed. The `.crop.txt` beside
   * each one names the frame it came from and that frame's hash instead, which is checkable.
   */
  const assetDir = path.join(outDir, 'demo');
  await mkdir(assetDir, { recursive: true });
  const made = [];
  for (const [index, source] of sources.entries()) {
    const pngFile = path.join(outDir, `${source}.png`);
    const probeFile = path.join(outDir, `${source}.probe.txt`);
    const png = await readFile(pngFile);
    const probe = await readFile(probeFile, 'utf8');
    const canvas = /^canvas: (\d+)x(\d+) at (-?\d+),(-?\d+)$/m.exec(probe);
    const sourceSha = /^sha256: ([0-9a-f]+)$/m.exec(probe);
    if (canvas === null || sourceSha === null) {
      throw new Error(`crop: ${source} has no canvas rectangle in its probe, so there is nothing to cut out`);
    }
    if (sha(png) !== sourceSha[1]) {
      throw new Error(`crop: ${source}.png is not the frame its probe was taken beside, so the crop would be of uncharted pixels`);
    }
    const [, w, h, x, y] = canvas;
    const box = { x: Number(x), y: Number(y), width: Number(w), height: Number(h) };
    const image = nativeImage.createFromBuffer(png);
    const cut = image.crop(box).toPNG();
    const stats = frameStats(nativeImage.createFromBuffer(cut));
    if (stats.colors < 64 || stats.dominantPct > 98.5) throw new Error(`crop: ${source} cut to one colour, so the rectangle is wrong`);
    const name = names[index] ?? source;
    await writeFile(path.join(assetDir, `${name}.png`), cut);
    await writeFile(
      path.join(assetDir, `${name}.crop.txt`),
      [
        `asset: ${name}.png`,
        `source frame: ${source}.png`,
        `source sha256: ${sourceSha[1]}`,
        `cropped to: ${w}x${h} at ${x},${y} — the station's own canvas, as the source probe recorded it`,
        `asset sha256: ${sha(cut)}`,
        `frame: ${stats.colors} distinct colours, ${stats.dominantPct}% dominant`,
        '',
      ].join('\n'),
    );
    log(`crop ${name}: ${w}x${h} out of ${source} (${stats.colors} colours, sha=${sha(cut).slice(0, 12)})`);
    made.push({ asset: `${name}.png`, from: `${source}.png`, pixels: `${w}x${h}`, sha256: sha(cut) });
  }
  return made;
}

/**
 * K17.15: the rail's icons at 16 and 20 px, measured against each other.
 *
 * The audit is four claims, checked per station at both sizes, and every failure is named with the
 * number that broke it: the SVG is drawn at the size the token says; its centre sits on the button's
 * centre; the drawing's ink is centred inside its own 16-unit box, so scaling it cannot move it; and
 * the gap to the label is the same on every row, which is what makes a rail read as a column.
 *
 * It reads the two probes rather than the two pictures because the numbers are the claim, and writes
 * `rail-icons.diff.md` beside them so the finding travels with the frames.
 */
const GLYPH_TOLERANCE_PX = 0.5;
const INK_TOLERANCE_PX = 1;

function glyphRows(probeText) {
  const rows = [];
  for (const line of probeText.split('\n')) {
    const match = /^\s+(\S+)\s+\|\s+([\d.]+)x([\d.]+) at x=([\d.-]+)\s+\|\s+(-?[\d.]+)\s+\|\s+([\d.]+)\/([\d.]+)\/([\d.]+)\/([\d.]+)\s+\|\s+(-?[\d.]+)\s+\|\s+(\d+)$/.exec(line);
    if (match === null) continue;
    rows.push({
      station: match[1],
      w: Number(match[2]),
      h: Number(match[3]),
      x: Number(match[4]),
      dy: Number(match[5]),
      padL: Number(match[6]),
      padR: Number(match[7]),
      padT: Number(match[8]),
      padB: Number(match[9]),
      gap: Number(match[10]),
      paths: Number(match[11]),
    });
  }
  return rows;
}

async function auditIcons(dir) {
  const at16 = glyphRows(await readFile(path.join(dir, 'rail-icons-16.probe.txt'), 'utf8'));
  const at20 = glyphRows(await readFile(path.join(dir, 'rail-icons-20.probe.txt'), 'utf8'));
  if (at16.length === 0 || at20.length === 0) throw new Error('icons: a probe carries no glyph rows, so there is nothing to diff');
  const findings = [];
  const name = (one) => `${one.station}, ${one.w}x${one.h} px, gap ${one.gap} px, ink pad ${one.padL}/${one.padR}/${one.padT}/${one.padB}`;
  const gaps = new Set(at16.map((one) => one.gap));
  for (const [label, rows, size] of [['16 px', at16, 16], ['20 px', at20, 20]]) {
    for (const one of rows) {
      if (one.w !== size || one.h !== size) findings.push(`${label}: ${name(one)} — the SVG is not drawn at ${size} px`);
      if (Math.abs(one.dy) > GLYPH_TOLERANCE_PX) findings.push(`${label}: ${name(one)} — its centre is ${one.dy} px off the button's centre`);
      if (Math.abs(one.padL - one.padR) > INK_TOLERANCE_PX * (size / 16)) findings.push(`${label}: ${name(one)} — the ink is not centred horizontally in its box`);
      if (Math.abs(one.padT - one.padB) > INK_TOLERANCE_PX * (size / 16)) findings.push(`${label}: ${name(one)} — the ink is not centred vertically in its box`);
    }
  }
  if (gaps.size > 1) findings.push(`16 px: the label gap is not one number across the rail — ${[...gaps].sort((a, b) => a - b).join(', ')} px`);
  const rows = [];
  for (const one of at16) {
    const twin = at20.find((other) => other.station === one.station);
    rows.push(
      `| ${one.station} | ${one.w}x${one.h} @ ${one.gap} px | ${String(one.dy)} | ${one.padL}/${one.padR}/${one.padT}/${one.padB} | ` +
        `${twin === undefined ? 'missing' : `${twin.w}x${twin.h} @ ${twin.gap} px`} | ${twin === undefined ? 'missing' : String(twin.dy)} | ` +
        `${twin === undefined ? 'missing' : `${twin.padL}/${twin.padR}/${twin.padT}/${twin.padB}`} |`,
    );
  }
  const report = [
    '# Rail icons at 16 and 20 px',
    '',
    'Read from `rail-icons-16.probe.txt` and `rail-icons-20.probe.txt`, which were taken from the same',
    'rail in two windows with `--rail-glyph` set to each size and nothing else changed. The rule the',
    'audit applies per row: the SVG is drawn at the token size, its centre is on the button centre to',
    `within ${GLYPH_TOLERANCE_PX} px, and the drawing's ink is centred in its own box to within ${INK_TOLERANCE_PX} px,`,
    'so a glyph drawn off-centre cannot be fixed by resizing it.',
    '',
    '| Station | 16 px box, label gap | 16 px centre dy | 16 px ink pad L/R/T/B | 20 px box, gap | 20 px centre dy | 20 px ink pad |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    '## Misalignment',
    '',
    ...(findings.length === 0
      ? ['None. Every row is drawn at its size, centred on its button, with its ink centred in its own box, and the label gap is one number across the rail.']
      : findings.map((one) => `- ${one}`)),
    '',
  ].join('\n');
  await writeFile(path.join(dir, 'rail-icons.diff.md'), report);
  log(`icons: ${findings.length} misalignment(s) named in rail-icons.diff.md`);
  return { findings, rows: rows.length };
}

/**
 * K17.22: two runs' manifests, compared line for line.
 *
 * The pass is deterministic when the same scene draws the same window twice, so the comparable
 * artefact is the manifest: scene, pixels, colours, PNG hash, station, state and subject, with no
 * timestamp in it. A scene that photographs a live process — a command in flight, a run with a clock
 * beside each row — carries the process's own id or elapsed time in its pixels, so the comparison
 * names those separately instead of pretending the whole pass is a fixed image.
 */
async function compareManifests(first, second) {
  const one = (await readFile(first, 'utf8')).trim().split('\n');
  const two = (await readFile(second, 'utf8')).trim().split('\n');
  const byScene = (lines) => new Map(lines.map((line) => [line.split(' | ')[0], line]));
  const a = byScene(one);
  const b = byScene(two);
  const identical = [];
  const differing = [];
  for (const [scene, line] of a) {
    if (b.get(scene) === line) identical.push(scene);
    else differing.push({ scene, first: line, second: b.get(scene) ?? 'missing from the second run' });
  }
  const onlyInFirst = [...a.keys()].filter((scene) => !b.has(scene));
  log(`compare: ${identical.length} of ${a.size} frames are byte-identical between the two runs`);
  for (const one2 of differing) log(`  differs: ${one2.scene}`);
  return { frames: a.size, identical: identical.length, differing, onlyInFirst };
}

/* ===== Item 12: the kit as scrolled tiles, and a keyboard-focus pass ======= */

/**
 * The gallery, as tiles rather than as one frame.
 *
 * The owner's item 12 is one sentence about a picture: the `large` button is cut off at the frame
 * edge, and every specimen card has to be fully inside a captured frame. A single 1440x900 frame of
 * a 4,300-pixel page cannot hold 100 cards, so the current six gallery scenes were always going to
 * cut whichever card the fold landed on — and it landed on `button:large`, the last card of the
 * first section. Tiling is the fix, and the assertion below is what makes it a fix rather than a
 * bigger picture.
 *
 * Four sets, because the owner asked for two widths and both themes: 1440x900 and 1280x800, dark and
 * light. One focus pass at the primary size, because a ring is drawn from one token.
 */
const GALLERY_TILE_SETS = [
  { size: [1440, 900], label: '1440x900', theme: 'dark' },
  { size: [1440, 900], label: '1440x900', theme: 'light' },
  { size: [1280, 800], label: '1280x800', theme: 'dark' },
  { size: [1280, 800], label: '1280x800', theme: 'light' },
];
const FOCUS_SET = { size: [1440, 900], label: '1440x900', theme: 'dark' };
const GALLERY_DIR = path.resolve('docs/design/screens/gallery');

/**
 * The banner, made static for a tiled pass.
 *
 * `.gal-head` is `position: sticky; top: 0`, so in a scrolling window it paints over the top of the
 * document at every scroll offset. A tile taken under it loses that strip in every frame, and the
 * cards in a grid are only ~12 px apart — there is no boundary between two rows that leaves a whole
 * header-height of clear space above it. Making the banner static puts it in document order once, at
 * the top of the first tile, and everything below it is a card that a tile can hold whole. The page
 * is untouched: this is injected into the harness's own window, and the probe records it, so a frame
 * cannot claim a state the page was not in.
 */
const TILE_CSS = '.gal-head { position: static !important; }';

/** The controls a keyboard can reach, which is the set the focus pass tabs through. */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * One window with painting held, which is the rule at the top of this file: an offscreen window
 * stops delivering new pixels after its first few frames, so one window is one picture and a scene
 * that needs several pictures gets several windows.
 */
function freshWindow([width, height]) {
  const window = new BrowserWindow({
    width,
    height,
    useContentSize: true,
    show: false,
    backgroundColor: '#07080A',
    webPreferences: { offscreen: true, backgroundThrottling: false, preload, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  const webContents = window.webContents;
  webContents.setFrameRate(30);
  webContents.stopPainting();
  const state = { window, webContents, paints: 0, frame: null };
  webContents.on('paint', (_event, _dirty, image) => {
    state.paints++;
    state.frame = image.toPNG();
  });
  return state;
}

/** The page loaded and mounted, with the diagnostic hook and the tiling rule in place. */
async function loadGallery(state, theme) {
  await state.webContents.loadFile(indexFile, { hash: `gallery=${theme}` });
  await state.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
  await sleep(1600);
  await state.webContents.insertCSS(TILE_CSS);
  if (extraCss !== null) await state.webContents.insertCSS(extraCss);
  await sleep(200);
}

/**
 * The first frame after painting starts, which is the state the clicks left behind — and then, once
 * the raster has stopped moving, that frame.
 *
 * The clock is not the settle. Two runs of the same scene differed by eleven pixels of the rail's
 * glyph with identical geometry, which is a paint taken while the compositor still had one more
 * frame to give, so the guard here is the one this file already trusts: a frame whose paint count
 * has not moved for a quarter of a second is the frame the window is finished drawing. Bounded at
 * two seconds, and it says so rather than waiting forever.
 */
async function takeFrame(state, name) {
  state.webContents.startPainting();
  for (let waited = 0; state.frame === null && waited < 5000; waited += 100) await sleep(100);
  if (state.frame === null) throw new Error(`${name}: the window painted nothing after painting started`);
  for (let settled = 0; settled < 8; settled++) {
    const paints = state.paints;
    await sleep(250);
    if (state.paints === paints) break;
  }
  await sleep(SETTLE_MS);
  return state.frame;
}

/**
 * What the page is, measured once, in document coordinates: every specimen's box, every section's
 * range, the page's height and how far it scrolls. The scroll plan and the assertion are both read
 * off this, so neither of them is a guess about where the fold lands.
 */
function surveyScript() {
  return `(() => {
    const round = (n) => Math.round(n);
    const head = document.querySelector('[data-gallery-head]');
    const headBox = head === null ? null : head.getBoundingClientRect();
    return {
      width: window.innerWidth,
      height: window.innerHeight,
      pageHeight: round(document.documentElement.scrollHeight),
      maxScroll: Math.max(0, round(document.documentElement.scrollHeight - window.innerHeight)),
      scrolled: round(window.scrollY),
      header: headBox === null ? null : { height: round(headBox.height), position: getComputedStyle(head).position },
      sections: [...document.querySelectorAll('[data-gallery-section]')].map((node) => {
        const box = node.getBoundingClientRect();
        return {
          name: node.getAttribute('data-gallery-section'),
          title: (node.querySelector('.gal-section-title')?.textContent ?? '').trim(),
          top: round(box.top + window.scrollY),
          bottom: round(box.bottom + window.scrollY),
          specimens: node.querySelectorAll('[data-kit-specimen]').length,
        };
      }),
      specimens: [...document.querySelectorAll('[data-kit-specimen]')].map((node) => {
        const box = node.getBoundingClientRect();
        return {
          name: node.getAttribute('data-kit-component') + ':' + node.getAttribute('data-kit-state'),
          section: node.closest('[data-gallery-section]')?.getAttribute('data-gallery-section') ?? null,
          left: round(box.left),
          right: round(box.right),
          top: round(box.top + window.scrollY),
          bottom: round(box.bottom + window.scrollY),
        };
      }),
    };
  })()`;
}

/**
 * The scroll plan: a viewport-height step at a time, with each boundary pulled back to the gap above
 * any card that would otherwise straddle it.
 *
 * `exact` is the plan the brief first describes and the one that produced the owner's complaint: step
 * by the window's height and let the boundary fall where it lands. It is kept because it is the
 * negative control — the run records which specimens a plain step cuts, and that line is the
 * evidence the assertion below is not vacuous.
 */
function tilePlan(survey, exact) {
  const offsets = [0];
  const notes = [];
  while (offsets[offsets.length - 1] < survey.maxScroll) {
    const from = offsets[offsets.length - 1];
    let next = Math.min(from + survey.height, survey.maxScroll);
    if (!exact && next < survey.maxScroll) {
      const straddlers = survey.specimens.filter((one) => one.top < next && one.bottom > next);
      if (straddlers.length > 0) {
        const pulled = Math.min(...straddlers.map((one) => one.top)) - 1;
        if (pulled > from) {
          notes.push(`${next} pulled back to ${pulled} for ${straddlers.map((one) => one.name).join(', ')}`);
          next = pulled;
        } else {
          notes.push(`${next} kept: ${straddlers.map((one) => one.name).join(', ')} starts at or above ${from} and no boundary serves it`);
        }
      }
    }
    if (next <= from) next = Math.min(from + survey.height, survey.maxScroll);
    offsets.push(next);
  }
  return { offsets, notes };
}

/** Every specimen inside one tile, or the names of the ones that are not. */
function tileCoverage(survey, offsets) {
  const uncovered = survey.specimens.filter(
    (one) =>
      !offsets.some(
        (offset) =>
          one.top >= offset && one.bottom <= offset + survey.height && one.left >= 0 && one.right <= survey.width,
      ),
  );
  return { total: survey.specimens.length, covered: survey.specimens.length - uncovered.length, uncovered };
}

/** The page's own account of a tile: where it is scrolled to, what is in it, what is cut by its edge. */
function tileProbeScript(offset) {
  return `(() => {
    const round = (n) => Math.round(n);
    const whole = [];
    const cut = [];
    for (const node of document.querySelectorAll('[data-kit-specimen]')) {
      const box = node.getBoundingClientRect();
      if (box.bottom <= 0 || box.top >= window.innerHeight) continue;
      const name = node.getAttribute('data-kit-component') + ':' + node.getAttribute('data-kit-state');
      if (box.top >= 0 && box.bottom <= window.innerHeight) whole.push(name);
      else cut.push(name);
    }
    const head = document.querySelector('[data-gallery-head]');
    return {
      scrolled: round(window.scrollY),
      asked: ${offset},
      height: window.innerHeight,
      pageHeight: round(document.documentElement.scrollHeight),
      header: head === null ? null : getComputedStyle(head).position,
      sections: [...document.querySelectorAll('[data-gallery-section]')]
        .filter((node) => {
          const box = node.getBoundingClientRect();
          return box.bottom > 0 && box.top < window.innerHeight;
        })
        .map((node) => node.getAttribute('data-gallery-section')),
      whole,
      cut: [...new Set(cut)].sort(),
      horizontalOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`;
}

/** One tile: its own window, scrolled to its own offset, with the page's reading written beside it. */
async function captureTile(set, index, total, offset, outDir) {
  const name = `tile-${set.label}-${set.theme}-${String(index + 1).padStart(2, '0')}`;
  const state = freshWindow(set.size);
  try {
    await loadGallery(state, set.theme);
    const landed = await readPage(
      state.webContents,
      `(() => { window.scrollTo(0, ${offset}); return Math.round(window.scrollY); })()`,
      `${name}: the scroll onto its tile`,
    );
    if (landed !== offset) throw new Error(`${name}: asked the page for scroll ${offset} and it landed at ${landed}`);
    await sleep(400);
    const png = await takeFrame(state, name);
    const probe = await readPage(state.webContents, tileProbeScript(offset), `${name}: the tile probe`);
    noWindowOnScreen(`scene ${name}`, state.window);

    const stats = frameStats(nativeImage.createFromBuffer(png));
    if (stats.colors < 64 || stats.dominantPct > 98.5) {
      throw new Error(`scene ${name}: the frame carries ${stats.colors} colours, so it is not a rendered surface`);
    }
    log(
      `${name}: scroll ${probe.scrolled}, ${probe.whole.length} specimens whole, ${probe.cut.length} cut, ` +
        `sha=${sha(png).slice(0, 12)}, paints=${state.paints}`,
    );
    /**
     * A card can cross this frame's edge and still be held whole by the tile beside it — the plan
     * overlaps its tiles for exactly that reason — so this is a reading and not a failure. What would
     * be a failure is a card no tile holds, and that is asserted once per set in `tilePass`.
     */
    if (probe.cut.length > 0) log(`  crossing this tile's edge (whole in the next tile): ${probe.cut.join(', ')}`);

    const file = path.join(outDir, `${name}.png`);
    const probeFile = path.join(outDir, `${name}.probe.txt`);
    await writeFile(file, png);
    await writeFile(
      probeFile,
      [
        `scene: ${name}`,
        `image: ${path.relative(process.cwd(), file)}`,
        `pixels: ${stats.width}x${stats.height}`,
        `sha256: ${sha(png)}`,
        `frame: ${stats.colors} distinct colours, ${stats.dominantPct}% dominant`,
        `taken: ${new Date().toISOString()}`,
        '',
        `tile: ${index + 1} of ${total}`,
        `scroll: ${probe.scrolled} (asked ${probe.asked})`,
        `covers: ${probe.scrolled}–${probe.scrolled + probe.height} of ${probe.pageHeight} px`,
        `header: ${String(probe.header)} — a tiled pass does not paint the sticky banner over the content`,
        `sections: ${probe.sections.join(', ') || 'none'}`,
        `specimens whole in frame: ${probe.whole.length}`,
        `specimens crossing this tile's edge: ${probe.cut.join(', ') || 'none'}`,
        `horizontal overflow: ${probe.horizontalOverflow}px`,
        '',
        `whole: ${probe.whole.join(', ') || 'none'}`,
        '',
      ].join('\n'),
    );
    return {
      scene: name,
      file: path.relative(process.cwd(), file),
      probe,
      sha256: sha(png),
      ...stats,
      manifest: {
        scene: name,
        pixels: { w: stats.width, h: stats.height },
        colors: stats.colors,
        dominantPct: stats.dominantPct,
        sha256: sha(png),
        station: 'gallery',
        state: `tile@${probe.scrolled} of ${probe.pageHeight}`,
        subject: `${probe.whole.length}/${probe.cut.length}`,
        chars: probe.sections.length,
      },
    };
  } finally {
    await state.window.destroy();
  }
}

/** The survey window: it never paints, so it is a reading and not a picture. */
async function surveyGallery(set) {
  const state = freshWindow(set.size);
  try {
    await loadGallery(state, set.theme);
    const survey = await readPage(state.webContents, surveyScript(), `survey ${set.label} ${set.theme}`);
    noWindowOnScreen(`survey ${set.label} ${set.theme}`, state.window);
    return survey;
  } finally {
    await state.window.destroy();
  }
}

/**
 * A read of the page, with the thing that was being read in the error.
 *
 * Electron's own failure for a script that threw is "Script failed to execute, this normally means an
 * error was thrown", which names neither the script nor the reason. Every read in the gallery passes
 * goes through here so a failure says which one it was.
 */
async function readPage(webContents, script, what) {
  try {
    return await webContents.executeJavaScript(script);
  } catch (error) {
    throw new Error(`${what}: the page threw while it was being read — ${String(error?.message ?? error)}`);
  }
}

/**
 * What the keyboard is on: the focused element's own selector, its computed ring, and whether it is
 * inside the frame. The selector is built from the element up and read back with `querySelector`
 * before it is written down, so a name in a probe is a selector that resolves to that element.
 */
function focusProbeScript(sectionSelector) {
  return `(() => {
    /**
     * The page is read first and the keyboard second: a section with nothing focusable has no focused
     * element, and it still has to say whether its own frame holds it.
     */
    const visible = [...document.querySelectorAll('[data-gallery-section]')]
      .filter((node) => {
        const one = node.getBoundingClientRect();
        return one.bottom > 0 && one.top < window.innerHeight;
      })
      .map((node) => node.getAttribute('data-gallery-section'));
    const own = document.querySelector(${JSON.stringify(sectionSelector)});
    const ownBox = own === null ? null : own.getBoundingClientRect();
    const page = {
      scroll: Math.round(window.scrollY),
      height: window.innerHeight,
      sections: visible,
      sectionInFrame: ownBox === null ? null : ownBox.bottom > 0 && ownBox.top < window.innerHeight,
    };
    const active = document.activeElement;
    if (active === null || active === document.body) return { ...page, focused: null };
    const style = getComputedStyle(active);
    const parts = [];
    for (let node = active; node !== null && node !== document.body && node.parentElement !== null; node = node.parentElement) {
      const classes = [...node.classList].slice(0, 2).map((one) => '.' + one).join('');
      const siblings = [...node.parentElement.children].filter((one) => one.tagName === node.tagName);
      const ordinal = siblings.length > 1 ? ':nth-of-type(' + (siblings.indexOf(node) + 1) + ')' : '';
      parts.unshift(node.tagName.toLowerCase() + (node.id === '' ? '' : '#' + node.id) + classes + ordinal);
    }
    const selector = parts.join(' > ');
    const box = active.getBoundingClientRect();
    const section = active.closest('[data-gallery-section]');
    return {
      ...page,
      selector,
      resolves: (() => { try { return document.querySelector(selector) === active; } catch { return false; } })(),
      tag: active.tagName.toLowerCase(),
      text: (active.textContent ?? '').trim().replace(/\\s+/g, ' ').slice(0, 60),
      section: section === null ? null : section.getAttribute('data-gallery-section'),
      outline: style.outlineStyle === 'none' ? 'none' : style.outlineWidth + ' ' + style.outlineStyle + ' ' + style.outlineColor,
      outlineWidth: style.outlineWidth,
      outlineStyle: style.outlineStyle,
      outlineColor: style.outlineColor,
      outlineOffset: style.outlineOffset,
      ring: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0,
      inView: box.top >= 0 && box.bottom <= window.innerHeight,
      box: { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height) },
      focusVisible: (() => { try { return active.matches(':focus-visible'); } catch { return null; } })(),
    };
  })()`;
}

/**
 * One section, focused by keyboard, with the ring it draws.
 *
 * Focus is moved the way a person moves it — Tab presses through the real tab order — because
 * `:focus-visible` is a claim about the keyboard and `.focus()` is not the keyboard. The one fallback
 * is named in the probe when it is used, so a frame that shows a ring can say it was reached by Tab
 * and a frame that was not cannot pretend.
 */
async function captureFocus(set, section, index, total, outDir) {
  const name = `focus-${section.name}`;
  const state = freshWindow(set.size);
  try {
    await loadGallery(state, set.theme);
    const sectionSelector = `[data-gallery-section="${section.name}"]`;
    /**
     * A hidden window's document is not focused, and `:focus` does not match without it — measured
     * on this machine: with the same Tab presses, `document.hasFocus()` was false and the computed
     * outline was `none 3px`, and `webContents.focus()` changed neither. `window.focus()` on the
     * offscreen window gives the document focus and the ring appears (`solid 2px`), and the window is
     * still not visible afterwards, which the check below re-reads rather than trusting.
     *
     * So a keyboard-focus frame cannot be taken on this machine without it, and the probe records
     * what the page read so a frame is never mistaken for a ring the page drew while unfocused.
     */
    state.window.focus();
    const documentFocused = await readPage(state.webContents, 'document.hasFocus()', `${name}: whether the document took focus`);
    if (documentFocused !== true) throw new Error(`${name}: the document did not take focus, so no frame here can show a focus ring`);
    await sleep(120);
    const focusables = await readPage(state.webContents, `(() => {
      const root = document.querySelector(${JSON.stringify(sectionSelector)});
      if (root === null) return 0;
      return [...root.querySelectorAll(${JSON.stringify(FOCUSABLE)})].filter((one) => one.getClientRects().length > 0).length;
    })()`, `${name}: what a keyboard can reach in the section`);
    let presses = 0;
    let method = 'keyboard';
    if (focusables === 0) {
      method = 'none';
    } else {
      let reached = false;
      for (; presses < 400; presses++) {
        const inside = await readPage(state.webContents, `(() => {
          const root = document.querySelector(${JSON.stringify(sectionSelector)});
          const active = document.activeElement;
          return active !== null && active !== document.body && root !== null && root.contains(active);
        })()`, `${name}: whether focus is inside the section`);
        if (inside) {
          reached = true;
          break;
        }
        state.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' });
        state.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' });
        await sleep(6);
      }
      if (!reached) {
        method = 'programmatic';
        await readPage(state.webContents, `(() => {
          const root = document.querySelector(${JSON.stringify(sectionSelector)});
          root?.querySelector(${JSON.stringify(FOCUSABLE)})?.focus();
          return true;
        })()`, `${name}: the programmatic focus`);
      }
    }
    /**
     * The section at the top of the frame, then the focused control inside it: a section taller than
     * the window would take a frame of its heading and not of the thing the frame is named for.
     */
    const scrollLanded = await readPage(state.webContents, `(() => {
      const root = document.querySelector(${JSON.stringify(sectionSelector)});
      if (root === null) return 0;
      window.scrollTo(0, root.getBoundingClientRect().top + window.scrollY - 8);
      const active = document.activeElement;
      if (active !== null && active !== document.body) {
        const box = active.getBoundingClientRect();
        if (box.bottom > window.innerHeight) window.scrollTo(0, window.scrollY + box.bottom - window.innerHeight + 24);
        if (box.top < 0) window.scrollTo(0, window.scrollY + box.top - 24);
      }
      return Math.round(window.scrollY);
    })()`, `${name}: the scroll onto the section`);
    log(`${name}: scrolled to ${scrollLanded} for ${section.name}`);
    await sleep(500);
    const png = await takeFrame(state, name);
    const probe = await readPage(state.webContents, focusProbeScript(sectionSelector), `${name}: the focus probe`);
    noWindowOnScreen(`scene ${name}`, state.window);

    const stats = frameStats(nativeImage.createFromBuffer(png));
    if (stats.colors < 64 || stats.dominantPct > 98.5) {
      throw new Error(`scene ${name}: the frame carries ${stats.colors} colours, so it is not a rendered surface`);
    }
    log(
      `${name}: ${probe.focused === null ? 'nothing focused' : probe.selector} — ring ${String(probe.ring ? probe.outline + ' offset ' + probe.outlineOffset : 'none')}` +
        ` · ${method}${presses > 0 ? ` (${presses} tabs)` : ''} · sha=${sha(png).slice(0, 12)}`,
    );

    const file = path.join(outDir, `${name}.png`);
    const probeFile = path.join(outDir, `${name}.probe.txt`);
    await writeFile(file, png);
    await writeFile(
      probeFile,
      [
        `scene: ${name}`,
        `image: ${path.relative(process.cwd(), file)}`,
        `pixels: ${stats.width}x${stats.height}`,
        `sha256: ${sha(png)}`,
        `frame: ${stats.colors} distinct colours, ${stats.dominantPct}% dominant`,
        `taken: ${new Date().toISOString()}`,
        '',
        `section: ${section.name} — ${section.title}`,
        `focusable in section: ${focusables}`,
        `focused: ${String(probe.selector ?? 'none')}`,
        `selector resolves: ${String(probe.resolves ?? null)}`,
        `focused tag: ${String(probe.tag ?? 'none')} — ${String(probe.text ?? '')}`,
        `focus method: ${method}${presses > 0 ? ` · ${presses} Tab presses` : ''}`,
        `focus-visible: ${String(probe.focusVisible ?? null)}`,
        `outline: ${String(probe.outline ?? 'none')}`,
        `outline-offset: ${String(probe.outlineOffset ?? 'none')}`,
        `ring drawn: ${probe.focused === null ? 'no focus to draw one from' : String(probe.ring ?? false)}`,
        `document focused: ${String(documentFocused)} — a hidden window takes focus only because :focus needs it`,
        `focused in view: ${String(probe.inView ?? null)}`,
        `focused box: ${probe.box === undefined ? 'none' : `${probe.box.w}x${probe.box.h} at ${probe.box.x},${probe.box.y}`}`,
        `scrolled to: ${String(probe.scroll ?? null)}`,
        `sections in frame: ${(probe.sections ?? []).join(', ') || 'none'}`,
        `this section in frame: ${String(probe.sectionInFrame ?? null)}`,
        '',
      ].join('\n'),
    );
    return {
      scene: name,
      file: path.relative(process.cwd(), file),
      probe,
      method,
      focusables,
      scrolled: scrollLanded,
      sha256: sha(png),
      ...stats,
      manifest: {
        scene: name,
        pixels: { w: stats.width, h: stats.height },
        colors: stats.colors,
        dominantPct: stats.dominantPct,
        sha256: sha(png),
        station: 'gallery',
        state: `focus:${section.name}`,
        subject: `${method}:${probe.ring === true ? 'ring' : 'no ring'}`,
        chars: probe.text === undefined ? 0 : String(probe.text).length,
      },
    };
  } finally {
    await state.window.destroy();
  }
}

/**
 * The tiling pass, over every set, and its two assertions.
 *
 * The assertion the owner's item asks for is the first one: every specimen's box lies fully inside
 * some tile, so no card is ever cut by a frame edge. The second is the same claim read per tile — a
 * tile that has a card crossing its own edge is a frame with a cut in it, whether or not some other
 * tile also holds the card — and a failure of either names the card, because the fix belongs to the
 * kit's layout and not to this harness.
 */
async function tilePass(outDir, { exact = false } = {}) {
  const results = [];
  const findings = [];
  for (const set of GALLERY_TILE_SETS) {
    const survey = await surveyGallery(set);
    const { offsets, notes } = tilePlan(survey, exact);
    const covered = tileCoverage(survey, offsets);
    const plain = tileCoverage(survey, tilePlan(survey, true).offsets);
    log(
      `tiles: ${set.label} ${set.theme} — ${survey.specimens.length} specimens over ${survey.pageHeight} px in ${offsets.length} tiles, ` +
        `header ${String(survey.header?.position)}, step ${survey.height} px${exact ? ' exactly' : ''}`,
    );
    for (const note of notes) log(`tiles: ${set.label} ${set.theme} — boundary ${note}`);
    log(`tiles: ${set.label} ${set.theme} — ${covered.covered} of ${covered.total} specimens lie fully inside a tile`);
    if (plain.uncovered.length > covered.uncovered.length) {
      log(
        `tiles: ${set.label} ${set.theme} — a plain ${survey.height} px step would have cut ` +
          `${plain.uncovered.length}: ${plain.uncovered.map((one) => one.name).join(', ')}`,
      );
    }
    for (const one of covered.uncovered) {
      findings.push({ set: `${set.label} ${set.theme}`, specimen: one.name, why: 'no tile holds it whole' });
    }
    for (const [index, offset] of offsets.entries()) {
      const result = await captureTile(set, index, offsets.length, offset, outDir);
      results.push(result);
      /**
       * The guard from the top of this file, applied to tiles: two frames with the same bytes are one
       * frame written twice, and the second is not evidence of a second part of the page.
       */
      const twin = results.find((entry) => entry !== result && entry.sha256 === result.sha256);
      if (twin !== undefined) {
        throw new Error(`scene ${result.scene} produced the same bytes as ${twin.scene}: the frame did not change, so neither is evidence`);
      }
    }
  }
  return { results, findings };
}

/** The focus pass: one frame per section, and the ring read off the live page for each. */
async function focusPass(outDir) {
  const survey = await surveyGallery(FOCUS_SET);
  const results = [];
  const noRing = [];
  const nothingToFocus = [];
  log(`focus: ${survey.sections.length} sections at ${FOCUS_SET.label} ${FOCUS_SET.theme}`);
  for (const [index, section] of survey.sections.entries()) {
    const result = await captureFocus(FOCUS_SET, section, index, survey.sections.length, outDir);
    results.push(result);
    if (result.focusables === 0) nothingToFocus.push(section.name);
    else if (result.probe.ring !== true) noRing.push(`${section.name} (${String(result.probe.selector)})`);
    /**
     * A frame is named for the control it shows, so a frame whose control is outside it is a picture
     * of the wrong thing. A section nothing can focus has no control to be outside, and is reported
     * by name instead — that is a finding about the kit, not a broken harness.
     */
    if (result.focusables > 0 && result.probe.inView !== true) {
      throw new Error(`focus-${section.name}: the control this frame is named for is not inside the frame`);
    }
    /**
     * The guard from the top of the file, with the one exception this pass needs: the page's last two
     * sections share a viewport, so with nothing focused in either their frames are the same picture
     * and saying so is the truth. When either frame holds a focused control and the bytes are still
     * equal, the ring did not repaint — that is the stale compositor this guard exists for.
     */
    const twin = results.find((entry) => entry !== result && entry.sha256 === result.sha256);
    if (twin !== undefined) {
      if (result.probe.focused !== null || twin.probe.focused !== null) {
        throw new Error(`scene ${result.scene} produced the same bytes as ${twin.scene} with a control focused: the ring did not reach the frame`);
      }
      log(`focus-${section.name}: the same frame as ${twin.scene} — nothing focused in either, and both sections share the last viewport`);
    }
    if (result.probe.sectionInFrame !== true) {
      throw new Error(
        `focus-${section.name}: this section is not inside its own frame (scrolled to ${String(result.probe.scroll)}, ` +
          `section in frame ${String(result.probe.sectionInFrame)}, sections visible ${(result.probe.sections ?? []).join('/')})`,
      );
    }
  }
  if (nothingToFocus.length > 0) log(`focus: ${nothingToFocus.length} section(s) hold nothing a keyboard can reach: ${nothingToFocus.join(', ')}`);
  if (noRing.length > 0) log(`focus: ${noRing.length} section(s) show no ring: ${noRing.join(', ')}`);
  else log(`focus: every section with a control shows a ring`);
  return { results, noRing, nothingToFocus };
}

/**
 * Two passes, one filename apart.
 *
 * `--tag before` and `--tag after` run both gallery passes into `docs/design/screens/gallery/<tag>/`
 * with the same scene names, so a pair is the same name in two folders. What is compared is the
 * pixels: a count of the ones that differ and the box they fall in. It is not a verdict — a frame
 * that differs may be the fix or may be a font that landed a pixel left — and the file says so.
 */
function frameDiff(beforePng, afterPng) {
  const one = nativeImage.createFromBuffer(beforePng);
  const two = nativeImage.createFromBuffer(afterPng);
  const a = one.getSize();
  const b = two.getSize();
  if (a.width !== b.width || a.height !== b.height) {
    return { changed: null, box: null, note: `pixels differ: ${a.width}x${a.height} against ${b.width}x${b.height}` };
  }
  const left = one.toBitmap();
  const right = two.toBitmap();
  let changed = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  for (let i = 0; i + 3 < left.length && i + 3 < right.length; i += 4) {
    if (left[i] === right[i] && left[i + 1] === right[i + 1] && left[i + 2] === right[i + 2] && left[i + 3] === right[i + 3]) continue;
    changed++;
    const pixel = i / 4;
    const x = pixel % a.width;
    const y = Math.floor(pixel / a.width);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return {
    changed,
    box: changed === 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 },
    note: null,
  };
}

async function writePairs(dir) {
  const before = path.join(dir, 'before');
  const after = path.join(dir, 'after');
  const scenes = async (folder) => {
    const manifest = path.join(folder, 'manifest.txt');
    if (!existsSync(manifest)) throw new Error(`pair: ${manifest} is missing, so there is no list of scenes to pair`);
    return (await readFile(manifest, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => line.split(' | ')[0])
      .filter((name) => name !== '');
  };
  const one = await scenes(before);
  const two = await scenes(after);
  const all = [...new Set([...one, ...two])];
  const rows = [];
  let identical = 0;
  let both = 0;
  for (const scene of all) {
    const a = path.join(before, `${scene}.png`);
    const b = path.join(after, `${scene}.png`);
    if (!existsSync(a) || !existsSync(b)) {
      rows.push({ scene, line: `${scene} | ${existsSync(a) ? 'present' : 'missing'} | ${existsSync(b) ? 'present' : 'missing'} | — | only in ${existsSync(a) ? 'before' : 'after'}` });
      continue;
    }
    both++;
    const [pa, pb] = await Promise.all([readFile(a), readFile(b)]);
    const diff = frameDiff(pa, pb);
    if (diff.changed === 0) identical++;
    rows.push({
      scene,
      line: `${scene} | ${sha(pa).slice(0, 16)} | ${sha(pb).slice(0, 16)} | ${diff.changed === null ? 'size' : String(diff.changed)} | ${
        diff.box === null ? (diff.note ?? 'none') : `${diff.box.x},${diff.box.y} ${diff.box.w}x${diff.box.h}`
      }`,
    });
  }
  const report = [
    '# Before and after, one filename apart',
    '',
    'Every scene in `before/` and `after/`, taken by `scripts/capture-surface.mjs --tag before` and',
    '`--tag after`. Each line carries both frames, both PNG hashes, how many pixels differ between them',
    'and the box those pixels fall in. It is a measurement and not a verdict: a difference may be the',
    'fix the frame was taken to show, or a font that landed a pixel to the left, and nothing here can',
    'tell which.',
    '',
    `Scenes in both: ${both}. Byte-identical: ${identical}. Differing: ${both - identical}.`,
    '',
    '| scene | before sha256 | after sha256 | pixels changed | bounding box (x,y w×h) |',
    '| --- | --- | --- | --- | --- |',
    ...rows.map((row) => row.line),
    '',
  ].join('\n');
  const file = path.join(dir, 'pair.txt');
  await writeFile(file, report);
  log(`pair: ${both} scenes in both, ${identical} byte-identical, ${both - identical} differing — ${path.relative(process.cwd(), file)}`);
  return { scenes: both, identical, differing: both - identical };
}

/**
 * Both gallery passes into one folder, which is what a tag is.
 *
 * The whole of the owner's set is this call: tiled frames at both widths and both themes, and a focus
 * frame per section. A tag writes a manifest of its own beside the frames, so `--pair` can hold the
 * two runs against each other without knowing anything about when either was taken.
 */
async function taggedPass(tag, { exact = false } = {}) {
  const dir = path.join(GALLERY_DIR, tag);
  await mkdir(dir, { recursive: true });
  const tiles = await tilePass(dir, { exact });
  const focus = await focusPass(dir);
  const written = [...tiles.results, ...focus.results];
  const manifest = written.map(manifestLine);
  await writeFile(path.join(dir, 'manifest.txt'), `${manifest.join('\n')}\n`);
  console.log(manifest.join('\n'));
  if (tiles.findings.length > 0) {
    console.error(
      `capture-surface: ${tiles.findings.length} specimen(s) are not held whole by a tile: ` +
        tiles.findings.map((one) => `${one.specimen} (${one.set}, ${one.why})`).join('; '),
    );
  }
  if (tag === 'after' && existsSync(path.join(GALLERY_DIR, 'before', 'manifest.txt'))) await writePairs(GALLERY_DIR);
  return { dir, written: written.length, findings: tiles.findings, noRing: focus.noRing, nothingToFocus: focus.nothingToFocus };
}

/** The exit code a gallery pass earns: 0 clean, 3 a finding in the kit that a frame names. */
function galleryExit({ findings = [], noRing = [] } = {}) {
  return findings.length === 0 && noRing.length === 0 ? 0 : 3;
}

app.whenReady().then(async () => {
  /** Launch: a scene that saves a file (Save image) writes it beside its frame, never into a dialog. */
  session.defaultSession.on('will-download', (_event, item) => {
    item.setSavePath(path.join(outputDir, `download-${item.getFilename()}`));
  });
  const written = [];
  try {
    await mkdir(outputDir, { recursive: true });
    /**
     * The gate the whole machine depends on, checked before the first picture and printed in the
     * application's own words so a log can be read by eye:
     *
     *   kepler-window: hidden true · visible false · windows 0 · ipc-only true
     *
     * `hidden true` and `ipc-only true` are set in this file, not inherited from the caller, so a run
     * started by hand cannot miss them. `windows 0` is read from the process — the application boots
     * with `KEPLER_IPC_ONLY` and opens nothing — and `visible false` is every window's own answer.
     * With `IPC_ONLY` the application makes no window, so it never reaches the line its own boot
     * prints; this is that line, printed from state this process has just read, and the run exits
     * non-zero without it rather than writing a frame nobody can vouch for.
     */
    const bootWindows = BrowserWindow.getAllWindows().filter((window) => !window.isDestroyed());
    const hidden = process.env['KEPLER_HIDDEN'] === '1';
    const ipcOnly = process.env['KEPLER_IPC_ONLY'] === '1';
    const visible = bootWindows.filter((window) => window.isVisible()).length;
    log(`kepler-window: hidden ${String(hidden)} · visible ${String(visible > 0)} · windows ${bootWindows.length} · ipc-only ${String(ipcOnly)}`);
    if (!hidden || !ipcOnly) throw new Error('this harness must set KEPLER_HIDDEN=1 and KEPLER_IPC_ONLY=1 in its own source before the application boots');
    if (bootWindows.length !== 0) throw new Error(`${bootWindows.length} window(s) exist before any scene ran: the application booted its own, which this machine does not allow`);
    noWindowOnScreen('boot', null);
    if (process.argv[2] === '--compare') {
      const result = await compareManifests(process.argv[3], process.argv[4]);
      console.log(JSON.stringify(result, null, 2));
      await rm(USER_DATA, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
      app.exit(result.differing.length === 0 && result.onlyInFirst.length === 0 ? 0 : 2);
      return;
    }
    if (process.argv[2] === '--icons') {
      const audit = await auditIcons(outputDir);
      console.log(JSON.stringify(audit, null, 2));
      await rm(USER_DATA, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
      app.exit(0);
      return;
    }
    if (process.argv[2] === '--crop') {
      /**
       * Home, Code and Train: the three stations whose canvas carries a screen in this build. Data,
       * Project, Visualise, Replay and Evaluate open on an empty state here, and a crop of 218 pixels
       * of empty state is not a demo screen — the crop says what the window shows, not what a landing
       * page would like it to show.
       */
      const made = await cropDemoScreens(
        ['station-loop-1440x900', 'station-code-1440x900', 'station-train-1440x900'],
        ['demo-screen-loop', 'demo-screen-code', 'demo-screen-train'],
        outputDir,
      );
      console.log(JSON.stringify({ cropped: made }, null, 2));
      await rm(USER_DATA, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
      app.exit(0);
      return;
    }
    /**
     * Item 12: the kit as tiles and the focus pass.
     *
     *   --tag before|after   both passes into docs/design/screens/gallery/<tag>/, and after also
     *                        writes pair.txt against before when that set exists
     *   --tiles [dir]        the tiling pass alone, into docs/design/screens/gallery/tiles by default
     *   --focus [dir]        the focus pass alone, into docs/design/screens/gallery/focus
     *   --pair               pair.txt from the two tagged sets
     *
     * `--exact` holds the scroll plan to plain viewport-height steps instead of pulling each boundary
     * into the gap above the card that would straddle it. It exists to be the negative control: it is
     * the plan that cuts the owner's `large` button, and a run of it is how the assertion below is
     * shown to fail on a frame edge rather than pass on every input.
     */
    const galleryMode = ['--tag', '--tiles', '--focus', '--pair'].includes(process.argv[2]);
    if (galleryMode) {
      const mode = process.argv[2];
      const exact = process.argv.includes('--exact');
      if (mode === '--pair') {
        const paired = await writePairs(GALLERY_DIR);
        console.log(JSON.stringify(paired, null, 2));
        await rm(USER_DATA, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
        app.exit(0);
        return;
      }
      if (mode === '--tag') {
        const tag = process.argv[3];
        if (tag !== 'before' && tag !== 'after') throw new Error('--tag takes before or after, so a pair is the same scene name in two folders');
        const result = await taggedPass(tag, { exact });
        await rm(USER_DATA, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
        app.exit(galleryExit({ findings: result.findings, noRing: result.noRing }));
        return;
      }
      const fallback = path.join(GALLERY_DIR, mode === '--tiles' ? 'tiles' : 'focus');
      const out = path.resolve(process.argv[3] === undefined || process.argv[3].startsWith('--') ? fallback : process.argv[3]);
      await mkdir(out, { recursive: true });
      if (mode === '--tiles') {
        const tiles = await tilePass(out, { exact });
        await writeFile(path.join(out, 'manifest.txt'), `${tiles.results.map(manifestLine).join('\n')}\n`);
        console.log(JSON.stringify({ tiles: tiles.results.length, findings: tiles.findings }, null, 2));
        await rm(USER_DATA, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
        app.exit(galleryExit({ findings: tiles.findings }));
        return;
      }
      const focus = await focusPass(out);
      await writeFile(path.join(out, 'manifest.txt'), `${focus.results.map(manifestLine).join('\n')}\n`);
      console.log(JSON.stringify({ sections: focus.results.length, noRing: focus.noRing, nothingToFocus: focus.nothingToFocus }, null, 2));
      await rm(USER_DATA, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
      app.exit(galleryExit({ noRing: focus.noRing }));
      return;
    }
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
    /**
     * The pass, printed and kept, so a rerun can be diffed against it line for line. A partial run
     * (two scenes at one size, say) replaces own its lines and keeps every other frame's: the file is
     * the gallery's index, not this command's transcript.
     */
    const manifest = written.map(manifestLine);
    const replaced = new Set(manifest.map((line) => line.split(' | ')[0]));
    const existing = await readFile(manifestFile, 'utf8').catch(() => '');
    const kept = existing
      .split('\n')
      .filter((line) => line.trim() !== '' && !replaced.has(line.split(' | ')[0]));
    await writeFile(manifestFile, `${[...kept, ...manifest].join('\n')}\n`);
    console.log(manifest.join('\n'));
    console.log(JSON.stringify({ written: written.length, manifest: path.relative(process.cwd(), manifestFile) }));
    await rm(USER_DATA, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
    app.exit(0);
  } catch (error) {
    console.error(`capture-surface: failed: ${String(error?.stack ?? error)}`);
    await rm(USER_DATA, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
    app.exit(1);
  }
});
