#!/usr/bin/env node
/**
 * The frame budget, measured: frames a second and the longest frame, in a hidden window.
 *
 * **What this measures, exactly.** The application's only self-driving paint loop is the spatial
 * sweep in `SpatialViewport`: it asks for a frame, casts a chunk of rays, and writes the count it has
 * cast into `[data-spatial-count]`. That attribute changes once per *painted* frame, so a page-side
 * `MutationObserver` on it counts what the window actually drew — the gate's own decisions read back
 * out of the document, not a copy of the gate's logic.
 *
 * Two passes, one document each: the 30 fps resource mode off and on. The mode is set the way a
 * person sets it, through `localStorage` under the key `design/settings-store.ts` reads, and the
 * document is then reloaded so the window boots with the mode rather than being told about it
 * afterwards. Each pass first proves the mode landed: `data-frame-cap` on the document element and
 * the status bar's printed reading.
 *
 * Three numbers per pass, because they fail for different reasons:
 *
 * - `offeredFps` — the rate the compositor gave this window. A hidden window is throttled to about
 *   1 Hz unless something keeps the compositor working, so the run holds a DevTools screencast and
 *   reports the cadence it got. A painted rate of 30 measured on a window offering 3 frames a second
 *   is not a frame budget, it is a slow machine.
 * - `paintedFps` — frames the sweep drew, from the document.
 * - `longestFrameMs` — the longest gap between two painted frames, and the longest
 *   `long-animation-frame` entry the renderer reported.
 *
 * The window is the application's own, opened hidden, and the run refuses to continue unless the
 * application prints `kepler-window: hidden true · visible false`. Nothing appears on the owner's
 * screen.
 *
 * A wall-clock assertion is only made when the machine was not already busier than its cores; when it
 * was, the numbers print as *not judged* with the load that explains it. The budget itself is a
 * countable fact about the gate and is asserted unconditionally.
 *
 *   node scripts/measure-frame-budget.mjs [--app <Kepler.app|out/main/index.js>] [--port 9449]
 *                                         [--cycles 6] [--out <dir>]
 *
 * Heavy (an Electron launch held for the run), so run it under `~/.capy/work/kepler-mutex.sh`.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const flag = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : process.argv[at + 1];
};
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PORT = Number(flag('port', 9449));
const CYCLES = Number(flag('cycles', 6));
const OUT = path.resolve(flag('out', path.join(os.homedir(), '.capy/work/kepo')));
const CSV = path.join(OUT, 'l23-frame-budget.csv');
const PROBE = path.join(OUT, 'l23-frame-budget-probe.json');
const BUDGET_MS = 1000 / 30;
/**
 * The app under test: a packaged bundle, or the built `out/` this worktree just produced. The second
 * is what a lane measures its own change with; the first is what a person installs.
 */
const APP = path.resolve(flag('app', path.join(ROOT, 'out/main/index.js')));
const PACKAGED = APP.endsWith('.app');
/** The workspace the sweep needs open: with no dataset the station draws its empty state. */
const DEMO = path.resolve(flag('demo', path.join(os.homedir(), '.capy/work/kepler-demo-workspace')));

/** The document the run drives, hash included: the project opens through the hash the app reads. */
let BASE_URL = '';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const say = (...parts) => console.log(`frame-budget: ${parts.join(' ')}`);
const round = (value, places = 1) => (value === null || !Number.isFinite(value) ? null : Math.round(value * 10 ** places) / 10 ** places);

mkdirSync(OUT, { recursive: true });
if (!existsSync(PACKAGED ? path.join(APP, 'Contents/MacOS/Kepler') : APP)) {
  console.error(`frame-budget: no application at ${APP}; run pnpm build first`);
  process.exit(1);
}

class Cdp {
  #socket;
  #next = 1;
  #pending = new Map();
  frames = 0;

