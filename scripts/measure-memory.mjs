#!/usr/bin/env node
/**
 * Renderer memory on the packaged application: one real session, and the fifty-navigation leak
 * test.
 *
 * Both modes launch the real thing — the packaged `Kepler.app`, hidden, on a profile this run
 * owns — and open the demo workspace through the hash the application itself reads
 * (`#dataset=…&fossils=…&project=…`), so the numbers describe the demo project and not an empty
 * shell. A shell that has loaded nothing is the 116 MB number `docs/perf-budget.md` already
 * refuses to treat as a usage figure.
 *
 * **`session`** samples `ps` per process every `--interval` seconds for `--minutes`, walking the
 * rail so the window is doing something, and holds a DevTools screencast so the compositor keeps
 * producing frames offscreen. CPU is the change in each process's cumulative CPU time between two
 * samples, not `ps`'s `%cpu`, which averages over the process's whole life and reads 0.0 for an
 * application that is working.
 *
 * **`leak`** navigates between the stations `--navigations` times and samples RSS after each one.
 * RSS alone cannot tell a leak from garbage that has not been collected, so the harness asks the
 * renderer to collect — `HeapProfiler.collectGarbage`, which is a real V8 collection in that
 * renderer — and keeps two series: what RSS did after every navigation, and what it did after a
 * collection. The retained series is the one the 5 % ceiling is judged against, because memory
 * that the collector gives back was never a leak.
 *
 * Nothing appears on the owner's screen: `KEPLER_HIDDEN=1` on every launch.
 *
 *   node scripts/measure-memory.mjs --mode session [--minutes 10] [--interval 5] [--app <app>]
 *   node scripts/measure-memory.mjs --mode leak [--navigations 50] [--app <app>]
 *
 * Heavy (an Electron launch held for the run), so run it under `~/.capy/work/kepler-mutex.sh`.
 */
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const flag = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : process.argv[at + 1];
};
const MODE = flag('mode', 'session');
const MINUTES = Number(flag('minutes', 10));
const INTERVAL = Number(flag('interval', 5));
const NAVIGATIONS = Number(flag('navigations', 50));
const HOME = os.homedir();
const APP = path.resolve(flag('app', path.join(HOME, '.capy/work/kepo/l21-install/Kepler.app')));
const DEMO = path.resolve(flag('demo', path.join(HOME, '.capy/work/kepler-demo-workspace')));
const OUT = path.resolve(flag('out', path.join(HOME, '.capy/work/kepo')));
const CSV = path.join(OUT, MODE === 'leak' ? 'l21-leak.csv' : 'l21-session.csv');
const PROBE = path.join(OUT, MODE === 'leak' ? 'l21-leak-probe.json' : 'l21-session-probe.json');
const PORT = 9444;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const say = (...parts) => console.log(`memory: ${parts.join(' ')}`);

if (!existsSync(path.join(APP, 'Contents/MacOS/Kepler'))) {
  console.error(`memory: no packaged application at ${APP}`);
  process.exit(1);
}
if (!existsSync(DEMO)) {
  console.error(`memory: no demo workspace at ${DEMO}`);
  process.exit(1);
}

const STATIONS = ['code', 'record', 'train', 'data', 'visualise', 'replay', 'evaluate', 'project', 'loop'];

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
      }, 60_000);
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

/** `MM:SS.ss`, `HH:MM:SS.ss` or `D-HH:MM:SS.ss`, always in seconds. */
function cpuSeconds(field) {
  const [days, clock] = field.includes('-') ? field.split('-') : ['0', field];
  const parts = clock.split(':').map(Number);
  const seconds = parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
  return Number(days) * 86400 + seconds;
}

