#!/usr/bin/env node
/**
 * The comparison's own side: the four primitives, cropped from the gallery at 1440x900 dark, at 1x,
 * with the rectangle of each crop and the computed style it was cropped at written beside it.
 *
 * This exists because the first cut of `docs/design/references/*-ours.png` was made by a script that
 * was not committed, so when L27 moved the kit — the button label to 14, the field to a search field
 * with a leading mark, the table to a row action, the menu to a header band — nobody could re-cut the
 * pictures from the kit that ships. That is the failure this file is the answer to: a picture whose
 * rectangle and whose numbers live in a file is a picture a later lane can re-take, and a picture cut
 * by hand is an artefact that goes stale in silence.
 *
 * The method is `scripts/capture-surface.mjs`'s and it is not repeated loosely: a hidden window does
 * not composite, so the pixels come from the `paint` event with painting held (`stopPainting`) until
 * the scene is ready, and the first frame after `startPainting` is the one that is written. The run
 * fails rather than writing a frame that is one colour, and it prints every line a person needs to
 * check the picture against the numbers:
 *
 *   KEPLER_IPC_ONLY=1 ~/.capy/work/kepler-mutex.sh l27-references \
 *     npx electron scripts/capture-references.mjs [outDir]
 *
 * Output is one PNG per primitive in `docs/design/references/` and one frame plus probe per section in
 * `docs/design/references/frames/`, plus `manifest.txt` naming every crop's rectangle and the sha256
 * of the frame it was cut from.
 */
import { app, BrowserWindow, nativeImage } from 'electron';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

process.env['KEPLER_IPC_ONLY'] = '1';

const USER_DATA = path.join(os.tmpdir(), `kepler-references-${process.pid}`);
app.setPath('userData', USER_DATA);
app.disableHardwareAcceleration();

const HOME = process.env.HOME ?? '';
const outputDir = path.resolve(process.argv[2] ?? 'docs/design/references');
/**
 * One primitive per process, when a run asks for one: a second window in the same app came back
 * `ERR_FAILED` on load on this Mac, and a harness that cannot open two windows in a row is a harness
 * that takes one scene per app rather than a harness that guesses why.
 */
const ONLY = process.argv.slice(3);
const framesDir = path.join(outputDir, 'frames');
const root = path.resolve(import.meta.dirname, '..');
const indexFile = path.join(root, 'out/renderer/index.html');
const SETTLE_MS = 1200;
const LOAD_SETTLE_MS = 1400;

/**
 * A destroyed window is the last window, and Electron quits the app when the last one closes: the
 * first version of this file lost every crop after the first because the run ended at the destroy
 * rather than at `app.exit(0)`. The harness owns its lifetime, so the default quit is refused.
 */
app.on('window-all-closed', () => {});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (line) => process.stdout.write(`${line}\n`);
const sha = (buffer) => createHash('sha256').update(buffer).digest('hex');

/**
 * What each crop is, and which specimen in the anchored section it is cut from.
 *
 * The button is the **large** primary rather than the default one: the default is 28 px tall since
 * item 6 and Vercel's is 32, and a comparison at "the same zoom" of two different heights would be a
 * picture arguing with its own caption. `large` is the 32 px control the section actually compares.
 */
const CROPS = [
  {
    primitive: 'button',
    anchor: 'button',
    state: 'large',
    caption: 'the `large` primary',
    measure: (nodes) => nodes[0],
  },
  { primitive: 'input', anchor: 'input', state: 'focus', caption: 'the `focus` specimen' },
  { primitive: 'table', anchor: 'table', state: 'default', caption: 'the `default` specimen' },
  { primitive: 'menu', anchor: 'menu', state: 'checked', caption: 'the `checked` specimen' },
];