  static async attach(url) {
    const client = new Cdp();
    client.#socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      client.#socket.addEventListener('open', resolve, { once: true });
      client.#socket.addEventListener('error', reject, { once: true });
    });
    client.#socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id !== undefined) {
        const waiter = client.#pending.get(message.id);
        client.#pending.delete(message.id);
        if (message.error !== undefined) waiter?.reject(new Error(JSON.stringify(message.error)));
        else waiter?.resolve(message.result);
        return;
      }
      if (message.method === 'Page.screencastFrame') {
        client.frames += 1;
        client.send('Page.screencastFrameAck', { sessionId: message.params.sessionId }).catch(() => undefined);
      }
    });
    return client;
  }

  send(method, params = {}) {
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#socket.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.#pending.delete(id)) reject(new Error(`${method} timed out`));
      }, 30_000);
    });
  }

  async evaluate(expression) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (exceptionDetails !== undefined) throw new Error(`${expression.slice(0, 70)}: ${exceptionDetails.text}`);
    return result.value;
  }

  close() {
    this.#socket.close();
  }
}

/**
 * The application prints this on every document load. A launch that cannot produce it with
 * `visible false` is refused: the owner is using this machine, so a window that cannot prove it
 * stayed hidden is a window to stop, not to measure.
 */
const HIDDEN_LINE = /kepler-window: hidden (true|false) · visible (true|false)/;

function requireHidden(printed) {
  const match = HIDDEN_LINE.exec(printed);
  if (match === null) {
    throw new Error(`no "kepler-window" line; the window never reported whether it was hidden. Output:\n${printed.slice(-600)}`);
  }
  if (match[2] !== 'false') {
    throw new Error(`the window reported visible ${match[2]}; refusing to measure a window on the owner's screen`);
  }
}

/**
 * The recorder. Installed once per document and left running: it timestamps every write to
 * `data-spatial-count`, counts animation frames as the compositor offers them, and keeps the longest
 * `long-animation-frame` entry. `read()` returns what it has and clears, so a pass measures only its
 * own window.
 */
const IDLE_GAP_MS = 250;
/** How long each visit holds the station before the next one starts a fresh sweep. */
const DWELL_MS = 450;
/**
 * The recorder: the offered cadence and the longest animation frame, on top of the window's own
 * painted-frame counter.
 *
 * `window.keplerFrameStats()` is the application's own record of what its gate let through — the
 * sweep calls `recordPaintedFrame` once per frame it draws — so the harness reads the rate out of the
 * product rather than inferring it. What this recorder adds is the other side of the comparison: the
 * cadence the compositor offered, and the longest `long-animation-frame` entry the renderer reported.
 * A hidden window is throttled to about 1 Hz without a screencast, and a painted rate of 30 on a
 * window offering 3 frames a second would be a statement about the machine, not the budget.
 */
const RECORDER = `(() => {
  if (globalThis.__keplerOffered !== undefined) return 'already';
  const state = { offered: [], longest: 0, live: true };
  const tick = (stamp) => {
    state.offered.push(stamp);
    if (state.live) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) state.longest = Math.max(state.longest, entry.duration);
    }).observe({ type: 'long-animation-frame', buffered: true });
  } catch {}
  globalThis.__keplerOffered = {
    read() {
      const offered = state.offered.slice();
      state.offered = [];
      const span = offered.length > 1 ? offered[offered.length - 1] - offered[0] : 0;
      return {
        offered: offered.length,
        offeredFps: span > 0 ? ((offered.length - 1) * 1000) / span : null,
        longestAnimationFrameMs: state.longest,
      };
    },
    stop() { state.live = false; },
  };
  return 'installed';
})()`;

/** Clicks a rail entry and waits for that station's body to be in the document. */
const goTo = (id) => `(async () => {
  const rail = [...document.querySelectorAll('.rail-station[data-station]')].find((node) => node.getAttribute('data-station') === ${JSON.stringify(id)});
  if (rail === undefined) return { error: 'no rail entry for ' + ${JSON.stringify(id)} };
  rail.click();
  const deadline = performance.now() + 5000;
  while (performance.now() < deadline) {
    const body = document.querySelector('section.station[data-station="' + ${JSON.stringify(id)} + '"], section.station[data-station-body="' + ${JSON.stringify(id)} + '"]');
    if (body !== null) return { ok: true };
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return { error: 'the station never mounted: ' + ${JSON.stringify(id)} };
})()`;