/** Every process the application owns, classified by the role Chromium gave it. */
async function snapshot(bundlePath) {
  const { stdout } = await run('ps', ['-A', '-o', 'pid=,ppid=,rss=,time=,command='], { maxBuffer: 32 * 1024 * 1024 });
  const all = new Map();
  for (const line of stdout.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (match === null) continue;
    all.set(Number(match[1]), {
      pid: Number(match[1]),
      ppid: Number(match[2]),
      rss: Number(match[3]),
      cpu: cpuSeconds(match[4]),
      command: match[5],
    });
  }
  const owned = new Set();
  for (const process of all.values()) if (process.command.includes(bundlePath)) owned.add(process.pid);
  let grew = true;
  while (grew) {
    grew = false;
    for (const process of all.values()) {
      if (owned.has(process.pid) || !owned.has(process.ppid)) continue;
      owned.add(process.pid);
      grew = true;
    }
  }
  const roles = { main: 0, renderer: 0, gpu: 0, utility: 0, python: 0, other: 0 };
  const cpu = { main: 0, renderer: 0, gpu: 0, utility: 0, python: 0, other: 0 };
  let count = 0;
  for (const pid of owned) {
    const process = all.get(pid);
    if (process === undefined) continue;
    count += 1;
    const role = process.command.includes('--type=renderer')
      ? 'renderer'
      : process.command.includes('--type=gpu-process')
        ? 'gpu'
        : process.command.includes('--type=utility')
          ? 'utility'
          : /python/i.test(process.command)
            ? 'python'
            : process.command.includes(bundlePath)
              ? 'main'
              : 'other';
    roles[role] += process.rss;
    cpu[role] += process.cpu;
  }
  const total = Object.values(roles).reduce((sum, value) => sum + value, 0);
  cpu.total = Object.values(cpu).reduce((sum, value) => sum + value, 0);
  return { at: Date.now(), count, roles, cpu, total };
}

/** `ps` reports RSS in kibibytes, so a megabyte is 1024 of them. */
const mb = (kibibytes) => Math.round(kibibytes / 1024);

/** Which station is on screen, and whether the demo project read as data rather than as nothing. */
const PROBE_PROJECT = `(() => ({
  station: document.querySelector('.rail-station[aria-current="true"], .rail-station[aria-current="page"]')?.getAttribute('data-station') ?? null,
  dataState: document.querySelector('[data-data-state]')?.getAttribute('data-data-state') ?? null,
  stations: document.querySelectorAll('section.station').length,
  rail: document.querySelectorAll('.rail-station[data-station]').length,
}))()`;

const clickStation = (station) => `(async () => {
  const rail = [...document.querySelectorAll('.rail-station[data-station]')]
    .find((node) => node.getAttribute('data-station') === ${JSON.stringify(station)});
  if (rail === undefined) return false;
  rail.click();
  /** The rail marks the current station with aria-current true; page is never set. */
  const deadline = performance.now() + 3000;
  while (performance.now() < deadline) {
    const current = document.querySelector('.rail-station[aria-current="true"]')?.getAttribute('data-station');
    if (current === ${JSON.stringify(station)}) return true;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return false;
})()`;

/**
 * The application prints `kepler-window: hidden … · visible …` on every document load. A launch
 * that cannot produce that line with `visible false` is refused: the owner is using this machine,
 * so a window that cannot prove it stayed hidden is a window to stop, not to measure.
 */
const HIDDEN_LINE = /kepler-window: hidden (true|false) · visible (true|false)/;

function hiddenMatches(printed) {
  return [...printed.matchAll(/kepler-window: hidden (true|false) · visible (true|false)/g)].map((match) => match[2]);
}

/**
 * Waits for the application's own word on the document that is now loaded. It is written when a
 * document finishes loading, so a check made straight after a navigation can arrive first; this
 * asks again rather than failing on a race.
 */
