#!/usr/bin/env node
/**
 * Station first paint, cached, on the packaged application.
 *
 * **What "first paint" means here, exactly.** The application has one document and no route per
 * station: a station is a select inside the shell, not a URL, so there is no per-station document
 * navigation to time. The number this harness reports is the one a person feels when they reach for
 * the rail: from the click on a rail entry to the first animation frame after that station's body
 * exists in the DOM, sampled with the renderer's own `performance.now()`. "Cached" is literal —
 * every sample runs in a window whose modules are already parsed, which is the state the 150 ms
 * target is written for.
 *
 * Two numbers per sample, because they fail for different reasons:
 *
 * - `mountMs` — click to the station's own body in the DOM. How much of the wait is React committing.
 * - `paintMs` — click to the second animation frame after the mount. The headline, and the number
 *   the budget is held to.
 *
 * The frame cadence is measured inside every sample. A hidden window is throttled to about 1 Hz
 * unless something keeps the compositor working, so this harness holds a DevTools screencast for
 * the run and reports the cadence it actually got: a `paintMs` taken at a 60 ms cadence is a
 * different claim from one taken at 16 ms, and the row says which.
 *
 * The window is the application's own, opened hidden, and the run refuses to continue unless the
 * application prints `kepler-window: hidden true · visible false` on load. Nothing appears on the
 * owner's screen.
 *
 *   node scripts/measure-first-paint.mjs [--repeats 10] [--port 9445] [--app <Kepler.app>] [--out <dir>]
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
const REPEATS = Number(flag('repeats', 10));
const PORT = Number(flag('port', 9445));
const HOME = os.homedir();
const APP = path.resolve(flag('app', path.join(HOME, '.capy/work/kepo/l21-install/Kepler.app')));
const DEMO = path.resolve(flag('demo', path.join(HOME, '.capy/work/kepler-demo-workspace')));
const OUT = path.resolve(flag('out', path.join(HOME, '.capy/work/kepo')));
const CSV = path.join(OUT, 'l21-first-paint.csv');
const PROBE = path.join(OUT, 'l21-first-paint-probe.json');
const BUDGET_MS = 150;

const STATIONS = [
  { id: 'project', title: 'Project' },
  { id: 'code', title: 'Code' },
  { id: 'record', title: 'Record' },
  { id: 'train', title: 'Train' },
  { id: 'data', title: 'Data' },
  { id: 'visualise', title: 'Visualise' },
  { id: 'replay', title: 'Replay' },
  { id: 'evaluate', title: 'Evaluate' },
  { id: 'loop', title: 'Home' },
];
/** Cheap, reads nothing async, and never the station under test. */
const NEUTRAL = 'record';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const say = (...parts) => console.log(`first-paint: ${parts.join(' ')}`);

if (!existsSync(path.join(APP, 'Contents/MacOS/Kepler'))) {
  console.error(`first-paint: no packaged application at ${APP}`);
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });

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
        client
          .send('Page.screencastFrameAck', { sessionId: message.params.sessionId })
          .catch(() => undefined);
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

const PROBE_PROJECT = `(() => ({
  station: document.querySelector('.rail-station[aria-current="true"], .rail-station[aria-current="page"]')?.getAttribute('data-station') ?? null,
  dataState: document.querySelector('[data-data-state]')?.getAttribute('data-data-state') ?? null,
  rail: document.querySelectorAll('.rail-station[data-station]').length,
}))()`;

/** Matches the station body that is on screen, by its own attribute or by the title it carries. */
const bodyPredicate = (id, title) => `[...document.querySelectorAll('section.station')].some((node) => {
  const own = node.getAttribute('data-station') ?? node.getAttribute('data-station-body');
  if (own === ${JSON.stringify(id)}) return true;
  const label = node.getAttribute('aria-label') ?? '';
  const byId = node.getAttribute('aria-labelledby');
  const named = byId === null ? '' : (document.getElementById(byId)?.textContent ?? '');
  return (label + ' ' + named).toLowerCase().includes(${JSON.stringify(title.toLowerCase())});
})`;

