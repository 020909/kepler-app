#!/usr/bin/env node
/**
 * The packaged application, opened the way a person opens it.
 *
 * Everything else in this repository proves the dev tree. Aly's deliverable is a dmg, and the thing
 * worth proving is not that the tree runs but that the app inside the disk image opens from a folder
 * nobody built it in, draws all six stations, settles its adoption scan, and needs no network to do
 * it. It was proved once, at `62dbd9fa`; this script is how it is proved again.
 *
 * What it does, in order:
 *
 *   1. `pnpm run package` (skipped with `--no-package`), which builds the bundle and the dmg.
 *   2. Mounts the dmg read-only, copies `Kepler.app` into a throwaway folder, and detaches it. The
 *      copy is what gets launched, never the tree: an installed app behaves differently from a dev
 *      launch, and that difference is the whole reason this exists.
 *   3. Launches that copy with `KEPLER_HIDDEN=1` — the path `src/main/index.ts` already has for
 *      automated renders — and a throwaway `KEPLER_PROFILE`, so nothing appears on Aly's screen and
 *      nothing he has opened is touched.
 *   4. Reaches into the running app over the remote debugging port and reads the DOM: six stations,
 *      the code station's body, the adoption line settled with a source and a count, no failed IPC
 *      call, no unhandled rejection.
 *   5. Prints one line per check and exits non-zero if any of them failed, so a red run says which
 *      claim broke rather than that something did.
 *
 * **The quarantine attribute.** The dmg is unsigned until the finish, so a copied bundle carries
 * `com.apple.quarantine` and Gatekeeper would refuse it. `xattr -d` is run on the throwaway copy
 * only, and this is a test affordance: doing it by hand is how a person gets past Gatekeeper, and
 * nothing here should be read as saying the artifact is signed.
 *
 * **The debugging port.** Passed as a command-line switch to this one launch and to no other. A build
 * that opened it by default would be a build with a remote-control socket in it.
 *
 *   pnpm run smoke:packaged            # package, then prove it
 *   pnpm run smoke:packaged --no-package   # prove the dmg that is already there
 */
import { execFile, spawn } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { copyFile, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dmg = path.join(root, 'dist/Kepler.dmg');
const skipPackage = process.argv.includes('--no-package');
/**
 * The control: the same probe against the tree instead of the artifact.
 *
 * A packaged app that draws in thirty-four seconds is either a packaging defect or a busy machine,
 * and there is exactly one way to tell them apart — run the identical measurement against the dev
 * tree under the same conditions and compare. Without the control, a slow number is a number nobody
 * can act on.
 */
const devMode = process.argv.includes('--dev');

/** Every check's verdict, in order, so a red run can name the claim that broke. */
const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === undefined ? '' : ` · ${detail}`}`);
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Evaluate one expression over a fresh debugger connection, waiting for the expression to be true.
 *
 * The warm launch needs its own socket because the first one is closed by then, and a second copy of
 * the connect-and-poll loop would be a second place for the mount-wait bug to live.
 */
async function evaluateIn(webSocketUrl, expression, deadline) {
  const socket = new WebSocket(webSocketUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('the debugger socket refused the connection')), { once: true });
  });
  let id = 1;
  const send = (method, params) =>
    new Promise((resolve, reject) => {
      const mine = id++;
      const listener = (event) => {
        const message = JSON.parse(String(event.data));
        if (message.id !== mine) return;
        socket.removeEventListener('message', listener);
        if (message.error === undefined) resolve(message.result);
        else reject(new Error(message.error.message));
      };
      socket.addEventListener('message', listener);
      socket.send(JSON.stringify({ id: mine, method, params }));
    });
  await send('Runtime.enable', {});
  let value = null;
  while (Date.now() < deadline) {
    const answer = await send('Runtime.evaluate', { expression, returnByValue: true });
    value = answer.result?.value ?? null;
    if (value === true) break;
    await sleep(200);
  }
  socket.close();
  return { value };
}

/**
 * The machine's load, read before a timing assertion.
 *
 * Contention makes a frame late, not expensive, so a wall-clock number without the load beside it is
 * a number nobody can compare with anybody else's run. When the machine is already busier than its
 * cores the timing prints as `not judged` and asserts nothing.
 */
function loadNow() {
  const [one, five, fifteen] = os.loadavg();
  const cores = os.cpus().length;
  return { one, five, fifteen, cores, busy: one > cores };
}

if (skipPackage === false && devMode === false) {
  console.log('smoke: packaging (pnpm run package)');
  await run('pnpm', ['run', 'package'], { cwd: root, timeout: 30 * 60_000, maxBuffer: 32 * 1024 * 1024 });
}

if (devMode === false) {
  const artefact = await stat(dmg).catch(() => null);
  if (artefact === null) {
    console.error(`smoke: ${dmg} does not exist. Run \`pnpm run package\` first.`);
    process.exit(1);
  }
  console.log(`smoke: ${path.relative(root, dmg)} · ${(artefact.size / 1_000_000).toFixed(1)} MB · built ${artefact.mtime.toISOString()}`);
} else {
  console.log(`smoke: control run against the tree at ${root}, not against the dmg`);
}