/** Every specimen rectangle in the anchored section, plus the numbers this lane's table cites. */
function readProbe(anchor) {
  return `(() => {
    const section = document.getElementById('gal-${anchor}');
    if (section === null) return { error: 'no section' };
    const px = (el, prop) => getComputedStyle(el).getPropertyValue(prop).trim();
    const rects = [];
    for (const figure of section.querySelectorAll('[data-kit-specimen]')) {
      const box = figure.getBoundingClientRect();
      rects.push({
        state: figure.getAttribute('data-kit-state') ?? '',
        x: Math.round(box.x),
        y: Math.round(box.y),
        w: Math.round(box.width),
        h: Math.round(box.height),
      });
    }
    const sectionTitle = section.querySelector('.gal-section-title')?.textContent?.trim() ?? null;
    const out = {
      title: document.querySelector('.gal-title')?.textContent?.trim() ?? null,
      theme: document.documentElement.getAttribute('data-theme') ?? null,
      anchor: '${anchor}',
      sectionTitle,
      rects,
      measures: {},
    };
    const first = section.querySelector('[data-kit-specimen]');
    const node = (state, selector) => {
      const figure = [...section.querySelectorAll('[data-kit-specimen]')].find((f) => f.getAttribute('data-kit-state') === state);
      return figure?.querySelector(selector) ?? null;
    };
    if ('${anchor}' === 'button') {
      const large = node('large', '.k-btn');
      const primary = node('primary', '.k-btn');
      const pressed = node('primary-pressed', '.k-btn');
      const hover = node('primary-hover', '.k-btn');
      const read = (el) => el === null ? null : {
        height: px(el, 'height'),
        paddingLeft: px(el, 'padding-left'),
        fontSize: px(el, 'font-size'),
        fontWeight: px(el, 'font-weight'),
        background: px(el, 'background-color'),
        color: px(el, 'color'),
        radius: px(el, 'border-top-left-radius'),
      };
      out.measures = { large: read(large), primary: read(primary), hover: read(hover), pressed: read(pressed) };
    }
    if ('${anchor}' === 'input') {
      const focus = node('focus', '.k-input');
      const search = node('search', '.k-input');
      const icon = node('search', '.k-field-icon svg');
      const read = (el) => el === null ? null : {
        height: px(el, 'height'),
        paddingLeft: px(el, 'padding-left'),
        fontSize: px(el, 'font-size'),
        background: px(el, 'background-color'),
        borderColor: px(el, 'border-top-color'),
        type: el.getAttribute('type'),
      };
      out.measures = {
        focus: read(focus),
        search: read(search),
        searchIcon: icon === null ? null : {
          width: icon.getAttribute('width'),
          strokeWidth: icon.getAttribute('stroke-width'),
          left: icon.parentElement === null ? null : px(icon.parentElement, 'left'),
        },
      };
    }
    if ('${anchor}' === 'table') {
      const row = node('default', 'tbody tr');
      const head = node('default', 'thead th');
      const cell = node('default', 'tbody td');
      const action = node('row-actions', '.k-table-action');
      const read = (el) => el === null ? null : {
        height: px(el, 'height'),
        paddingLeft: px(el, 'padding-left'),
        fontSize: px(el, 'font-size'),
        background: px(el, 'background-color'),
      };
      out.measures = {
        row: read(row),
        header: read(head),
        cell: read(cell),
        action: action === null ? null : {
          width: px(action, 'width'),
          paddingLeft: px(action, 'padding-left'),
          textAlign: px(action, 'text-align'),
          cells: action.parentElement === null ? null : action.parentElement.children.length,
        },
        rowHeightToken: px(document.documentElement, '--row-height'),
      };
    }
    if ('${anchor}' === 'menu') {
      const menu = node('checked', '.k-menu');
      const item = node('checked', '.k-menu-item');
      const head = node('header', '.k-menu-head');
      const read = (el) => el === null ? null : {
        height: px(el, 'height'),
        paddingLeft: px(el, 'padding-left'),
        fontSize: px(el, 'font-size'),
        background: px(el, 'background-color'),
        width: px(el, 'width'),
      };
      out.measures = {
        menu: read(menu),
        item: read(item),
        head: read(head),
        headMeta: head === null ? null : {
          family: px(head.querySelector('.k-menu-head-meta'), 'font-family'),
          variant: px(head.querySelector('.k-menu-head-meta'), 'font-variant-numeric'),
        },
      };
    }
    out.textLength = (section.textContent ?? '').trim().length;
    return out;
  })()`;
}