const settleScript = (id, title) => `(async () => {
  const rail = [...document.querySelectorAll('.rail-station[data-station]')]
    .find((node) => node.getAttribute('data-station') === ${JSON.stringify(id)});
  if (rail === undefined) return false;
  rail.click();
  const deadline = performance.now() + 6000;
  while (performance.now() < deadline) {
    if (${bodyPredicate(id, title)}) return true;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return false;
})()`;

const sampleScript = (id, title) => `(async () => {
  const rail = [...document.querySelectorAll('.rail-station[data-station]')]
    .find((node) => node.getAttribute('data-station') === ${JSON.stringify(id)});
  if (rail === undefined) return { error: 'no rail entry for ' + ${JSON.stringify(id)} };

  /** The cadence this window is actually running at, before anything is measured. */
  const cadence = await new Promise((resolve) => {
    const marks = [];
    const startedAt = performance.now();
    const tick = () => {
      marks.push(performance.now());
      if (performance.now() - startedAt < 220) requestAnimationFrame(tick);
      else resolve(marks.slice(1).map((at, index) => at - marks[index]));
    };
    requestAnimationFrame(tick);
  });
  const median = (values) => {
    if (values.length === 0) return null;
    const sorted = [...values].sort((left, right) => left - right);
    return sorted[Math.floor(sorted.length / 2)];
  };

  const t0 = performance.now();
  rail.click();
  let mount = null;
  const deadline = t0 + 5000;
  while (performance.now() < deadline) {
    if (${bodyPredicate(id, title)}) { mount = performance.now(); break; }
    await new Promise((resolve) => setTimeout(resolve, 4));
  }
  if (mount === null) return { error: 'the station never mounted: ' + ${JSON.stringify(id)} };
  performance.mark('l21:station-mount:' + ${JSON.stringify(id)});
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  return {
    mountMs: mount - t0,
    paintMs: performance.now() - t0,
    frameMedianMs: median(cadence),
    frames: cadence.length,
  };
})()`;

const median = (values) => {
  const clean = values.filter((value) => typeof value === 'number' && Number.isFinite(value));
  if (clean.length === 0) return null;
  const sorted = [...clean].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
};
const percentile = (values, fraction) => {
  const clean = values.filter((value) => typeof value === 'number' && Number.isFinite(value));
  if (clean.length === 0) return null;
  const sorted = [...clean].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)];
};
const round = (value) => (value === null ? null : Math.round(value * 10) / 10);

const profile = mkdtempSync(path.join(os.tmpdir(), 'kepler-first-paint-'));
const report = {
  measuredAt: new Date().toISOString(),
  app: APP,
  demo: DEMO,
  metric: 'click on a rail entry -> the second animation frame after that station\'s body exists in the DOM',
  repeats: REPEATS,
  budgetMs: BUDGET_MS,
  load: os.loadavg(),
  cores: os.cpus().length,
  notes: [
    'window hidden (KEPLER_HIDDEN=1); the application printed "visible false" before any sample ran',
    'the demo workspace opened through #dataset/#fossils/#project, the hash the application reads',
    'cached: every sample runs in the window the first sample warmed, which is the state the 150 ms target is written for',
  ],
};

let child = null;
let client = null;
let printed = '';

/** Writes what has been measured and leaves, so a stuck station cannot hold the mutex for an hour. */
const watchdog = setTimeout(() => {
  say('watchdog: the run passed its limit; writing what it has');
  writeFileSync(PROBE, `${JSON.stringify({ ...report, aborted: 'watchdog' }, null, 2)}\n`);
  try {
    child?.kill('SIGKILL');
  } catch {}
  process.exit(1);
}, 8 * 60_000);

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