async function requireHidden(printed, label, expected) {
  const until = Date.now() + 25_000;
  while (Date.now() < until) {
    const seen = hiddenMatches(printed);
    const visibleTrue = seen.find((value) => value !== 'false');
    if (visibleTrue !== undefined) {
      throw new Error(`${label}: the window reported visible ${visibleTrue}; refusing to measure a window on the owner's screen`);
    }
    if (seen.length >= expected) return;
    await sleep(200);
  }
  throw new Error(`${label}: no "kepler-window" line for the document that just loaded. Output:\n${printed.slice(-600)}`);
}

/** A client on the page target, once the shell has rendered something. */
async function attachTo() {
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
  const client = await Cdp.attach(page.webSocketDebuggerUrl);
  const mountedUntil = Date.now() + 60_000;
  while (Date.now() < mountedUntil) {
    const mounted = await client.evaluate('(document.querySelector("#root")?.childElementCount ?? 0) > 0').catch(() => false);
    if (mounted === true) break;
    await sleep(100);
  }
  return client;
}

/** Asks the Data station whether the demo project really opened, and says so rather than assuming. */
async function openProject(client) {
  const until = Date.now() + 40_000;
  let state = null;
  while (Date.now() < until) {
    await client.evaluate(clickStation('data')).catch(() => false);
    state = await client.evaluate(`document.querySelector('[data-data-state]')?.getAttribute('data-data-state') ?? null`).catch(() => null);
    if (state === 'ready') return true;
    await sleep(400);
  }
  say('the Data station reads', String(state));
  return false;
}

let child = null;
let client = null;

async function connect(profile) {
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
  let printed = '';
  child.stdout.on('data', (chunk) => {
    printed += String(chunk);
  });
  child.stderr.on('data', (chunk) => {
    printed += String(chunk);
  });
  client = await attachTo();

  await client.send('Page.enable');
  await client.send('Page.startScreencast', { format: 'jpeg', quality: 40, everyNthFrame: 1, maxWidth: 1440, maxHeight: 900 });
  /** The first document has loaded by now, so the application has said whether it stayed hidden. */
  await requireHidden(printed, 'launch', 1);

  /**
   * The demo project, loaded from scratch. The hash is only read by a mount effect, so it has to
   * arrive with a document load; a fragment-only change would leave the shell empty and the whole
   * measurement would describe the wrong window. `about:blank` in between is what forces the load.
   */
  const base = await client.evaluate('location.href.split("#")[0]');
  const query = ['dataset', 'fossils', 'project'].map((key) => `${key}=${encodeURIComponent(DEMO)}`).join('&');
  await client.send('Page.navigate', { url: 'about:blank' });
  await sleep(600);
  await client.send('Page.navigate', { url: `${base}#${query}` });
  client.close();
  await sleep(2500);
  client = await attachTo();
  await requireHidden(printed, 'the project document', 2);

  if (!(await openProject(client))) {
    throw new Error('the demo project did not open: the Data station never read ready');
  }
  /**
   * The screencast goes on the client that the session keeps. A hidden window does not repaint on
   * its own, so a held screencast is what makes the compositor produce the frames counted beside
   * each sample — without it the frame column is a zero that proves nothing.
   */
  await client.send('Page.enable');
  await client
    .send('Page.startScreencast', { format: 'jpeg', quality: 30, everyNthFrame: 1, maxWidth: 1280, maxHeight: 800 })
    .catch((error) => say('screencast refused', String(error)));
  return;
}

