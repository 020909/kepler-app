#!/usr/bin/env node
/**
 * Measures the episode table on the reference machine, offscreen.
 *
 * Two things are measured, both in a hidden window: the frame pacing of a
 * continuous scroll through all 1,693 rows, and the frame pacing of holding `J`
 * so every frame moves the selection and re-renders the window. `--png` also
 * writes the acceptance renders at each size and theme and reads the frame back
 * so a screenshot and its measurements describe the same moment.
 *
 * The window is served by the application's own main process, booted here for its
 * bridge and stopped before it opens a window of its own: the channels a window
 * can call are the channels that process mounted, from `src/main/ipc/registry.ts`,
 * and a harness that only loads the renderer answers on none of them. The boot
 * fails by channel name if the preload invokes one the application never
 * registered, so a lane that adds a channel without a registrar hears about it
 * here rather than as `the episode table never rendered` twenty seconds later.
 *
 * Prints one line, `KEPLER_MEASUREMENT=<json>`, and exits non-zero on failure.
 *
 * Usage: pnpm measure [--png <dir>]
 */
import { app, BrowserWindow, ipcMain } from 'electron';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * A harness gets its own user data directory, because every unpackaged Electron
 * app on this machine otherwise shares one and collides with whatever else is
 * running. It is deleted when this process exits.
 */
const USER_DATA = path.join(os.tmpdir(), `kepler-measure-${process.pid}`);
app.setPath('userData', USER_DATA);
mkdirSync(USER_DATA, { recursive: true });
/**
 * Deleting the profile is best effort, and it has to be.
 *
 * Chromium keeps writing into its profile from helper processes while the main process is exiting, so
 * a synchronous recursive remove races them and throws ENOTEMPTY — after the measurement it was about
 * to print, which turned a successful 545 s run into `measure: failed` with a directory name where the
 * reason should be. The measurement is the point; a leftover folder in `$TMPDIR` is not worth failing
 * it, and the retries are what the OS needs to finish its own writes.
 */
const cleanUp = async () => {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      await rm(USER_DATA, { recursive: true, force: true });
      return;
    } catch {
      await sleep(120);
    }
  }
};
process.on('exit', () => {
  try {
    rmSync(USER_DATA, { recursive: true, force: true });
  } catch {
    // Chromium is still holding the folder; the next boot gets a new one named by its own pid.
  }
});

const APP_MAIN = path.resolve(import.meta.dirname, '../out/main/index.js');
/**
 * The preload the window below actually loads. The channels it invokes are the contract between
 * the two processes, and they are read from this artifact rather than written down a second time.
 */
const PRELOAD = path.resolve(import.meta.dirname, '../out/preload/index.js');

/**
 * What the window itself said, kept so a failure names the page's reason rather than the harness's
 * wait. `No handler registered for 'x'` is the line that cost two lanes two hours each.
 */
const rendererProblems = [];
const NO_HANDLER = /No handler registered for ['"]([^'"]+)['"]/;

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 400;
const FRAMES = 300;
/**
 * Two runs per loop. The reference machine is one laptop that also builds other
 * threads' work, so a contention spike shows up as one bad run rather than as a
 * regression of the table; the tighter of the two is the number reported and the
 * looser one is kept beside it.
 */
const RUNS = 2;