/** What the window says about the mode: the attribute the stylesheet keys off, and the printed line. */
const MODE_PROBE = `(() => ({
  frameCap: document.documentElement.getAttribute('data-frame-cap'),
  frameMs: getComputedStyle(document.documentElement).getPropertyValue('--frame-ms').trim(),
  motionHover: getComputedStyle(document.documentElement).getPropertyValue('--motion-hover').trim(),
  reading: document.querySelector('[data-status-frame]')?.textContent?.trim() ?? null,
  stationCount: document.querySelectorAll('.rail-station[data-station]').length,
}))()`;

const median = (values) => {
  const clean = values.filter((value) => typeof value === 'number' && Number.isFinite(value));
  if (clean.length === 0) return null;
  const sorted = [...clean].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)];
};

const profile = mkdtempSync(path.join(os.tmpdir(), 'kepler-frame-budget-'));
const report = {
  measuredAt: new Date().toISOString(),
  app: APP,
  metric: 'painted frames of the spatial sweep (one write to [data-spatial-count] a frame) per second of the window they were painted in',
  cycles: CYCLES,
  budgetMs: round(BUDGET_MS),
  load: os.loadavg(),
  cores: os.cpus().length,
  notes: [
    'window hidden (KEPLER_HIDDEN=1); the application printed "visible false" before any sample ran',
    'the mode was stored under the key design/settings-store.ts reads and the document reloaded, so the window booted with it',
    'a DevTools screencast was held for the whole run: a hidden window is throttled to about 1 Hz without one',
  ],
  passes: [],
};

let child = null;
let client = null;
let printed = '';

/**
 * A port already in use is another launch, and attaching to it would measure somebody else's window:
 * an aborted run leaves an Electron behind that answers the debugger with a document of its own. The
 * run refuses rather than guessing which page it is talking to.
 */
async function portFree() {
  return fetch(`http://127.0.0.1:${PORT}/json/version`).then(
    () => false,
    () => true,
  );
}

/**
 * The launch runs in its own process group, so the kill takes the whole Electron tree rather than the
 * node wrapper that spawned it. A wrapper killed alone leaves an Electron on the debugging port and
 * a renderer in a throwaway profile, which is exactly the thing that must not outlive its command.
 */
function stopChild() {
  if (child === null) return;
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    try {
      child.kill('SIGKILL');
    } catch {}
  }
}

const watchdog = setTimeout(() => {
  say('watchdog: the run passed its limit; writing what it has');
  writeFileSync(PROBE, `${JSON.stringify({ ...report, aborted: 'watchdog' }, null, 2)}\n`);
  stopChild();
  process.exit(1);
}, 10 * 60_000);

async function attach() {
  let page = null;
  const until = Date.now() + 90_000;
  while (Date.now() < until && page === null) {
    const targets = await fetch(`http://127.0.0.1:${PORT}/json/list`)
      .then((answer) => answer.json())
      .catch(() => []);
    page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl !== undefined) ?? null;
    if (page === null) await sleep(100);
  }
  if (page === null) throw new Error(`no debugging port. Output:\n${printed.slice(-800)}`);
  const next = await Cdp.attach(page.webSocketDebuggerUrl);
  const mountedUntil = Date.now() + 60_000;
  while (Date.now() < mountedUntil) {
    const mounted = await next.evaluate('(document.querySelector("#root")?.childElementCount ?? 0) > 0').catch(() => false);
    if (mounted === true) break;
    await sleep(100);
  }
  return next;
}

/** The reload the mode change needs: a same-document navigation never re-reads the settings. */
async function reload(target) {
  await target.send('Page.enable').catch(() => undefined);
  await target.send('Page.navigate', { url: 'about:blank' });
  await sleep(500);
  await target.send('Page.navigate', { url: BASE_URL });
  target.close();
  await sleep(2200);
  const next = await attach();
  requireHidden(printed);
  return next;
}