async function main() {
  child = spawn(
    path.join(APP, 'Contents/MacOS/Kepler'),
    [
      `--remote-debugging-port=${PORT}`,
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--disable-background-timer-throttling',
    ],
    {
      env: {
        ...process.env,
        KEPLER_HIDDEN: '1',
        KEPLER_PROFILE: profile,
        KEPLER_AI: 'off',
        ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  printed = '';
  child.stdout.on('data', (chunk) => {
    printed += String(chunk);
  });
  child.stderr.on('data', (chunk) => {
    printed += String(chunk);
  });

  client = await attach();
  /** The document has loaded, so the application has said whether it stayed hidden. */
  requireHidden(printed);
  say('hidden confirmed');
  await client.send('Page.enable').catch((error) => say('Page.enable refused', String(error)));

  /**
   * Open the demo project through the hash the application reads, so a station shows real content
   * rather than its empty state. It is a document load, so the debugger's context goes with the old
   * document: the client is thrown away and a new one attached to the new document, which is the
   * only way the samples measure the window that is actually on screen.
   */
  const base = await client.evaluate('location.href.split("#")[0]');
  const query = ['dataset', 'fossils', 'project'].map((key) => `${key}=${encodeURIComponent(DEMO)}`).join('&');
  /**
   * A real document load, in two steps. `Page.navigate` to the same URL with a different fragment
   * is a same-document navigation, so the mount effect that reads the hash never runs; going
   * through `about:blank` first is what guarantees the hashed URL is loaded from scratch.
   */
  await client.send('Page.navigate', { url: 'about:blank' });
  await sleep(600);
  await client.send('Page.navigate', { url: `${base}#${query}` });
  client.close();
  await sleep(2500);
  client = await attach();
  const landed = await client.evaluate('location.hash').catch(() => '');
  if (!String(landed).includes('dataset=')) {
    throw new Error(`the project navigation did not land: location.hash is ${String(landed)}, the application is on the loop station`);
  }
  requireHidden(printed);
  say('hidden confirmed on the project document');

  let opened = null;
  const openUntil = Date.now() + 45_000;
  while (Date.now() < openUntil) {
    opened = await client.evaluate(PROBE_PROJECT).catch(() => null);
    if (opened !== null && opened.rail > 0) break;
    await sleep(250);
  }
  if (opened === null || opened.rail === 0) {
    throw new Error(`the rail never rendered; probe ${JSON.stringify(opened)}. Output:\n${printed.slice(-600)}`);
  }

  /**
   * The demo project is only open if a surface that reads it says so, so the run asks the Data
   * station rather than assuming the hash did what it was asked: measuring empty states and calling
   * them the demo would be a fast number about the wrong screen.
   */
  const dataUntil = Date.now() + 30_000;
  let dataState = null;
  while (Date.now() < dataUntil) {
    await client.evaluate(settleScript('data', 'Data')).catch(() => false);
    dataState = await client.evaluate(`document.querySelector('[data-data-state]')?.getAttribute('data-data-state') ?? null`).catch(() => null);
    if (dataState === 'ready') break;
    await sleep(400);
  }
  report.projectOpened = dataState === 'ready';
  report.project = { ...opened, dataState };
  say('project', JSON.stringify(report.project));
  if (report.projectOpened !== true) {
    throw new Error(`the demo project did not open: the Data station reads ${String(dataState)}. Output:\n${printed.slice(-600)}`);
  }

  await client.send('Page.enable');
  /** The screencast starts after a documented page exists: before a document loads there is no target to cast. */
  await client
    .send('Page.startScreencast', { format: 'jpeg', quality: 30, everyNthFrame: 1, maxWidth: 1280, maxHeight: 800 })
    .catch((error) => say('screencast refused', String(error)));

  const samples = [];
  const missing = [];
  for (const station of STATIONS) {
    const neutral = station.id === NEUTRAL ? 'project' : NEUTRAL;
    const neutralTitle = STATIONS.find((candidate) => candidate.id === neutral).title;
    for (let repeat = 0; repeat < REPEATS; repeat += 1) {
      const settled = await client.evaluate(settleScript(neutral, neutralTitle)).catch(() => false);
      if (settled !== true) {
        missing.push(`${neutral} would not settle before ${station.id}`);
        break;
      }
      await sleep(130);
      const loadBefore = os.loadavg()[0];
      const sample = await client.evaluate(sampleScript(station.id, station.title)).catch((error) => ({ error: String(error) }));
      if (sample?.error !== undefined) {
        missing.push(sample.error);
        say('sample failed', station.id, sample.error);
        break;
      }
      samples.push({
        station: station.id,
        repeat,
        mountMs: round(sample.mountMs),
        paintMs: round(sample.paintMs),
        frameMedianMs: round(sample.frameMedianMs),
        frames: sample.frames,
        load: Math.round(loadBefore * 100) / 100,
      });
    }
    const own = samples.filter((sample) => sample.station === station.id);
    say(station.id.padEnd(10), 'n', own.length, 'paint', round(median(own.map((sample) => sample.paintMs))), 'ms');
  }

  const cores = os.cpus().length;
  const byStation = STATIONS.map((station) => {
    const own = samples.filter((sample) => sample.station === station.id);
    const paints = own.map((sample) => sample.paintMs);
    /**
     * A wall clock is a sample of the machine, so a station is judged only when the load beside its
     * samples was at or below the core count. A median taken while the laptop was oversubscribed is
     * printed as *not judged* with the load that explains why, never asserted.
     */
    const busiest = own.length === 0 ? null : Math.max(...own.map((sample) => sample.load));
    const judged = busiest !== null && busiest <= cores;
    const paintMedian = round(median(paints));
    return {
      station: station.id,
      title: station.title,
      samples: own.length,
      mountMedianMs: round(median(own.map((sample) => sample.mountMs))),
      paintMedianMs: paintMedian,
      paintP95Ms: round(percentile(paints, 0.95)),
      paintMaxMs: paints.length === 0 ? null : Math.max(...paints),
      frameMedianMs: round(median(own.map((sample) => sample.frameMedianMs))),
      busiestLoad: busiest,
      judged,
      verdict: paintMedian === null ? 'not measured' : judged ? (paintMedian > BUDGET_MS ? 'over budget' : 'within budget') : 'not judged',
      overBudget: judged ? paintMedian > BUDGET_MS : null,
    };
  });

  report.byStation = byStation;
  report.missing = missing;
  report.framesCast = client.frames;
  report.overBudget = byStation.filter((row) => row.overBudget === true).map((row) => row.station);
  report.slowest = byStation.reduce((worst, row) => (row.paintMedianMs !== null && (worst === null || row.paintMedianMs > worst.paintMedianMs) ? row : worst), null);

  writeFileSync(
    CSV,
    [
      'station,repeat,mount_ms,paint_ms,frame_median_ms,frames',
      ...samples.map((sample) => [sample.station, sample.repeat, sample.mountMs, sample.paintMs, sample.frameMedianMs, sample.frames].join(',')),
    ].join('\n') + '\n',
  );
  writeFileSync(PROBE, `${JSON.stringify(report, null, 2)}\n`);

  say('station      n  mount  paint   p95   max  frame  load  verdict');
  for (const row of byStation) {
    const pad = (value) => String(value ?? '-').padStart(6);
    say(`${row.station.padEnd(10)}${String(row.samples).padStart(3)}${pad(row.mountMedianMs)}${pad(row.paintMedianMs)}${pad(row.paintP95Ms)}${pad(row.paintMaxMs)}${pad(row.frameMedianMs)}${pad(row.busiestLoad)}  ${row.verdict}`);
  }
  if (missing.length > 0) say('missing', JSON.stringify(missing));
  say('over budget', JSON.stringify(report.overBudget));
  say('csv', CSV);
}

main()
  .catch((error) => {
    console.error(`first-paint: failed: ${String(error?.stack ?? error)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    clearTimeout(watchdog);
    try {
      await client?.send('Page.stopScreencast');
    } catch {}
    client?.close();
    child?.kill('SIGTERM');
    await sleep(1500);
    try {
      child?.kill('SIGKILL');
    } catch {}
    rmSync(profile, { recursive: true, force: true });
  });