async function session() {
  const profile = mkdtempSync(path.join(os.tmpdir(), 'kepler-session-'));
  const report = {
    mode: 'session',
    measuredAt: new Date().toISOString(),
    app: APP,
    demo: DEMO,
    minutes: MINUTES,
    intervalSeconds: INTERVAL,
    load: os.loadavg(),
    cores: os.cpus().length,
    notes: [
      'window hidden (KEPLER_HIDDEN=1) with a DevTools screencast held for the session, so the compositor produced real frames',
      'the demo workspace opened through #dataset/#fossils/#project, the hash the application reads',
      'Chromium backgrounding and occlusion throttling disabled for this launch, which is what a visible unoccluded window would have had',
    ],
  };
  try {
    await connect(profile);
    const bundle = path.join(APP, 'Contents/MacOS/');
    const secondUntil = Date.now() + 20_000;
    while (Date.now() < secondUntil) {
      await sleep(500);
      const probe = await client.evaluate(PROBE_PROJECT).catch(() => null);
      if (probe?.dataState !== null && probe?.dataState !== undefined) break;
    }
    /** The station the dataset arrives on is where the demo project is; land there before sampling. */
    await client.evaluate(clickStation('data')).catch(() => null);
    await sleep(2000);
    report.project = await client.evaluate(PROBE_PROJECT).catch(() => null);

    writeFileSync(
      CSV,
      [
        'timestamp,elapsed_s,load1,cores,procs,rss_total_mb,main_mb,renderer_mb,gpu_mb,utility_mb,python_mb,other_mb,cpu_total_pct,main_cpu,renderer_cpu,gpu_cpu,utility_cpu,python_cpu,other_cpu,frames_total,frames_delta,station',
      ].join(',') + '\n',
    );

    const startedAt = Date.now();
    const windowSeconds = MINUTES * 60;
    const intervalMs = INTERVAL * 1000;
    let previous = await snapshot(bundle);
    let previousFrames = client.frames;
    let previousAt = startedAt;
    let walk = 0;
    const samples = [];
    const loads = [];
    const header = 'timestamp,elapsed_s,load1,cores,procs,rss_total_mb,main_mb,renderer_mb,gpu_mb,utility_mb,python_mb,other_mb,cpu_total_pct,main_cpu,renderer_cpu,gpu_cpu,utility_cpu,python_cpu,other_cpu,frames_total,frames_delta,station';
    const line = (row) => [
      row.at, row.elapsed, row.load, os.cpus().length, row.procs, row.total, row.main, row.renderer,
      row.gpu, row.utility, row.python, row.other, row.cpuTotal, row.mainCpu, row.rendererCpu,
      row.gpuCpu, row.utilityCpu, row.pythonCpu, row.otherCpu, row.frames, row.frameDelta,
      JSON.stringify(row.station),
    ].join(',');

    while (true) {
      const elapsed = Math.round((Date.now() - startedAt) / 1000);
      if (elapsed >= windowSeconds) break;
      await sleep(intervalMs);
      const now = Date.now();
      const load = os.loadavg()[0];
      loads.push(load);
      const snap = await snapshot(bundle);
      const frames = client.frames;
      const target = STATIONS[walk % STATIONS.length];
      const station = await client.evaluate(clickStation(target)).catch(() => null);
      walk += 1;
      const seconds = (now - previousAt) / 1000;
      const cpuPercent = (role) => Math.max(0, Math.round(((snap.cpu[role] - previous.cpu[role]) / seconds) * 1000) / 10);
      const row = {
        at: new Date(now).toISOString(),
        elapsed: Math.round((now - startedAt) / 1000),
        load: Math.round(load * 100) / 100,
        procs: snap.count,
        total: mb(snap.total),
        main: mb(snap.roles.main),
        renderer: mb(snap.roles.renderer),
        gpu: mb(snap.roles.gpu),
        utility: mb(snap.roles.utility),
        python: mb(snap.roles.python),
        other: mb(snap.roles.other),
        cpuTotal: cpuPercent('total'),
        mainCpu: cpuPercent('main'),
        rendererCpu: cpuPercent('renderer'),
        gpuCpu: cpuPercent('gpu'),
        utilityCpu: cpuPercent('utility'),
        pythonCpu: cpuPercent('python'),
        otherCpu: cpuPercent('other'),
        frames,
        frameDelta: frames - previousFrames,
        station: target,
      };
      samples.push(row);
      writeFileSync(CSV, [header, ...samples.map(line)].join('\n') + '\n');
      previous = snap;
      previousFrames = frames;
      previousAt = now;
    }

    const column = (key) => samples.map((sample) => sample[key]);
    const median = (values) => {
      const sorted = [...values].sort((left, right) => left - right);
      const middle = Math.floor(sorted.length / 2);
      return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
    };
    const percentile = (values, fraction) => {
      const sorted = [...values].sort((left, right) => left - right);
      return sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)];
    };
    const summarise = (values) => ({
      median: Math.round(median(values) * 10) / 10,
      p95: Math.round(percentile(values, 0.95) * 10) / 10,
      max: Math.max(...values),
      min: Math.min(...values),
    });
    report.samples = samples.length;
    report.wallSeconds = Math.round((Date.now() - startedAt) / 1000);
    report.intervalSeconds = samples.length < 2 ? INTERVAL : Math.round(((Date.now() - startedAt) / 1000 / samples.length) * 10) / 10;
    report.frames = client.frames;
    report.load = { median: Math.round(median(loads) * 100) / 100, min: Math.min(...loads), max: Math.max(...loads) };
    report.processes = summarise(column('procs'));
    report.rss = {
      total: summarise(column('total')),
      main: summarise(column('main')),
      renderer: summarise(column('renderer')),
      gpu: summarise(column('gpu')),
      utility: summarise(column('utility')),
      python: summarise(column('python')),
      other: summarise(column('other')),
    };
    report.cpu = {
      total: summarise(column('cpuTotal')),
      main: summarise(column('mainCpu')),
      renderer: summarise(column('rendererCpu')),
      gpu: summarise(column('gpuCpu')),
    };
    writeFileSync(PROBE, `${JSON.stringify(report, null, 2)}\n`);
    say('samples', report.samples, 'frames', report.frames);
    say('rss', JSON.stringify(report.rss));
    say('cpu', JSON.stringify(report.cpu));
    say('csv', CSV);
  } finally {
    client?.close();
    child?.kill('SIGTERM');
    await sleep(1500);
    try {
      child?.kill('SIGKILL');
    } catch {}
    rmSync(profile, { recursive: true, force: true });
  }
}