const indexPath = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const pngDir = (() => {
  const at = process.argv.indexOf('--png');
  return at >= 0 ? path.resolve(process.argv[at + 1] ?? 'renders') : null;
})();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Every channel the preload invokes, read from the preload rather than written down a second time. */
async function invokedChannels() {
  const source = await readFile(PRELOAD, 'utf8');
  const invoked = [...source.matchAll(/ipcRenderer\.invoke\(\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);
  return [...new Set(invoked)].sort();
}

/**
 * The application's own main process, booted for the bridge it mounts: one registrar list,
 * `src/main/ipc/registry.ts`, with the collaborators `src/main/index.ts` builds. No handler here
 * is a stub and no channel is written down twice. `KEPLER_IPC_ONLY` stops the boot before it
 * opens a window of its own; `ipcMain` handlers belong to the process, so the window below is
 * served by them.
 *
 * The import has to happen before this process is ready: `src/main/index.ts` declares the media
 * scheme privileged at module scope, and Electron refuses that declaration once `ready` has fired.
 */
async function bootApplicationBridge() {
  process.env['KEPLER_PROFILE'] = USER_DATA;
  process.env['KEPLER_IPC_ONLY'] = '1';
  await import(APP_MAIN);
}

/** Every channel the preload invokes that this process never registered a handler for. */
function channelsWithoutHandler(invoked, registered) {
  return invoked.filter((channel) => !registered.includes(channel));
}

/**
 * The assertion this harness exists for: a window is only worth loading when every channel its
 * preload invokes has a handler here. A missing one is named before the page opens — `kepler:x` —
 * instead of arriving as `the episode table never rendered` twenty seconds later.
 */
async function requireEveryChannel(invoked, registered) {
  // The application mounts inside `app.whenReady`, whose callback can run a turn behind this one.
  let missing = channelsWithoutHandler(invoked, registered);
  for (let attempt = 0; attempt < 200 && missing.length > 0; attempt += 1) {
    await sleep(25);
    missing = channelsWithoutHandler(invoked, registered);
  }
  if (registered.length === 0) {
    throw new Error("the application's main process mounted no channel: its boot failed before the bridge");
  }
  if (missing.length > 0) {
    throw new Error(`the application registered no handler for ${missing.join(', ')}`);
  }
}

/** The window's own error lines, so a failure names what the page said, not what the harness waited for. */
function watchRenderer(webContents) {
  // Electron 45 emits both shapes: the event object carries `level: 'error'`, and the legacy
  // `details` argument carries `level: 3`. Either is an error line worth keeping.
  webContents.on('console-message', (event, details) => {
    const text = typeof details?.message === 'string' ? details.message : String(event?.message ?? '');
    const level = typeof details?.level === 'number' ? details.level : event?.level;
    if (level === 'error' || level === 3) rendererProblems.push(text);
  });
  webContents.on('preload-error', (_event, file, error) => {
    rendererProblems.push(`the preload failed at ${file}: ${String(error)}`);
  });
  webContents.on('render-process-gone', (_event, details) => {
    rendererProblems.push(`the window went away (${details.reason})`);
  });
}

/** The channel from a `No handler registered` line, if the window has reported one. */
function channelWithoutHandler() {
  for (const line of rendererProblems) {
    const match = NO_HANDLER.exec(line);
    if (match !== null) return match[1];
  }
  return null;
}

function whatTheWindowSaid() {
  return rendererProblems.length === 0 ? '' : `; the window reported: ${rendererProblems.slice(-3).join(' | ')}`;
}

/** What the page itself says it is showing, so a timeout says which screen it was stuck on. */
async function whatThePageShows(webContents) {
  try {
    return await webContents.executeJavaScript(`(() => {
      const text = (selector) => document.querySelector(selector)?.textContent?.slice(0, 120) ?? null;
      return {
        station: document.querySelector('[data-station-body]')?.getAttribute('data-station-body') ?? null,
        picked: document.querySelector('[data-station][aria-current="true"]')?.getAttribute('data-station') ?? null,
        rows: document.querySelectorAll('.episode-row').length,
        facts: text('.episode-facts'),
        reading: text('.episode-reading'),
        unreadable: text('.episode-error'),
        hash: window.location.hash,
      };
    })()`);
  } catch (error) {
    return { unreachable: String(error) };
  }
}

function stats(deltas) {
  const sorted = [...deltas].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * q))] ?? 0;
  const mean = sorted.reduce((sum, value) => sum + value, 0) / Math.max(1, sorted.length);
  return {
    frames: sorted.length,
    fps: +(1000 / mean).toFixed(2),
    p50: +at(0.5).toFixed(2),
    p95: +at(0.95).toFixed(2),
    p99: +at(0.99).toFixed(2),
    max: +(sorted[sorted.length - 1] ?? 0).toFixed(2),
    over17: sorted.filter((value) => value > 17).length,
    over33: sorted.filter((value) => value > 33).length,
  };
}

/**
 * Runs one 300 frame loop in the page and returns the frame deltas and the main
 * thread time each frame cost. Two numbers come back because they answer two
 * different questions: the deltas are how the whole frame paced, and `work` is
 * what the table itself asked of the thread.
 */
