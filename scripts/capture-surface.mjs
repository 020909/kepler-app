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
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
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

const SCENES = {
  ...STATION_SCENES,
  ...GALLERY_SCENES,
  /**
   * The shell at 200%, which is the width question the zoom asks. The shell at 1280 and 1440 is
   * `station-loop-1280x800` and `station-loop-1440x900`: Home is the station the window opens on, so
   * a separate scene for the same view would be one picture under two names.
   */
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
      stationTitle: text('.station-title'),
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
    for (let waited = 0; frame === null && waited < 5000; waited += 100) await sleep(100);
    if (frame === null) throw new Error(`scene ${name}: the window painted nothing after painting started`);
    /** Let the first frame settle into the composed one before the probe and the picture are taken. */
    await sleep(SETTLE_MS);

    const probe = await webContents.executeJavaScript(readProbe(scene.rows, scene.heading, scene.panel, scene.subject, scene.glyphs));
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
    await writeFile(probeFile, lines.join('\n'));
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

app.whenReady().then(async () => {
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
    /** The pass, printed and kept, so a rerun can be diffed against it line for line. */
    const manifest = written.map(manifestLine);
    await writeFile(manifestFile, `${manifest.join('\n')}\n`);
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