/**
 * One pass: the mode set, the sweep driven for `cycles` mounts, and what the document counted.
 *
 * The sweep is the app's own animation and it finishes, so a pass re-enters the station to start a
 * fresh one. Between mounts nothing paints, which the recorder's span accounts for: a gap with no
 * frame in it is not a slow frame, so the pass reports the span its own frames covered.
 */
async function pass(mode, target) {
  const label = mode ? '30fps' : '60fps';
  await target.evaluate(`localStorage.setItem('kepler:settings:user', ${JSON.stringify(JSON.stringify(mode ? { 'appearance.thirtyFps': true } : {}))})`);
  target = await reload(target);
  const probe = await target.evaluate(MODE_PROBE);
  say(label, 'mode', JSON.stringify(probe));
  const expected = mode ? '30' : '60';
  if (probe.frameCap !== expected) {
    throw new Error(`${label}: the mode did not land; data-frame-cap is ${String(probe.frameCap)}`);
  }
  const reading = mode ? '30 fps · 33.3 ms a frame' : '60 fps · 16.7 ms a frame';
  if (probe.reading !== reading) {
    throw new Error(`${label}: the status bar reads ${JSON.stringify(probe.reading)}, not ${JSON.stringify(reading)}`);
  }
  await target.send('Page.startScreencast', { format: 'jpeg', quality: 20, everyNthFrame: 1, maxWidth: 1280, maxHeight: 800 }).catch(() => undefined);
  // The station that draws the sweep. Reaching it is a click, because the app opens on Home.
  const arrived = await target.evaluate(goTo('visualise')).catch((error) => ({ error: String(error) }));
  if (arrived?.error !== undefined) throw new Error(`${label}: ${arrived.error}`);
  // The sweep is the surface under test, so the run refuses to count frames on a station that did
  // not open: an empty Visualise draws no sweep and would report a clean zero as a budget.
  const spatialUntil = Date.now() + 40_000;
  let spatial = null;
  while (Date.now() < spatialUntil) {
    spatial = await target.evaluate(`(() => {
      const node = document.querySelector('[data-spatial]');
      return node === null ? null : { phase: node.getAttribute('data-spatial-phase'), rays: Number(node.getAttribute('data-spatial-rays') ?? 0) };
    })()`).catch(() => null);
    if (spatial !== null) break;
    await sleep(250);
  }
  if (spatial === null) {
    const why = await target.evaluate(`(() => ({
      station: document.querySelector('.rail-station[aria-current="true"], .rail-station[aria-current="page"]')?.getAttribute('data-station') ?? null,
      dataState: document.querySelector('[data-data-state]')?.getAttribute('data-data-state') ?? null,
      episodes: document.querySelector('[data-episode-state]')?.getAttribute('data-episode-state') ?? null,
    }))()`).catch(() => null);
    throw new Error(`${label}: the spatial sweep never mounted; the demo project is not open. probe ${JSON.stringify(why)}`);
  }
  say(label, 'sweep', JSON.stringify(spatial));
  await target.evaluate(RECORDER);
  // A first sweep warms the module graph; its frames are not part of the measurement.
  await target.evaluate(goTo('visualise')).catch((error) => say(label, 'warm-up', String(error)));
  await sleep(1500);

  const baseline = await target.evaluate('globalThis.keplerFrameStats ? globalThis.keplerFrameStats().drawn : 0');
  const loadBefore = os.loadavg()[0];
  const frames = await target.evaluate(`(async () => {
    const started = performance.now();
    for (let at = 0; at < ${CYCLES}; at += 1) {
      const inStation = await ${goTo('visualise')};
      if (inStation?.error !== undefined) return { error: inStation.error };
      await new Promise((resolve) => setTimeout(resolve, ${DWELL_MS}));
      await ${goTo('project')};
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    return { span: performance.now() - started };
  })()`);
  if (frames?.error !== undefined) throw new Error(`${label}: ${frames.error}`);
  const counted = await target.evaluate(`(() => {
    const stats = globalThis.keplerFrameStats ? globalThis.keplerFrameStats() : { drawn: 0, intervals: [] };
    const offered = globalThis.__keplerOffered.read();
    // Only the frames painted since this pass began: the counter is for the document's whole life,
    // and a pass that counted the warm-up sweep would be reporting somebody else's frames.
    const take = Math.min(stats.drawn - ${baseline}, stats.intervals.length);
    const intervals = stats.intervals.slice(stats.intervals.length - take);
    /**
     * Bursts, not wall clock: a sweep finishes and the next visit starts another, and a pause between
     * them is not a slow frame. A burst is a run of intervals with no more than ${IDLE_GAP_MS} ms in any
     * one of them, and the rate is frames per second of the time the bursts covered.
     */
    const bursts = [];
    let current = null;
    for (const gap of intervals) {
      // The gap that opens a burst is the idle one before it, not a frame: it starts a new burst and
      // is not counted in that burst's intervals, or a station switch would read as a 1.6 s frame.
      if (current === null || gap > ${IDLE_GAP_MS}) {
        current = { frames: 1, ms: 0, longest: 0, shortest: Infinity };
        bursts.push(current);
        continue;
      }
      current.longest = Math.max(current.longest, gap);
      current.shortest = Math.min(current.shortest, gap);
      current.frames += 1;
      current.ms += gap;
    }
    const burstMs = bursts.reduce((total, burst) => total + burst.ms, 0);
    const countedFrames = bursts.reduce((total, burst) => total + Math.max(0, burst.frames - 1), 0);
    const biggest = bursts.reduce((best, burst) => (burst.frames > best.frames ? burst : best), { frames: 0, ms: 0, longest: 0 });
    const shortest = bursts.reduce((best, burst) => Math.min(best, burst.shortest), Infinity);
    return {
      drawn: stats.drawn,
      intervals,
      bursts: bursts.length,
      burstMs,
      paintedFps: burstMs > 0 ? (countedFrames * 1000) / burstMs : null,
      longestFrameMs: biggest.longest,
      shortestFrameMs: Number.isFinite(shortest) ? shortest : null,
      framesInLongestBurst: biggest.frames,
      ...offered,
    };
  })()`);
  const loadAfter = os.loadavg()[0];
  const cores = os.cpus().length;
  const busy = Math.min(loadBefore, loadAfter) > cores;
  const row = {
    mode: label,
    frameCap: probe.frameCap,
    frameMs: probe.frameMs,
    motionHover: probe.motionHover,
    reading: probe.reading,
    spanMs: round(frames.span),
    paintedFrames: counted.painted,
    bursts: counted.bursts,
    burstMs: round(counted.burstMs),
    paintedFps: round(counted.paintedFps),
    longestFrameMs: round(counted.longestFrameMs),
    shortestFrameMs: round(counted.shortestFrameMs),
    framesInLongestBurst: counted.framesInLongestBurst,
    offeredFrames: counted.offered,
    offeredFps: round(counted.offeredFps),
    longestAnimationFrameMs: round(counted.longestAnimationFrameMs),
    loadBefore: round(loadBefore, 2),
    loadAfter: round(loadAfter, 2),
    cores,
    judged: !busy,
  };
  say(label, JSON.stringify(row));
  if (process.env['KEPLER_FRAME_INTERVALS'] === '1') say(label, 'intervals', JSON.stringify(counted.intervals));
  report.passes.push(row);
  return { target, row };
}