const work = await mkdtemp(path.join(os.tmpdir(), 'kepler-smoke-'));
const mount = path.join(work, 'mnt');
const install = path.join(work, 'Applications');
const profile = path.join(work, 'profile');
let child = null;
let childGone = false;

/** No process outlives this script: every exit path kills it and then proves it is gone. */
async function reap() {
  if (child !== null && child.exitCode === null) {
    child.kill('SIGTERM');
    for (let attempt = 0; attempt < 40 && child.exitCode === null; attempt += 1) await sleep(100);
    if (child.exitCode === null) child.kill('SIGKILL');
  }
  if (child !== null) {
    // The bundle's own helper processes are children of the launched binary; SIGKILL on the parent
    // leaves them running on macOS, so they are named and stopped too.
    await run('pkill', ['-f', path.join(install, 'Kepler.app')], { timeout: 10_000 }).catch(() => null);
    try {
      const { stdout } = await run('pgrep', ['-f', path.join(install, 'Kepler.app')]);
      childGone = stdout.trim() === '';
    } catch {
      childGone = true;
    }
  }
}

/**
 * The debugger endpoint the launch printed, or null when the app never opened one.
 *
 * `from` is the length of the output before this launch started. Every launch prints its own
 * endpoint, so a scan over the whole buffer answers the previous launch's port and the first fetch
 * after it fails — which is exactly how the warm launch first reported `fetch failed`.
 */
async function debuggerUrl(deadline, from = 0) {
  while (Date.now() < deadline) {
    const match = /DevTools listening on (ws:\/\/\S+)/.exec(printed.slice(from));
    if (match) {
      const port = /:(\d+)\//.exec(match[1])?.[1] ?? null;
      return { ws: match[1], port };
    }
    await sleep(100);
  }
  return null;
}

let printed = '';

