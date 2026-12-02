#!/usr/bin/env node
/**
 * Cold start, warm start and first interaction, on the packaged application.
 *
 * **The metric is first paint, not window load.** `docs/perf-budget.md` says the two have been
 * confused here before: `launch.coldMs` in `docs/baseline.json` is `windowReadyMs`, which is a
 * main-process callback that fires when the document has loaded, and a document can have loaded
 * without anything having been painted. This harness reads the renderer's own entries instead —
 * `performance.getEntriesByType('paint')` for `first-paint` — and adds the document's
 * `performance.timeOrigin` to turn it into a wall clock from the moment the process was spawned.
 *
 * Cold and warm are the same binary and differ only in the profile: cold spawns on a profile that
 * did not exist, warm on the profile the previous launch left behind. Each is repeated, because a
 * single launch on a laptop somebody is using is not a number; the median is what gets reported,
 * with the sample count and the load average beside it.
 *
 * First interaction is the latency of the first keystroke after the window is ready: a key is
 * dispatched into the loop's sentence field through the debugger, and the clock runs from the
 * keydown to the first frame after the field's value changed. It is measured once per launch,
 * after first paint, so it never inflates a start number.
 *
 * Nothing appears on the owner's screen: `KEPLER_HIDDEN=1` on every launch, one profile per
 * series under a temporary directory, deleted on exit.
 *
 *   node scripts/measure-launch.mjs [--cold 7] [--warm 7] [--app <Kepler.app>] [--out <dir>]
 *
 * Heavy (an Electron launch each repeat), so run it under `~/.capy/work/kepler-mutex.sh`.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const flag = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : process.argv[at + 1];
};
const COLD = Number(flag('cold', 7));
const WARM = Number(flag('warm', 7));
const HOME = os.homedir();
const APP = path.resolve(
  flag('app', path.join(HOME, '.capy/work/kepo/l21-install/Kepler.app')),
);
const OUT = path.resolve(flag('out', path.join(HOME, '.capy/work/kepo')));
const CSV = path.join(OUT, 'l21-launch.csv');
const PROBE = path.join(OUT, 'l21-launch-probe.json');
const PORT = 9443;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const say = (...parts) => console.log(`launch: ${parts.join(' ')}`);

if (!existsSync(path.join(APP, 'Contents/MacOS/Kepler'))) {
  console.error(`launch: no packaged application at ${APP}`);
  process.exit(1);
}

class Cdp {
  #socket;
  #next = 1;
  #pending = new Map();

  static async attach(url) {
    const client = new Cdp();
    client.#socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      client.#socket.addEventListener('open', resolve, { once: true });
      client.#socket.addEventListener('error', reject, { once: true });
    });
    client.#socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id === undefined) return;
      const waiter = client.#pending.get(message.id);
      client.#pending.delete(message.id);
      if (message.error !== undefined) waiter?.reject(new Error(JSON.stringify(message.error)));
      else waiter?.resolve(message.result);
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

/**
 * The entry that exists at ready, so first paint can be read without waiting for the station
 * bodies: a paint that happened before this probe is still in `getEntriesByType('paint')`.
 */
const PAINT_PROBE = `(() => {
  const navigation = performance.getEntriesByType('navigation')[0] ?? null;
  const paints = Object.fromEntries(performance.getEntriesByType('paint').map((entry) => [entry.name, entry.startTime]));
  return {
    timeOrigin: performance.timeOrigin,
    domContentLoaded: navigation === null ? null : navigation.domContentLoadedEventEnd,
    firstPaint: paints['first-paint'] ?? null,
    firstContentfulPaint: paints['first-contentful-paint'] ?? null,
    root: document.querySelector('#root')?.childElementCount ?? 0,
  };
})()`;

/**
 * Waits for the document's paint entries rather than for `ready-to-show`: the entries are the
 * metric, and a window that has been told to hide may never raise the event that shows it.
 */
async function readPaint(client, deadlineMs) {
  const until = Date.now() + deadlineMs;
  while (Date.now() < until) {
    const probe = await client.evaluate(PAINT_PROBE).catch(() => null);
    if (probe !== null && probe.firstPaint !== null && probe.root > 0) return probe;
    await sleep(20);
  }
  return null;
}

/**
 * The application prints `kepler-window: hidden … · visible …` on every document load. A launch
 * that cannot produce that line with `visible false` is refused: on this machine the owner is
 * using the display, so a window that cannot prove it stayed hidden is a window to stop, not to
 * measure.
 */