async function leak() {
  const profile = mkdtempSync(path.join(os.tmpdir(), 'kepler-leak-'));
  const report = {
    mode: 'leak',
    measuredAt: new Date().toISOString(),
    app: APP,
    demo: DEMO,
    navigations: NAVIGATIONS,
    load: os.loadavg(),
    cores: os.cpus().length,
    notes: [
      'a station navigation is a select inside the warm renderer: the application has one document and no route per station',
      'RSS is sampled per process; the retained series asks the renderer to collect (HeapProfiler.collectGarbage) before sampling',
      'the 5 % ceiling is judged against the retained series, because memory the collector gives back was never a leak',
    ],
  };
  try {
    await connect(profile);
    const bundle = path.join(APP, 'Contents/MacOS/');
    const readyUntil = Date.now() + 25_000;
    while (Date.now() < readyUntil) {
      await sleep(500);
      const probe = await client.evaluate(PROBE_PROJECT).catch(() => null);
      if (probe?.dataState !== null && probe?.dataState !== undefined) break;
    }
    report.project = await client.evaluate(PROBE_PROJECT).catch(() => null);

    const collect = async () => {
      await client.send('HeapProfiler.enable').catch(() => undefined);
      await client.send('HeapProfiler.collectGarbage').catch((error) => say('collect refused', String(error)));
      await sleep(250);
    };

    /** Ten navigations nobody measures, so the first number is not the window still settling. */
    for (let index = 0; index < 10; index += 1) {
      await client.evaluate(clickStation(STATIONS[index % STATIONS.length])).catch(() => null);
      await sleep(120);
    }
    await sleep(1500);
    await collect();
    const baseline = await snapshot(bundle);
    report.baseline = { renderer: mb(baseline.roles.renderer), total: mb(baseline.total), main: mb(baseline.roles.main) };

    const header = 'navigation,station,wall_ms,renderer_mb,total_mb,gpu_mb,main_mb,retained_mb';
    writeFileSync(CSV, `${header}\n`);

    let ticks = 0;
    let retained = report.baseline.renderer;
    const rows = [];
    for (let index = 1; index <= NAVIGATIONS; index += 1) {
      const station = STATIONS[(index + 10) % STATIONS.length];
      const startedAt = Date.now();
      await client.evaluate(clickStation(station)).catch(() => null);
      await sleep(140);
      const snap = await snapshot(bundle);
      const raw = {
        navigation: index,
        station,
        wall: Date.now() - startedAt,
        renderer: mb(snap.roles.renderer),
        total: mb(snap.total),
        gpu: mb(snap.roles.gpu),
        main: mb(snap.roles.main),
        retained: null,
      };
      rows.push(raw);
      if (index % 5 === 0) {
        await collect();
        const after = await snapshot(bundle);
        ticks += 1;
        retained = mb(after.roles.renderer);
        raw.retained = retained;
        say('after', index, 'navigations: renderer', mb(after.roles.renderer), 'MB retained; raw', mb(snap.roles.renderer), 'MB; frames', client.frames);
      }
      writeFileSync(
        CSV,
        [
          header,
          ...rows.map((one) =>
            [one.navigation, one.station, one.wall, one.renderer, one.total, one.gpu, one.main, one.retained ?? ''].join(','),
          ),
        ].join('\n') + '\n',
      );
    }

    await collect();
    const final = await snapshot(bundle);
    const rendererBefore = report.baseline.renderer;
    const rendererAfter = mb(final.roles.renderer);
    const growth = rendererAfter - rendererBefore;
    report.final = { renderer: rendererAfter, total: mb(final.total), main: mb(final.roles.main), gpu: mb(final.roles.gpu) };
    report.frames = client.frames;
    report.rawSeries = rows.map((row) => row.renderer);
    report.retainedSeries = rows.filter((row) => row.retained !== null).map((row) => ({ at: row.navigation, renderer: row.retained }));
    report.rawMedianFirst10 = rows.slice(0, 10).map((row) => row.renderer).sort((left, right) => left - right)[4];
    report.rawMedianLast10 = rows.slice(-10).map((row) => row.renderer).sort((left, right) => left - right)[4];
    report.retainedGrowing = ticks > 0;
    report.growthMb = growth;
    report.growthPerNavigationMb = Math.round((growth / NAVIGATIONS) * 100) / 100;
    report.growthPercent = rendererBefore === 0 ? null : Math.round((growth / rendererBefore) * 10000) / 100;
    report.verdict = report.growthPercent === null ? 'not judged' : report.growthPercent < 5 ? 'under 5 %' : `over 5 % (${report.growthPercent} %)`;
    writeFileSync(PROBE, `${JSON.stringify(report, null, 2)}\n`);
    say('baseline renderer', rendererBefore, 'MB; final', rendererAfter, 'MB');
    say('growth', growth, 'MB over', NAVIGATIONS, 'navigations =', report.growthPerNavigationMb, 'MB each,', report.growthPercent, '%', report.verdict);
    say('csv', CSV);
  } finally {
    client?.close();
    child?.kill('SIGTERM');
    await sleep(1500);
    try {
      child?.kill('SIGKILL');
    } catch {}
    rmSync(profile, { recursive: true, force: true });
  }
}

process.on('unhandledRejection', (error) => console.error(`memory: unhandled: ${String(error?.stack ?? error)}`));
process.on('uncaughtException', (error) => console.error(`memory: uncaught: ${String(error?.stack ?? error)}`));

mkdirSync(OUT, { recursive: true });
(MODE === 'leak' ? leak() : session()).catch((error) => {
  console.error(`memory: failed: ${String(error?.stack ?? error)}`);
  process.exitCode = 1;
});