function measureLoop(webContents, mode) {
  return webContents.executeJavaScript(`(async () => {
    const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const scroll = document.querySelector('.episode-scroll');
    if (!scroll) return { error: 'no episode table in the page' };
    const deltas = [];
    const work = [];
    let last = await raf();
    for (let i = 0; i < ${FRAMES}; i += 1) {
      const now = await raf();
      deltas.push(now - last);
      last = now;
      const started = performance.now();
      if (${JSON.stringify(mode)} === 'scroll') {
        const max = scroll.scrollHeight - scroll.clientHeight;
        scroll.scrollTop = (scroll.scrollTop + 137) % Math.max(1, max);
      } else {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
      }
      void scroll.scrollHeight;
      work.push(performance.now() - started);
    }
    return {
      deltas,
      work,
      rowsInDom: document.querySelectorAll('.episode-row').length,
      nodesInDom: document.querySelectorAll('.episode-canvas *').length,
      scrollHeight: scroll.scrollHeight,
      clientHeight: scroll.clientHeight,
      selected: document.querySelector('.episode-row[data-selected="true"]')?.dataset.episode ?? null,
    };
  })()`);
}

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const style = (selector, property) =>
      getComputedStyle(document.querySelector(selector)).getPropertyValue(property);
    const row = document.querySelector('.episode-row');
    return {
      theme: document.documentElement.getAttribute('data-theme'),
      station: document.querySelector('#station-title').textContent,
      rail: style('.rail', 'width'),
      strip: style('.strip', 'height'),
      inspector: document.querySelector('.inspector') === null ? null : style('.inspector', 'width'),
      rowHeight: row ? getComputedStyle(row).height : null,
      rowFont: row ? getComputedStyle(row).fontSize : null,
      episodes: document.querySelectorAll('.episode-row[data-episode]').length,
      episodesInSet: document.querySelector('.episode-count')?.textContent ?? null,
      selected: document.querySelector('.episode-row[data-selected="true"]')?.dataset.episode ?? null,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

/**
 * Waits for something the page paints, failing first on a channel the window could not call: a
 * missing handler is a fact about the bridge, and waiting twenty seconds for a table behind it
 * hides the one line that says which channel it was.
 */
async function waitFor(webContents, expression, what) {
  /**
   * Fifteen seconds is right for an idle machine and wrong for this one: the suite this file belongs
   * to runs four jsdom workers beside it, and a page that takes four seconds alone took longer than
   * the budget here, which read as "the episode table never rendered". The budget is forty-five
   * seconds — still bounded, still failing with the page's own sentence — because what is being
   * waited for is a render, not a shared lock.
   */
  for (let attempt = 0; attempt < 450; attempt += 1) {
    const missing = channelWithoutHandler();
    if (missing !== null) throw new Error(`the bridge has no handler for ${missing}`);
    if (await webContents.executeJavaScript(expression)) return;
    await sleep(100);
  }
  const missing = channelWithoutHandler();
  if (missing !== null) throw new Error(`the bridge has no handler for ${missing}`);
  const page = await whatThePageShows(webContents);
  throw new Error(`${what} never rendered; the page was showing ${JSON.stringify(page)}${whatTheWindowSaid()}`);
}

async function run() {
  if (!existsSync(indexPath)) {
    throw new Error(`nothing built at ${indexPath}; run pnpm build first`);
  }

  const window = new BrowserWindow({
    width: SIZES[0].width,
    height: SIZES[0].height,
    show: false,
    webPreferences: {
      preload: PRELOAD,
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      offscreen: true,
    },
  });

  const webContents = window.webContents;
  watchRenderer(webContents);
  // Offscreen frames are produced because something asks for them. 60 hertz is
  // the rate the acceptance is measured against.
  webContents.setFrameRate(60);

  /**
   * `adopt=none` keeps the first launch off this frame. With the real bridge mounted the shell
   * would run the adoption scan of this machine's home while the table is being timed, which is
   * the laptop's work in a number about the table.
   */
  await window.loadFile(indexPath, { hash: 'capture=libero&adopt=none' });
  await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
  // The rail is painted by React, not by the document's load event: clicking before it exists
  // leaves the window on a station it never opened, which reads as a table that never rendered.
  await waitFor(webContents, `document.querySelector('[data-station="visualise"]') !== null`, 'the station rail');
  /**
   * The station is one click on the rail, the way a person arrives at it. The click is repeated
   * only while the shell has not switched yet — the rail is painted before the dataset the
   * station reads is in the store, and a click that lands in that gap leaves the window on the
   * station it opened with.
   */
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await webContents.executeJavaScript(`document.querySelector('[data-station="visualise"]').click()`);
    await sleep(SETTLE_MS);
    const onStation = await webContents.executeJavaScript(
      `document.querySelector('[data-station-body]')?.getAttribute('data-station-body') === 'visualise'`,
    );
    if (onStation) break;
  }
  await waitFor(webContents, `document.querySelectorAll('.episode-row').length > 0`, 'the episode table');
  /**
   * K31 (M6) closed the Inspector by default. The budget is measured with it open, as before: the
   * selection, the Inspector and the window moving together is the heavier frame and the one this
   * test exists for.
   */
  await webContents.executeJavaScript(`(() => { const t = document.querySelector('[data-inspector-toggle="closed"]'); if (t) t.click(); return true; })()`);
  await sleep(SETTLE_MS);

  const result = { indexPath, loops: {}, renders: [], probes: {} };

  // The renders come first, at the state an engineer arrives in, so a
  // screenshot and its first frame describe the same thing.
  if (pngDir) {
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(pngDir, `${size.name}.png`);
      await writeFile(file, png);
      result.renders.push({
        file,
        width: image.getSize().width,
        height: image.getSize().height,
        bytes: png.length,
        shell: await probe(webContents),
      });
    }
  }

  for (const size of SIZES) {
    window.setContentSize(size.width, size.height);
    await sleep(SETTLE_MS);
    await webContents.executeJavaScript(`document.querySelector('.episode-scroll').scrollTop = 0`);
    await sleep(120);

    for (const mode of ['scroll', 'keys']) {
      const runs = [];
      for (let attempt = 0; attempt < RUNS; attempt += 1) {
        // The machine's own load, captured around the loop that measured it. A frame of
        // this table that cost 87 ms while nine other processes ran is a fact about the
        // laptop, not about the table, and the reader of the number needs the two apart.
        const loadBefore = os.loadavg()[0];
        const run = await measureLoop(webContents, mode);
        if (run.error) throw new Error(run.error);
        /**
         * A window with no rows in it has no table to time, and a frame cost of nothing is not a
         * number about this table. The wide window hides it behind a real one, so the refusal is
         * per size rather than once at the end.
         */
        if (run.rowsInDom === 0) {
          throw new Error(
            `the table rendered no rows at ${size.name} ${mode}: nothing was measured, so there is nothing to report`,
          );
        }
        const loadAfter = os.loadavg()[0];
        runs.push({
          ...stats(run.deltas.slice(5)),
          work: stats(run.work.slice(5)),
          rowsInDom: run.rowsInDom,
          nodesInDom: run.nodesInDom,
          load: Math.round(Math.max(loadBefore, loadAfter) * 100) / 100,
          cores: os.cpus().length,
        });
      }
      const best = runs.reduce((a, b) =>
        b.p95 < a.p95 || (b.p95 === a.p95 && b.over33 < a.over33) ? b : a,
      );
      result.loops[size.name] ??= {};
      result.loops[size.name][mode] = { ...best, runs };
    }
    result.probes[size.name] = await probe(webContents);
  }

  return result;
}

/**
 * The channels the preload invokes, read from the built preload before anything is mounted, and
 * the record of what `ipcMain.handle` was asked for. Electron cannot be asked what is registered,
 * and the first question this harness answers is exactly which channels have no handler.
 */
const invoked = await invokedChannels();
if (invoked.length < 5) {
  throw new Error(`the preload's channel calls could not be read: ${invoked.length} found in ${PRELOAD}`);
}
const registered = [];
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) => {
  registered.push(channel);
  return handle(channel, listener);
};
await bootApplicationBridge();

app.whenReady().then(async () => {
  try {
    await requireEveryChannel(invoked, registered);
    if (pngDir) {
      await mkdir(pngDir, { recursive: true });
    }
    const result = await run();
    console.log(`KEPLER_MEASUREMENT=${JSON.stringify(result)}`);
    await cleanUp();
    app.exit(0);
  } catch (error) {
    console.error('measure: failed', error);
    await cleanUp();
    app.exit(1);
  }
});