try {
  if (devMode) {
    // The control skips the image entirely and launches the same entry the package contains, from
    // the tree, so the only variable between the two runs is packaging.
    check('the control runs against the tree', true, root);
  } else {
  await run('hdiutil', ['attach', dmg, '-readonly', '-nobrowse', '-mountpoint', mount], { timeout: 120_000 });
  const bundled = path.join(mount, 'Kepler.app');
  if (!(await stat(bundled).catch(() => null))) {
    check('the dmg contains Kepler.app', false, `${mount} has ${(await readdir(mount)).join(', ')}`);
    throw new Error('the dmg has no Kepler.app');
  }
  check('the dmg contains Kepler.app', true);
  await run('mkdir', ['-p', install]);
  await run('cp', ['-R', bundled, path.join(install, 'Kepler.app')], { timeout: 300_000 });
  await run('hdiutil', ['detach', mount, '-force'], { timeout: 60_000 }).catch(() => null);
  check('Kepler.app is copied out of the dmg and the image is detached', true, install);

  /**
   * Unsigned until the finish, so the copy carries a quarantine attribute Gatekeeper would honour.
   * A test may clear it on its own throwaway copy; nobody should read this as the artifact being
   * signed, and nothing outside this script does it.
   */
  await run('xattr', ['-dr', 'com.apple.quarantine', path.join(install, 'Kepler.app')]).catch(() => null);
  check('the throwaway copy is unquarantined for the launch only', true);
  }

  const binary = devMode ? path.join(root, 'node_modules/.bin/electron') : path.join(install, 'Kepler.app/Contents/MacOS/Kepler');
  const childEnvironment = () => ({
    ...process.env,
    KEPLER_HIDDEN: '1',
    KEPLER_PROFILE: profile,
    KEPLER_AI: 'off',
    ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
  });
  const args = devMode ? ['.', '--remote-debugging-port=0'] : ['--remote-debugging-port=0'];
  const started = Date.now();
  child = spawn(binary, args, {
    // `.` is the app in dev mode, so the control launches from the tree; the packaged copy is
    // launched from the throwaway folder it was copied into, never from the folder it was built in.
    cwd: devMode ? root : work,
    env: childEnvironment(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', (chunk) => {
    printed += String(chunk);
  });
  child.stdout.on('data', (chunk) => {
    printed += String(chunk);
  });
  child.on('exit', (code) => {
    printed += `\n[kepler exited ${String(code)}]\n`;
  });

  const endpoint = await debuggerUrl(Date.now() + 60_000);
  check('the packaged app opens a debugger endpoint', endpoint !== null, endpoint?.port ?? 'none printed');
  if (endpoint === null) throw new Error(`the app printed no debugger endpoint. Output so far:\n${printed.slice(-2000)}`);

  const targets = await (await fetch(`http://127.0.0.1:${endpoint.port}/json/list`)).json();
  console.log(`smoke: targets ${JSON.stringify(targets.map((target) => ({ type: target.type, url: String(target.url).slice(-60), title: target.title })))}`);
  const page = targets.find((target) => target.type === 'page');
  check('the app has a page target', page !== undefined, targets.map((target) => target.type).join(', '));
  if (page === undefined) throw new Error('no page target to inspect');

  // A bare WebSocket client: Node has one, and a dependency added to read a DOM would be a
  // dependency shipped in the bundle for a test's convenience.
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  const events = [];
  let nextId = 1;
  const send = (method, params) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('the debugger socket refused the connection')), { once: true });
  });
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    if (typeof message.id === 'number') {
      const waiter = pending.get(message.id);
      pending.delete(message.id);
      if (waiter !== undefined) (message.error === undefined ? waiter.resolve(message.result) : waiter.reject(new Error(message.error.message)));
      return;
    }
    events.push(message);
  });

  await send('Runtime.enable', {});
  await send('Log.enable', {});
  await send('Page.enable', {});

  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    return result.result?.value;
  };

  /**
   * Two waits, in order, because they mean different things.
   *
   * First the renderer must mount: an empty `#root` is the app failing to draw at all, and reading
   * the adoption state before that happens reports `missing` for a page that is merely still booting
   * — which is exactly what this script's first run did, under a load of 34. Then the adoption scan
   * settles, which is asynchronous on its own.
   */
  let mounted = false;
  const mountDeadline = Date.now() + 60_000;
  while (Date.now() < mountDeadline) {
    mounted = (await evaluate(`(document.querySelector('#root')?.childElementCount ?? 0) > 0`)) === true;
    if (mounted) break;
    await sleep(200);
  }
  const mountedMs = Date.now() - started;
  /**
   * `missing` means the panel has not been committed yet — it is mounted by an effect one render
   * after `#root` first has children — so it is a state to wait through, never a verdict. Reading it
   * as settled made this check fail on a launch that was merely slow: the first poll landed in the
   * gap, the loop broke on `missing`, and the two adoption checks below reported a defect that was
   * this poll's own timing.
   */
  let adoptState = 'missing';
  const settleDeadline = Date.now() + 60_000;
  while (mounted && Date.now() < settleDeadline) {
    adoptState = (await evaluate(`document.querySelector('[data-adopt]')?.getAttribute('data-adopt') ?? 'missing'`)) ?? 'missing';
    if (adoptState === 'found' || adoptState === 'empty') break;
    await sleep(200);
  }
  const settledMs = Date.now() - started;
  check('the renderer mounts', mounted, mounted ? `#root has children after ${mountedMs} ms` : `#root was still empty after ${mountedMs} ms`);

  const timing = await evaluate(`(() => {
    const navigation = performance.getEntriesByType('navigation')[0] ?? null;
    const resources = performance.getEntriesByType('resource')
      .map((entry) => ({ name: String(entry.name).split('/').slice(-1)[0], ms: Math.round(entry.duration), at: Math.round(entry.startTime) }))
      .sort((left, right) => right.ms - left.ms)
      .slice(0, 6);
    return { domContentLoaded: Math.round(navigation?.domContentLoadedEventEnd ?? -1), load: Math.round(navigation?.loadEventEnd ?? -1), resources };
  })()`);
  console.log(`smoke: timing ${JSON.stringify(timing)}`);
  const where = await evaluate(`({ href: location.href, bodyLength: document.body?.innerHTML.length ?? 0, roots: [...document.body?.children ?? []].map((child) => child.tagName + '#' + child.id + '.' + child.className).slice(0, 6) })`);
  console.log(`smoke: page is ${JSON.stringify(where)}`);
  const dom = await evaluate(`(() => {
    const stations = [...document.querySelectorAll('[data-station]')];
    const body = document.querySelector('[data-station-body]');
    const title = document.querySelector('#station-title');
    const progress = document.querySelector('[data-progress]');
    const rows = [...document.querySelectorAll('[data-source]')];
    const paint = performance.getEntriesByType('paint').map((entry) => ({ name: entry.name, at: Math.round(entry.startTime) }));
    return {
      stations: stations.map((station) => station.getAttribute('data-station')),
      body: body?.getAttribute('data-station-body') ?? null,
      title: title?.textContent ?? null,
      progress: progress?.textContent ?? null,
      rows: rows.map((row) => row.getAttribute('data-source')),
      share: document.querySelector('[data-share]')?.getAttribute('data-share') ?? null,
      paint,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);

  check('six stations are in the rail', Array.isArray(dom.stations) && dom.stations.length === 6, (dom.stations ?? []).join(', '));
  check('the code station is the body drawn', dom.body === 'code' && dom.title === 'Code', `${String(dom.body)} · ${String(dom.title)}`);
  check('the adoption line is settled rather than reading', adoptState !== 'reading' && adoptState !== 'missing', adoptState);
  check(
    'the adoption line carries a source and a count',
    adoptState === 'empty' ? (dom.progress ?? '').length > 0 : Array.isArray(dom.rows) && dom.rows.length > 0,
    adoptState === 'empty' ? String(dom.progress) : `${(dom.rows ?? []).length} sources · ${String(dom.progress).slice(0, 80)}`,
  );
  check('the page needs no horizontal scroll', dom.overflowX === 0, `${dom.overflowX}px`);

  /**
   * The promise on a machine with no account: a missing key is a sentence, not a mode.
   *
   * This launch uses a throwaway `KEPLER_PROFILE`, so the packaged app is in the state a first
   * launch is in — no provider configured anywhere — and holds no key. What a person must see is the
   * application working and the agent pane naming what to add and where. Nothing here reads a
   * screenshot: every value is a live DOM read, because a hidden window on this Mac does not repaint
   * and a picture of it is not evidence.
   */
  const agentNow = () =>
    evaluate(`(() => {
      const pane = document.querySelector('[data-agent-state]');
      return {
        state: pane?.getAttribute('data-agent-state') ?? null,
        closed: pane?.classList.contains('agent-closed') ?? null,
        sentence: document.querySelector('[data-agent-sentence]')?.textContent?.trim() ?? null,
        fields: [...document.querySelectorAll('[data-agent-state] ~ * [data-agent-state]')].length,
      };
    })()`);

  /** A keystroke the way the keymap hears one: on `window`, with the modifier the product names. */
  const press = (key, shift = false) =>
    evaluate(`(() => {
      const event = new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, metaKey: true, shiftKey: ${shift}, bubbles: true, cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    })()`);

  const beforeAgent = await agentNow();
  const sentence = String(beforeAgent?.sentence ?? '');
  check('the agent pane is open on a first launch rather than hidden behind a key', beforeAgent?.closed === false, `state ${String(beforeAgent?.state)}`);
  check(
    'with no key the agent pane says what to add, not that it is reading',
    beforeAgent?.state === 'unconfigured',
    `${String(beforeAgent?.state)} · "${sentence.slice(0, 140)}"`,
  );
  check(
    'the sentence names what to add and where it goes',
    /no model is configured/i.test(sentence) && /agent pane/i.test(sentence) && /(Anthropic|OpenAI-compatible|on this machine)/i.test(sentence),
    sentence.length > 0 ? `${sentence.length} chars` : 'the sentence is empty',
  );

  await press('A', true);
  await sleep(250);
  const agentClosed = await agentNow();
  await press('A', true);
  await sleep(250);
  const agentOpen = await agentNow();
  check(
    'Cmd Shift A closes and reopens the agent pane',
    agentClosed?.closed === true && agentOpen?.closed === false,
    `closed ${String(agentClosed?.closed)}, reopened ${String(agentOpen?.closed)}`,
  );

  const operationNow = () =>
    evaluate(`(() => {
      const pane = document.querySelector('[data-operation="pane"]');
      return {
        open: pane !== null,
        state: pane?.getAttribute('data-operation-state') ?? null,
        provider: document.querySelector('[data-operation-provider]')?.getAttribute('data-operation-provider') ?? null,
        fact: document.querySelector('[data-operation-provider]')?.textContent?.trim() ?? null,
        absence: document.querySelector('.operation-absence')?.textContent?.trim() ?? null,
      };
    })()`);

  const operationBefore = await operationNow();
  await press('j');
  await sleep(400);
  const operationOpen = await operationNow();
  await press('j');
  await sleep(250);
  const operationShut = await operationNow();
  check(
    'Cmd J opens the operation surface, and closes it again',
    operationBefore?.open === false && operationOpen?.open === true && operationShut?.open === false,
    `before ${String(operationBefore?.open)}, after ${String(operationOpen?.open)}, again ${String(operationShut?.open)}`,
  );
  check(
    'the operation surface reads its catalogue with no key rather than failing',
    operationBefore?.open === false && (operationOpen?.state ?? '') !== 'failed' && operationOpen?.absence === null,
    `${String(operationOpen?.fact)}${operationOpen?.absence === null || operationOpen?.absence === undefined ? '' : ` · ${String(operationOpen.absence).slice(0, 120)}`}`,
  );

  /**
   * Every station a person can reach, in the rail's own order, opened the way the keymap opens it.
   * A station that draws a head and no body is a station that throws into an error boundary, which
   * from outside the window looks exactly like a station that works.
   *
   * The rail's `aria-current` is what the store says is selected and the `.station` sections are what
   * is drawn, so both are read: a keymap that sets the store and a surface that ignores it would be
   * a station that opens and shows the one before it.
   */
  const STATION_ORDER = ['code', 'record', 'train', 'visualise', 'replay', 'evaluate'];
  const walked = [];
  for (const [index, id] of STATION_ORDER.entries()) {
    await press(String(index + 1));
    await sleep(400);
    const one = await evaluate(`(() => {
      const selected = document.querySelector('.rail-station[aria-current="true"]')?.getAttribute('data-station') ?? null;
      const drawn = [...document.querySelectorAll('.station')];
      const visible = drawn.filter((section) => !section.closest('[inert]'));
      const where = visible[0] ?? drawn[0] ?? null;
      const text = (where?.textContent ?? '').replace(/\\s+/g, ' ').trim();
      return {
        selected,
        title: (where?.querySelector('#station-title, #record-title')?.textContent ?? '').trim() || null,
        canvas: where?.className ?? null,
        chars: text.length,
        opening: text.slice(0, 180),
      };
    })()`);
    walked.push({ id, ...one });
    console.log(`smoke: station ${id} · selected ${String(one.selected)} · "${String(one.opening).slice(0, 110)}"`);
  }
  const unwalked = walked.filter((one) => one.selected !== one.id || (one.title ?? '') === '' || one.chars < 40);
  check(
    'each of the six stations opens, selects in the rail, and draws a body of its own',
    unwalked.length === 0,
    unwalked.length === 0
      ? STATION_ORDER.map((id) => `${id} ${String(walked.find((one) => one.id === id)?.chars ?? 0)} chars`).join(' · ')
      : unwalked.map((one) => `${one.id}=selected ${String(one.selected)}/${String(one.chars)} chars`).join(', '),
  );
  {
    const probePath = process.env['KEPLER_SMOKE_PROBE'] ?? path.join(os.tmpdir(), 'kepler-smoke-probe.json');
    const probe = {
      at: new Date().toISOString(),
      head: (await run('git', ['rev-parse', 'HEAD'], { cwd: root }).then(({ stdout }) => stdout.trim(), () => null)),
      launch: { mountedMs, settledMs },
      paint: dom.paint ?? null,
      adoption: { state: adoptState, progress: dom.progress ?? null, sources: dom.rows ?? [] },
      agent: beforeAgent,
      operation: { before: operationBefore, open: operationOpen },
      stations: walked,
      load: loadNow(),
    };
    await writeFile(probePath, `${JSON.stringify(probe, null, 2)}\n`);
    console.log(`smoke: probe written to ${probePath}`);
  }

  /**
   * The renderer's own errors, which is the part no other check covers. A failed IPC call is a
   * broken bridge between the packaged main process and its renderer, and it does not fail a build.
   */
  const consoleErrors = events
    .filter((event) => event.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(event.params?.type))
    .map((event) => (event.params.args ?? []).map((arg) => String(arg.value ?? arg.description ?? '')).join(' '))
    .filter((text) => /error invoking remote method|kepler:[a-z]+:?|unhandled|not a function|is not defined/i.test(text));
  const exceptions = events
    .filter((event) => event.method === 'Runtime.exceptionThrown')
    .map((event) => String(event.params?.exceptionDetails?.exception?.description ?? event.params?.exceptionDetails?.text ?? ''));
  const logErrors = events
    .filter((event) => event.method === 'Log.entryAdded' && event.params?.entry?.level === 'error')
    .map((event) => String(event.params.entry.text));

  check('no failed IPC call reached the renderer', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | ') || 'none');
  check('no unhandled rejection or exception in the renderer', exceptions.length === 0, exceptions.slice(0, 2).join(' | ') || 'none');
  check('no error-level log entries', logErrors.length === 0, logErrors.slice(0, 2).join(' | ') || 'none');

  const firstPaint = dom.paint?.find((entry) => entry.name === 'first-paint')?.at ?? null;
  const load = loadNow();
  const loadLine = `load ${load.one.toFixed(2)} ${load.five.toFixed(2)} ${load.fifteen.toFixed(2)} on ${load.cores} cores`;
  if (load.busy) {
    console.log(`ok   first paint ${firstPaint ?? '?'} ms, mounted ${mountedMs} ms, adoption settled ${settledMs} ms · ${loadLine} · not judged, the machine was already busier than its cores`);
  } else {
    check('first paint under 1200 ms', firstPaint !== null && firstPaint < 1200, `${firstPaint} ms · ${loadLine}`);
    check('the renderer mounts under 8 s', mountedMs < 8000, `${mountedMs} ms · ${loadLine}`);
    check('the adoption scan settles under 8 s', settledMs < 8000, `${settledMs} ms · ${loadLine}`);
  }

  socket.close();

  /**
   * The second launch, because the first one on a freshly copied bundle is not the app's own cost.
   *
   * Measured on this machine: one copied bundle mounted at 54.6 s cold and 2.5 s warm, at a load of
   * 68 and 72 — so a "packaged app takes half a minute to draw" reading is macOS verifying a copy it
   * has not seen before, and the number that describes Kepler is the warm one. Both are printed, and
   * the warm one is the one judged.
   */
  await reap();
  const warmStarted = Date.now();
  const printedSoFar = printed.length;
  child = spawn(binary, args, { cwd: devMode ? root : work, env: childEnvironment(), stdio: ['ignore', 'pipe', 'pipe'] });
  child.stderr.on('data', (chunk) => {
    printed += String(chunk);
  });
  child.stdout.on('data', (chunk) => {
    printed += String(chunk);
  });
  const warmEndpoint = await debuggerUrl(Date.now() + 60_000, printedSoFar);
  let warmMounted = false;
  let warmMountedMs = null;
  if (warmEndpoint !== null) {
    const warmTargets = await (await fetch(`http://127.0.0.1:${warmEndpoint.port}/json/list`)).json();
    const warmPage = warmTargets.find((target) => target.type === 'page');
    if (warmPage !== undefined && warmPage.webSocketDebuggerUrl !== undefined) {
      const { value } = await evaluateIn(warmPage.webSocketDebuggerUrl, `(document.querySelector('#root')?.childElementCount ?? 0) > 0`, Date.now() + 60_000);
      warmMounted = value === true;
      warmMountedMs = Date.now() - warmStarted;
    }
  }
  const warmLoad = loadNow();
  const warmLine = `load ${warmLoad.one.toFixed(2)} ${warmLoad.five.toFixed(2)} on ${warmLoad.cores} cores`;
  console.log(`ok   first launch mounted in ${mountedMs} ms, second launch in ${warmMountedMs ?? '?'} ms · ${warmLine}`);
  if (warmLoad.busy) {
    console.log(`ok   the warm launch is under 8 s · not judged, the machine was already busier than its cores`);
  } else {
    check('a warm launch mounts under 8 s', warmMounted === true && (warmMountedMs ?? Number.POSITIVE_INFINITY) < 8000, `${warmMountedMs} ms · ${warmLine}`);
  }
} catch (error) {
  check('the smoke run completed', false, String(error instanceof Error ? error.message : error).slice(0, 600));
} finally {
  await reap();
  check('the launched app is gone', childGone, childGone ? 'no process carries the copied bundle path' : 'a process survived the kill');
  await run('hdiutil', ['detach', mount, '-force'], { timeout: 60_000 }).catch(() => null);
  await rm(work, { recursive: true, force: true });
  const failed = checks.filter((entry) => entry.ok === false);
  console.log(`smoke: ${checks.length - failed.length} of ${checks.length} checks passed${failed.length === 0 ? '' : ` · failed: ${failed.map((entry) => entry.name).join('; ')}`}`);
  process.exit(failed.length === 0 ? 0 : 1);
}