async function main() {
  if (!(await portFree())) throw new Error(`port ${PORT} is already answering; another launch is still alive. Kill it before measuring`);
  const args = PACKAGED
    ? [`--remote-debugging-port=${PORT}`, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling']
    : [
        path.join(ROOT, 'node_modules/electron/cli.js'),
        APP,
        `--remote-debugging-port=${PORT}`,
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        '--disable-background-timer-throttling',
      ];
  child = spawn(PACKAGED ? path.join(APP, 'Contents/MacOS/Kepler') : process.execPath, args, {
    cwd: ROOT,
    detached: true,
    env: {
      ...process.env,
      KEPLER_HIDDEN: '1',
      KEPLER_PROFILE: profile,
      KEPLER_AI: 'off',
      ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  printed = '';
  child.stdout.on('data', (chunk) => {
    printed += String(chunk);
  });
  child.stderr.on('data', (chunk) => {
    printed += String(chunk);
  });

  client = await attach();
  requireHidden(printed);
  say('hidden confirmed');
  const bare = await client.evaluate('location.href.split("#")[0]');
  const query = ['dataset', 'fossils', 'project'].map((key) => `${key}=${encodeURIComponent(DEMO)}`).join('&');
  BASE_URL = `${bare}#${query}`;
  say('document', BASE_URL);

  const first = await pass(false, client);
  client = first.target;
  const second = await pass(true, client);
  client = second.target;

  report.fpsRatio = second.row.paintedFps !== null && first.row.paintedFps !== null && first.row.paintedFps > 0
    ? round(second.row.paintedFps / first.row.paintedFps, 2)
    : null;
  /**
   * The verdict. The gate's own claim, and the one a busy laptop cannot fake: with the mode on, no
   * two painted frames are closer together than the budget. A rate alone would be a statement about
   * how much work this machine had; the shortest interval is a statement about the gate.
   */
  const offered = second.row.offeredFps ?? 0;
  const enoughFrames = offered >= 25;
  const shortest = second.row.shortestFrameMs;
  const capped = shortest !== null && shortest >= BUDGET_MS - 1;
  report.verdict = {
    enoughFrames,
    capped,
    shortestFrameMs: shortest,
    controlShortestFrameMs: first.row.shortestFrameMs,
    paintedFps: second.row.paintedFps,
    controlPaintedFps: first.row.paintedFps,
    offeredFps: second.row.offeredFps,
    reason: !enoughFrames
      ? `the window offered ${String(offered)} frames a second, too few to judge a 30 fps budget`
      : capped
        ? `with the mode on the closest two painted frames came was ${String(round(shortest))} ms, at or over the ${String(round(BUDGET_MS))} ms budget; the control painted as close as ${String(round(first.row.shortestFrameMs))} ms`
        : `with the mode on two frames were painted ${String(round(shortest))} ms apart, inside the ${String(round(BUDGET_MS))} ms budget`,
  };
  say('verdict', JSON.stringify(report.verdict));

  const header = [
    'mode',
    'frame_cap',
    'frame_ms',
    'motion_hover',
    'painted_frames',
    'bursts',
    'painted_fps',
    'shortest_frame_ms',
    'longest_frame_ms',
    'offered_fps',
    'longest_animation_frame_ms',
    'load_before',
    'load_after',
    'judged',
  ];
  const cells = report.passes.map((row) =>
    [
      row.mode,
      row.frameCap,
      row.frameMs,
      row.motionHover,
      row.paintedFrames,
      row.bursts,
      row.paintedFps,
      row.shortestFrameMs,
      row.longestFrameMs,
      row.offeredFps,
      row.longestAnimationFrameMs,
      row.loadBefore,
      row.loadAfter,
      row.judged,
    ].join(','),
  );
  writeFileSync(CSV, `${header.join(',')}\n${cells.join('\n')}\n`);
  writeFileSync(PROBE, `${JSON.stringify(report, null, 2)}\n`);
  say('wrote', CSV);
  say('wrote', PROBE);

  clearTimeout(watchdog);
  stopChild();
  rmSync(profile, { recursive: true, force: true });
  process.exit(report.verdict.enoughFrames && report.verdict.capped ? 0 : 1);
}

main().catch((error) => {
  say('FAILED', String(error));
  writeFileSync(PROBE, `${JSON.stringify({ ...report, failure: String(error), printed: printed.slice(-2000) }, null, 2)}\n`);
  clearTimeout(watchdog);
  stopChild();
  process.exit(1);
});