function frameStats(image) {
  const size = image.getSize();
  const bitmap = image.toBitmap();
  const seen = new Map();
  let total = 0;
  for (let i = 0; i < bitmap.length; i += 4) {
    const key = `${String(bitmap[i])},${String(bitmap[i + 1])},${String(bitmap[i + 2])}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
    total++;
  }
  let dominant = 0;
  for (const count of seen.values()) dominant = Math.max(dominant, count);
  return { width: size.width, height: size.height, colors: seen.size, dominantPct: (dominant / total) * 100 };
}

function noWindowOnScreen(name, window) {
  const open = BrowserWindow.getAllWindows().filter((next) => !next.isDestroyed());
  const visible = open.filter((next) => next.isVisible());
  const line =
    `kepler-window: hidden ${String(!window.isVisible())} · visible ${String(visible.length > 0)} · ` +
    `windows ${String(open.length - 1)} · ipc-only true`;
  log(`${name}: ${line}`);
  if (window.isVisible()) throw new Error(`${name}: a window is visible on the owner's screen`);
}

async function click(webContents, selector) {
  const done = await webContents.executeJavaScript(
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (el === null) return false; el.click(); return true; })()`,
  );
  if (!done) throw new Error(`no ${selector} to click`);
}

async function capture(crop, sequence) {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    useContentSize: true,
    show: false,
    backgroundColor: '#07080A',
    webPreferences: {
      offscreen: true,
      backgroundThrottling: false,
      preload: path.join(root, 'out/preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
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

  let png = null;
  try {
    const hash = `gallery=dark&anchor=${crop.anchor}&adopt=none`;
    await window.loadFile(indexFile, { hash });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await sleep(LOAD_SETTLE_MS);
    /** The section's own anchor is what makes the crop's page coordinates its rectangle. */
    const scrolled = await webContents.executeJavaScript(
      `(() => { const s = document.getElementById('gal-${crop.anchor}'); if (s === null) return false; s.scrollIntoView({ block: 'start' }); return true; })()`,
    );
    if (!scrolled) throw new Error(`no #gal-${crop.anchor} section`);
    await sleep(SETTLE_MS);

    webContents.startPainting();
    for (let waited = 0; frame === null && waited < 5000; waited += 100) await sleep(100);
    if (frame === null) throw new Error(`${crop.primitive}: the window painted nothing after painting started`);
    await sleep(SETTLE_MS);

    const probe = await webContents.executeJavaScript(readProbe(crop.anchor));
    if (probe.error !== undefined) throw new Error(`${crop.primitive}: ${String(probe.error)}`);
    png = frame;
    const image = nativeImage.createFromBuffer(png);
    const stats = frameStats(image);
    /**
     * A hidden window on this Mac does not repaint, so a frame that is one colour is the failure this
     * method exists for — never written, always thrown.
     */
    if (stats.colors < 64 || stats.dominantPct > 98.5) {
      throw new Error(
        `${crop.primitive}: ${String(stats.colors)} colours, ${stats.dominantPct.toFixed(1)}% dominant — not a rendered surface`,
      );
    }

    const rect = probe.rects.find((next) => next.state === crop.state);
    if (rect === undefined) {
      throw new Error(`${crop.primitive}: no specimen ${crop.state} in #gal-${crop.anchor} (read ${probe.rects.map((next) => next.state).join(', ')})`);
    }
    if (rect.w === 0 || rect.h === 0) throw new Error(`${crop.primitive}: specimen ${crop.state} has no box`);
    /**
     * Hiding the rest of the page is not needed: the crop is the specimen's own rectangle, read off
     * the live page at this frame, so the picture is exactly the box the numbers describe.
     */
    const cut = image.crop({ x: rect.x, y: rect.y, width: rect.w, height: rect.h });
    noWindowOnScreen(`${crop.primitive}`, window);

    const frameName = `gallery-${crop.anchor}-1440x900-dark`;
    const frameFile = path.join(framesDir, `${frameName}.png`);
    const probeFile = path.join(framesDir, `${frameName}.probe.txt`);
    await writeFile(frameFile, png);
    const lines = [
      `scene: ${frameName}`,
      `image: ${path.relative(process.cwd(), frameFile)}`,
      `pixels: ${String(stats.width)}x${String(stats.height)}`,
      `sha256: ${sha(png)}`,
      `frame: ${String(stats.colors)} distinct colours, ${stats.dominantPct.toFixed(1)}% dominant`,
      `taken: ${new Date().toISOString()}`,
      '',
      `anchor: ${crop.anchor}`,
      `section title: ${String(probe.sectionTitle)}`,
      `gallery theme: ${String(probe.theme)}`,
      `specimens: ${String(probe.rects.length)}`,
      `text length: ${probe.textLength}`,
      `paints: ${paints}`,
      '',
      'specimen rectangles (CSS px, page coordinates as drawn in the frame):',
      ...probe.rects.map((next) => `  ${next.state.padEnd(16)} x=${String(next.x).padStart(5)} y=${String(next.y).padStart(4)} w=${String(next.w).padStart(4)} h=${String(next.h).padStart(4)}`),
      '',
      `measures: ${JSON.stringify(probe.measures, null, 2)}`,
      '',
    ];
    await writeFile(probeFile, lines.join('\n'));

    const cropFile = path.join(outputDir, `${crop.primitive}-ours.png`);
    await writeFile(cropFile, cut.toPNG());
    log(
      `references: ${crop.primitive}-ours.png ${String(rect.w)}x${String(rect.h)} at ${String(rect.x)},${String(rect.y)} ` +
        `from ${frameName} sha=${sha(png).slice(0, 12)}, ${crop.caption}`,
    );
    return {
      primitive: crop.primitive,
      anchor: crop.anchor,
      state: crop.state,
      rect,
      frame: frameName,
      frameSha: sha(png),
      cropSha: sha(cut.toPNG()),
      measures: probe.measures,
      sequence,
    };
  } finally {
    if (!window.isDestroyed()) window.destroy();
  }
}