const HIDDEN_LINE = /kepler-window: hidden (true|false) · visible (true|false)/;

function requireHidden(printed, label) {
  const match = HIDDEN_LINE.exec(printed);
  if (match === null) {
    throw new Error(`${label}: no "kepler-window" line; the window never reported whether it was hidden. Output:\n${printed.slice(-600)}`);
  }
  if (match[2] !== 'false') {
    throw new Error(`${label}: the window reported visible ${match[2]}; refusing to measure a window on the owner's screen`);
  }
  return true;
}

const FIRST_INTERACTION = `(() => new Promise((resolve) => {
  const field = document.querySelector('input[aria-label="what should the arm do"], textarea[aria-label="what should the arm do"]');
  if (field === null) { resolve({ error: 'the loop has no sentence field' }); return; }
  field.focus();
  window.__l21KeyAt = null;
  field.addEventListener('keydown', () => { window.__l21KeyAt = performance.now(); }, { once: true });
  field.addEventListener('input', () => {
    requestAnimationFrame(() => {
      resolve({
        sinceKeydownMs: window.__l21KeyAt === null ? null : performance.now() - window.__l21KeyAt,
        value: field.value,
      });
    });
  }, { once: true });
  window.__l21ArmedAt = performance.now();
}))()`;

async function measureFirstInteraction(client) {
  const armed = client.evaluate(FIRST_INTERACTION).catch((error) => ({ error: String(error) }));
  /** The promise above arms the listener; the key has to land after it is installed. */
  await sleep(120);
  await client
    .send('Input.dispatchKeyEvent', { type: 'keyDown', text: 'x', unmodifiedText: 'x', key: 'x', code: 'KeyX', windowsVirtualKeyCode: 88 })
    .catch((error) => say(`key dispatch refused: ${String(error)}`));
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'x', code: 'KeyX', windowsVirtualKeyCode: 88 }).catch(() => undefined);
  const result = await Promise.race([armed, sleep(5000).then(() => ({ error: 'no keystroke landed in 5 s' }))]);
  return result;
}

/** One launch: spawn, wait for the debugger, read the paint, take the first key, quit. */
async function launch(profile, label) {
  const child = spawn(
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
  const spawnedAt = Date.now();
  let printed = '';
  child.stdout.on('data', (chunk) => {
    printed += String(chunk);
  });
  child.stderr.on('data', (chunk) => {
    printed += String(chunk);
  });

  let client = null;
  try {
    let page = null;
    const untilPort = Date.now() + 60_000;
    while (Date.now() < untilPort && page === null) {
      const targets = await fetch(`http://127.0.0.1:${PORT}/json/list`)
        .then((answer) => answer.json())
        .catch(() => []);
      page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl !== undefined) ?? null;
      if (page === null) await sleep(25);
    }
    if (page === null) throw new Error(`no debugging port. Output:\n${printed.slice(-800)}`);
    client = await Cdp.attach(page.webSocketDebuggerUrl);
    const paint = await readPaint(client, 30_000);
    if (paint === null) throw new Error('no first-paint entry; the window never painted');
    /** The launch has painted, so it has finished loading and printed whether it stayed hidden. */
    requireHidden(printed, label);
    await client.send('Page.enable').catch(() => undefined);
    const interaction = await measureFirstInteraction(client);
    return {
      label,
      launchToFirstPaintMs: Math.round(paint.timeOrigin + paint.firstPaint - spawnedAt),
      launchToFirstContentfulPaintMs: Math.round(paint.timeOrigin + paint.firstContentfulPaint - spawnedAt),
      documentToFirstPaintMs: Math.round(paint.firstPaint),
      domContentLoadedMs: paint.domContentLoaded === null ? null : Math.round(paint.domContentLoaded),
      firstInteractionMs: interaction?.sinceKeydownMs === undefined ? null : Math.round(interaction.sinceKeydownMs),
      interactionError: interaction?.error ?? null,
    };
  } finally {
    client?.close();
    child.kill('SIGTERM');
    await sleep(1200);
    try {
      child.kill('SIGKILL');
    } catch {}
  }
}

const median = (values) => {
  const clean = values.filter((value) => typeof value === 'number' && Number.isFinite(value));
  if (clean.length === 0) return null;
  const sorted = [...clean].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return Math.round(sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle]);
};

/**
 * Cold and warm, interleaved, because a laptop's load drifts: two series run back to back measure
 * the hour as much as the profile. Each cold launch gets a profile directory of its own that did
 * not exist before it, which is what "cold" means — reusing one directory would make every launch
 * after the first a warm one wearing a cold label.
 */