async function main() {
  if (!indexFile.includes('out/renderer')) throw new Error('this harness reads the built renderer, not the source');
  await mkdir(framesDir, { recursive: true });
  await rm(USER_DATA, { recursive: true, force: true });
  await app.whenReady();
  const chosen = ONLY.length === 0 ? CROPS : CROPS.filter((crop) => ONLY.includes(crop.primitive));
  if (chosen.length === 0) throw new Error(`no primitive named ${ONLY.join(', ')}`);
  const results = [];
  for (const [index, crop] of chosen.entries()) results.push(await capture(crop, index));
  const line = (one) =>
    `${one.primitive}-ours | ${String(one.rect.w)}x${String(one.rect.h)} at ${String(one.rect.x)},${String(one.rect.y)} | ` +
    `specimen ${one.state} | ${one.frame} | frame sha=${one.frameSha.slice(0, 12)} | crop sha=${one.cropSha.slice(0, 12)}`;
  const manifestFile = path.join(outputDir, 'manifest.txt');
  /**
   * A run that took one primitive updates its own line and leaves the other three standing, so the
   * manifest is the whole comparison after any number of one-primitive runs, and never a file that
   * names the last run rather than the four crops.
   */
  let manifest = '';
  if (ONLY.length > 0) {
    const existing = await readFile(manifestFile, 'utf8').catch(() => '');
    const kept = new Map(
      existing
        .split('\n')
        .filter((next) => next.includes('-ours |'))
        .map((next) => [next.slice(0, next.indexOf('-ours')), next]),
    );
    for (const one of results) kept.set(one.primitive, line(one));
    manifest = CROPS.map((crop) => kept.get(crop.primitive))
      .filter((next) => next !== undefined)
      .join('\n');
  } else {
    manifest = results.map(line).join('\n');
  }
  await writeFile(manifestFile, `${manifest}\n`);
  const distinct = new Set(results.map((one) => one.frameSha)).size;
  log(`references: ${String(results.length)} crop${results.length === 1 ? '' : 's'} from ${String(distinct)} distinct frame${distinct === 1 ? '' : 's'}, manifest written`);
  /**
   * Two crops cut from one frame's bytes are the same picture under two names: the section frames are
   * one per anchored section, so a full run's four hashes must differ and a repeat is a stale
   * compositor. One-primitive runs cannot see the other three and say nothing about them.
   */
  if (ONLY.length === 0 && distinct !== results.length) {
    throw new Error('references: two sections handed back the same frame bytes, so the compositor did not repaint');
  }
  app.exit(0);
}

main().catch((error) => {
  log(`capture-references: ${error instanceof Error ? error.message : String(error)}`);
  app.exit(1);
});