async function interleaved(count, warmProfile, coldRoot) {
  const cold = [];
  const warm = [];
  for (let index = 0; index < count; index += 1) {
    const profile = path.join(coldRoot, `cold-${index + 1}`);
    const coldRun = await launch(profile, `cold-${index + 1}`);
    coldRun.load = Math.round(os.loadavg()[0] * 100) / 100;
    cold.push(coldRun);
    say('cold', index + 1, JSON.stringify(coldRun));
    const warmRun = await launch(warmProfile, `warm-${index + 1}`);
    warmRun.load = Math.round(os.loadavg()[0] * 100) / 100;
    warm.push(warmRun);
    say('warm', index + 1, JSON.stringify(warmRun));
    await sleep(600);
  }
  return { cold, warm };
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const coldProfile = mkdtempSync(path.join(os.tmpdir(), 'kepler-cold-'));
  const warmProfile = mkdtempSync(path.join(os.tmpdir(), 'kepler-warm-'));
  const report = {
    measuredAt: new Date().toISOString(),
    app: APP,
    metric: 'first-paint performance entry, added to performance.timeOrigin and measured from the spawn',
    cold: null,
    warm: null,
    load: os.loadavg(),
    cores: os.cpus().length,
    runs: [],
  };
  try {
    /** One launch nobody measures, so the first warm run is not the profile still being written. */
    say('warming the profile the warm series shares');
    await launch(path.join(warmProfile, 'profile'), 'warmup');
    say('cold and warm, interleaved');
    const both = await interleaved(Math.min(COLD, WARM), path.join(warmProfile, 'profile'), coldProfile);
    report.cold = both.cold;
    report.warm = both.warm;
    report.runs = [...report.cold, ...report.warm];
    report.coldMedian = {
      samples: report.cold.length,
      firstPaintMs: median(report.cold.map((run) => run.launchToFirstPaintMs)),
      firstContentfulPaintMs: median(report.cold.map((run) => run.launchToFirstContentfulPaintMs)),
      firstInteractionMs: median(report.cold.map((run) => run.firstInteractionMs)),
      busiestLoad: Math.max(...report.cold.map((run) => run.load)),
    };
    report.warmMedian = {
      samples: report.warm.length,
      firstPaintMs: median(report.warm.map((run) => run.launchToFirstPaintMs)),
      firstContentfulPaintMs: median(report.warm.map((run) => run.launchToFirstContentfulPaintMs)),
      firstInteractionMs: median(report.warm.map((run) => run.firstInteractionMs)),
      busiestLoad: Math.max(...report.warm.map((run) => run.load)),
    };
    report.cores = os.cpus().length;
    report.judged = report.coldMedian.busiestLoad <= report.cores && report.warmMedian.busiestLoad <= report.cores;
    writeFileSync(
      CSV,
      [
        'series,index,load,launch_to_first_paint_ms,launch_to_first_contentful_paint_ms,document_to_first_paint_ms,dom_content_loaded_ms,first_interaction_ms,interaction_error',
        ...report.runs.map((run) =>
          [
            run.label.split('-')[0],
            run.label.split('-')[1],
            run.load ?? '',
            run.launchToFirstPaintMs,
            run.launchToFirstContentfulPaintMs,
            run.documentToFirstPaintMs,
            run.domContentLoadedMs,
            run.firstInteractionMs,
            JSON.stringify(run.interactionError),
          ].join(','),
        ),
      ].join('\n') + '\n',
    );
    writeFileSync(PROBE, `${JSON.stringify(report, null, 2)}\n`);
    say('cold median', JSON.stringify(report.coldMedian));
    say('warm median', JSON.stringify(report.warmMedian));
    say('csv', CSV);
  } finally {
    /**
     * The last launch is still writing its profile when the run is over, so a removal can lose the
     * race and throw on a directory that is momentarily not empty. The numbers are already written
     * by then; a failed cleanup is not a failed measurement.
     */
    for (const directory of [coldProfile, warmProfile]) {
      try {
        rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch {}
    }
  }
}

process.on('unhandledRejection', (error) => console.error(`launch: unhandled: ${String(error?.stack ?? error)}`));
process.on('uncaughtException', (error) => console.error(`launch: uncaught: ${String(error?.stack ?? error)}`));

main().catch((error) => {
  console.error(`launch: failed: ${String(error?.stack ?? error)}`);
  process.exitCode = 1;
});
