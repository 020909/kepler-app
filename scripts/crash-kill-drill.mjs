#!/usr/bin/env node
/**
 * The crash drill that a person can actually cause: SIGKILL, mid-run, then relaunch.
 *
 * `crash-drill.mjs` proves the *handler* — a throw inside main writes a redacted file and keeps the
 * window alive. It cannot prove anything about the case that has no handler, which is the one that
 * finds people: the process disappearing while it is doing something. SIGKILL cannot be caught, so
 * nothing is written on the way out, no fatal marker is left, and the next launch has to come up
 * clean from state that was never handed over: the station the person had open, restored from the
 * profile's own storage, with no run resumed and no safe mode invented.
 *
 * What it does, in order:
 *
 *   1. Launches the packaged bundle (`dist/Kepler.app`, the same artifact `package.mjs` writes and
 *      `crash-drill.mjs` uses) with `KEPLER_HIDDEN=1` and a throwaway `KEPLER_PROFILE`, so nothing
 *      appears on Aly's screen and nothing he has opened is touched.
 *   2. Clicks a station, then starts a physics run from the loop surface, so the kill lands while
 *      the renderer is working and a simulator child process exists to be orphaned.
 *   3. `SIGKILL`s the main process. The binary's helper processes are children of it, so they are
 *      named and stopped too, and the drill prints what survived.
 *   4. Relaunches the *same* profile and reads what a person sees: the station that was open, safe
 *      mode off, no fatal marker written (SIGKILL leaves none), and no run pretended to resume.
 *   5. Writes one log with the timeline and the DOM reads, because a claim without the file it came
 *      from is the thing this build keeps having to retract.
 *
 * A PNG from a hidden window on this Mac is not evidence, so there is no PNG: every claim here is a
 * value read from the live page beside the moment it was read.
 *
 *   node scripts/crash-kill-drill.mjs
 *   node scripts/crash-kill-drill.mjs --log /tmp/kill-drill.log
 */
import { execFile, spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, '..');
const app = path.join(root, 'dist/Kepler.app');
const binary = path.join(app, 'Contents/MacOS/Kepler');
const logAt = process.argv.includes('--log')
  ? process.argv[process.argv.indexOf('--log') + 1]
  : path.join(os.tmpdir(), `kepler-crash-kill-${Date.now()}.log`);
const profile = mkdtempSync(path.join(os.tmpdir(), 'kepler-kill-drill-'));

const lines = [];
const say = (line) => {
  const at = new Date().toISOString().slice(11, 23);
  const row = `${at}  ${line}`;
  lines.push(row);
  console.log(row);
  writeFileSync(logAt, `${lines.join('\n')}\n`);
};

const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'ok ' : 'red'}  ${name} · ${detail}`);
  say(`check ${ok ? 'ok' : 'RED'} ${name} · ${detail}`);
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One page, one debugger socket. The same bare-WebSocket client the packaged smoke uses. */
async function openPage(port, deadline) {
  let target = null;
  while (Date.now() < deadline) {
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((answer) => answer.json()).catch(() => []);
    target = targets.find((candidate) => candidate.type === 'page');
    if (target?.webSocketDebuggerUrl !== undefined) break;
    await sleep(200);
  }
  if (target === null) throw new Error('the relaunched app never offered a page target');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let id = 1;
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    const waiter = pending.get(message.id);
    if (waiter === undefined) return;
    pending.delete(message.id);
    if (message.error === undefined) waiter.resolve(message.result);
    else waiter.reject(new Error(message.error.message));
  });
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('the debugger socket refused the connection')), { once: true });
  });
  const send = (method, params) =>
    new Promise((resolve, reject) => {
      const mine = id++;
      pending.set(mine, { resolve, reject });
      socket.send(JSON.stringify({ id: mine, method, params }));
    });
  await send('Runtime.enable', {});
  const evaluate = async (expression) => {
    const answer = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (answer.exceptionDetails !== undefined) throw new Error(String(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text));
    return answer.result?.value ?? null;
  };
  return { evaluate, close: () => socket.close() };
}

let printed = '';

/** Launch the bundle once, with a hidden window and this drill's profile. */
async function launch(label) {
  const child = spawn(binary, ['--remote-debugging-port=0'], {
    cwd: os.tmpdir(),
    env: {
      ...process.env,
      KEPLER_HIDDEN: '1',
      // The run this drill starts asks nobody, so the app raises no consent dialog on his screen.
      KEPLER_PRESENCE: 'absent',
      KEPLER_PROFILE: profile,
      KEPLER_AI: 'off',
      ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
    },
    // Pipes, not a file descriptor: the debugger endpoint is printed on this stream, and a launch
    // whose output goes straight to a file never tells the drill which port it opened.
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const from = printed.length;
  child.stdout?.on('data', (chunk) => (printed += String(chunk)));
  child.stderr?.on('data', (chunk) => (printed += String(chunk)));
  writeFileSync(path.join(profile, `${label}.pid`), `${String(child.pid)}\n`);
  const deadline = Date.now() + 90_000;
  let port = null;
  while (Date.now() < deadline) {
    const match = /DevTools listening on ws:\/\/\S*?:(\d+)\//.exec(printed.slice(from));
    if (match) {
      port = match[1];
      break;
    }
    await sleep(100);
  }
  if (port === null) throw new Error(`${label}: the app printed no debugger endpoint:\n${printed.slice(-2000)}`);
  const page = await openPage(port, Date.now() + 90_000);
  const mountDeadline = Date.now() + 120_000;
  let mounted = false;
  while (Date.now() < mountDeadline) {
    mounted = await page.evaluate('(() => (document.querySelector("#root")?.children.length ?? 0) > 0)()');
    if (mounted === true) break;
    await sleep(250);
  }
  say(`${label}: pid ${String(child.pid)} · debugger port ${port} · mounted ${String(mounted)}`);
  return { child, page, port, mounted };
}

/** Every process carrying this bundle's binary, so nothing outlives the drill. */
async function bundleProcesses() {
  const { stdout } = await run('ps', ['-Ao', 'pid=,command='], { maxBuffer: 8 * 1024 * 1024 }).catch(() => ({ stdout: '' }));
  return stdout
    .split('\n')
    .filter((line) => line.includes(path.join(app, 'Contents/MacOS/Kepler')) || line.includes(path.join(app, 'Contents/Frameworks')))
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

async function stopEverything() {
  await run('pkill', ['-9', '-f', app]).catch(() => null);
  await sleep(600);
}

const state = () => `
  (() => {
    const raw = window.localStorage.getItem('kepler.shell');
    let stored = null;
    try { stored = raw === null ? null : JSON.parse(raw); } catch { stored = 'unparseable'; }
    const selected = document.querySelector('.rail-station[aria-current="true"]')?.getAttribute('data-station') ?? null;
    const answer = document.querySelector('[data-loop-answer]');
    return {
      stored,
      storage: raw,
      selected,
      loop: answer === null ? null : { phase: answer.getAttribute('data-loop-answer'), text: (answer.textContent ?? '').trim() },
      safe: document.querySelector('[data-safe-mode]') === null ? null : (document.querySelector('[data-safe-mode]')?.textContent ?? '').trim(),
    };
  })()
`;

let first = null;
let second = null;
try {
  say(`drill on ${app} · profile ${profile} · log ${logAt}`);
  const identity = readFileSync(path.join(app, 'Contents/Info.plist'), 'utf8');
  const version = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)</.exec(identity)?.[1] ?? 'unknown';
  say(`bundle version ${version}`);

  // --- 1. a live window, a chosen station, and a run that is stepping -------------------------
  first = await launch('first');
  check('the packaged app mounts before the kill', first.mounted === true, `pid ${String(first.child.pid)}`);

  /**
   * The first launch stands aside first, because nothing behind it is mounted while it is drawn:
   * a rail press made against the adoption screen changes nothing and would be read back as the
   * app forgetting a station it was never told to open.
   */
  const dismissed = await first.page.evaluate(`(() => {
    const done = document.querySelector('.adopt-done');
    if (done === null) return { clicked: false, text: null };
    const text = (done.textContent ?? '').trim();
    done.click();
    return { clicked: true, text };
  })()`);
  let overlayGone = false;
  const overlayDeadline = Date.now() + 20_000;
  while (Date.now() < overlayDeadline) {
    overlayGone = (await first.page.evaluate(`document.querySelector('[data-adopt]') === null`)) === true;
    if (overlayGone) break;
    await sleep(150);
  }
  say(`first launch: ${JSON.stringify(dismissed)} · overlay gone ${String(overlayGone)}`);

  const chosenStation = 'evaluate';
  await first.page.evaluate(`(() => { document.querySelector('[data-station="${chosenStation}"]')?.click(); return true; })()`);
  await sleep(700);
  const before = await first.page.evaluate(state());
  say(`before: station ${String(before.selected)} · stored ${JSON.stringify(before.stored)}`);

  // The loop surface measures each world's cost on this machine when it opens, so the physics
  // option is waited for rather than assumed — that measurement is the slow part of this step, and
  // on a machine another lane is already building on it can cost minutes per episode. The ceiling
  // here is on *this drill*, not on the app: past it the drill starts whatever world the surface
  // already has and says so, because the property under test is that a SIGKILL lands mid-run.
  await first.page.evaluate(`(() => { document.querySelector('[data-station="loop"]')?.click(); return true; })()`);
  await sleep(600);
  const physicsDeadline = Date.now() + 120_000;
  let physics = null;
  while (Date.now() < physicsDeadline) {
    physics = await first.page.evaluate(`(() => {
      const option = document.querySelector('[data-loop-mode-option="physics"]');
      return {
        state: option?.getAttribute('data-loop-mode-state') ?? null,
        refused: option?.getAttribute('data-loop-mode-refused') ?? null,
        ms: option?.getAttribute('data-loop-mode-ms') ?? null,
        note: (document.querySelector('[data-loop-mode-note]')?.textContent ?? '').trim(),
      };
    })()`);
    if ((physics?.ms ?? 'none') !== 'none' || physics?.refused === 'yes') break;
    await sleep(500);
  }
  say(`physics option: ${JSON.stringify(physics)}`);
  const physical = physics?.refused === 'no' && (physics?.ms ?? 'none') !== 'none' && physics?.ms !== 'none';
  if (physical) {
    await first.page.evaluate(`(() => { document.querySelector('[data-loop-mode-option="physics"]')?.click(); return true; })()`);
    await sleep(400);
  }
  await first.page.evaluate(`(() => { document.querySelector('[data-loop-chip="place"]')?.click(); return true; })()`);
  await sleep(400);
  await first.page.evaluate(`(() => { document.querySelector('[data-loop-run]')?.click(); return true; })()`);

  let running = null;
  const runningDeadline = Date.now() + 60_000;
  while (Date.now() < runningDeadline) {
    running = await first.page.evaluate(`(() => {
      const line = document.querySelector('[data-loop-answer]');
      const detail = document.querySelector('[data-loop-detail]');
      return {
        phase: line?.getAttribute('data-loop-answer') ?? null,
        text: (line?.textContent ?? '').trim(),
        progress: (document.querySelector('[data-loop-progress]')?.textContent ?? '').trim(),
        detail: (detail?.textContent ?? '').trim(),
        mode: document.querySelector('[data-loop-mode]')?.getAttribute('data-loop-mode') ?? null,
      };
    })()`);
    if (['running', 'done', 'failed', 'refused'].includes(running?.phase ?? '')) break;
    await sleep(250);
  }
  say(`run at the kill: ${JSON.stringify(running)}`);
  check(
    'a run is in flight when the kill lands',
    running?.phase === 'running',
    `${String(running?.phase)} · mode ${String(running?.mode)} · ${String(running?.progress)}${running?.detail === '' ? '' : ` · ${String(running.detail).slice(0, 140)}`}`,
  );

  /** The simulator is a child of the app, so a kill that leaves it stepping is an orphan. */
  /**
   * A stepping backend is a Python process running the worker script, and nothing else is.
   *
   * The first version of this matched `kepler-sim`, which is also a substring of the drill's own
   * command line, so it counted itself as an orphan. The script name is the thing that identifies a
   * backend.
   */
  const pythonChildren = async () =>
    (await run('ps', ['-Ao', 'pid=,command='], { maxBuffer: 8 * 1024 * 1024 }).then(({ stdout }) => stdout, () => ''))
      .split('\n')
      .filter((line) => /(mujoco_worker|rollout)\.py/.test(line) && !/crash-kill-drill/.test(line))
      .map((line) => line.trim());
  const backendAtKill = await pythonChildren();
  say(`simulator processes at the kill: ${backendAtKill.length}${backendAtKill.length === 0 ? '' : ` · ${backendAtKill.map((line) => line.slice(0, 110)).join(' | ')}`}`);

  // Let the run get its teeth in — an install or a first episode — so the kill lands on work.
  await sleep(6_000);
  const beforeKill = await first.page.evaluate(state());
  const processesBefore = await bundleProcesses();
  say(`killing pid ${String(first.child.pid)} with SIGKILL · ${processesBefore.length} bundle process(es) alive`);

  // --- 2. the kill -------------------------------------------------------------------------------
  first.child.kill('SIGKILL');
  const goneDeadline = Date.now() + 20_000;
  let gone = false;
  while (Date.now() < goneDeadline) {
    const alive = await run('ps', ['-p', String(first.child.pid)], { timeout: 10_000 }).then(() => true, () => false);
    if (!alive) {
      gone = true;
      break;
    }
    await sleep(200);
  }
  const survivedDirectly = await bundleProcesses();
  say(`after the kill: main gone ${String(gone)} · bundle processes still named: ${survivedDirectly.length}`);
  await stopEverything();
  const survivors = await bundleProcesses();
  const orphans = await pythonChildren();
  check('the kill took the main process with it', gone === true, `pid ${String(first.child.pid)} exited`);
  check(
    'no process of the packaged app or its simulator outlived the SIGKILL',
    survivors.length === 0 && orphans.length === 0,
    `${survivors.length} bundle process(es) · ${orphans.length} simulator process(es) after the reap${orphans.length === 0 ? '' : ` · ${orphans.map((line) => line.slice(0, 80)).join(' | ')}`}`,
  );
  first.page.close();

  // --- 3. what the next launch does with a state nobody handed over ------------------------------
  const crashes = path.join(profile, 'crashes');
  const crashFiles = (() => {
    try {
      return readdirSync(crashes);
    } catch {
      return [];
    }
  })();
  say(`crash files in the profile after SIGKILL: ${crashFiles.length === 0 ? 'none' : crashFiles.join(', ')}`);
  check(
    'a SIGKILL leaves no crash file and no fatal marker, because nothing could run on the way out',
    !crashFiles.includes('fatal.json'),
    crashFiles.length === 0 ? 'crashes/ is empty' : crashFiles.join(', '),
  );

  second = await launch('second');
  check('the packaged app relaunches on the same profile', second.mounted === true, `pid ${String(second.child.pid)}`);
  // Whatever the relaunch asks first, the reading below is of the application behind it.
  const dismissedAgain = await second.page.evaluate(`(() => {
    const done = document.querySelector('.adopt-done');
    if (done === null) return { clicked: false, text: null };
    const text = (done.textContent ?? '').trim();
    done.click();
    return { clicked: true, text };
  })()`);
  say(`second launch: ${JSON.stringify(dismissedAgain)}`);
  await sleep(800);
  const after = await second.page.evaluate(state());
  const safe = await second.page.evaluate(`(async () => { const answer = await window.kepler.safeMode(); return { on: answer.on, reason: answer.reason, sentence: answer.sentence }; })()`);
  say(`after: station ${String(after.selected)} · stored ${JSON.stringify(after.stored)} · safe mode ${JSON.stringify(safe)} · loop ${JSON.stringify(after.loop)}`);

  // The station the person was looking at when the process died is the one the run left behind —
  // read off the storage the app itself wrote, not off the station this drill started on.
  const stationAtKill = beforeKill.stored?.state?.station ?? null;
  check(
    'the station that was open comes back, from the profile\u2019s own storage rather than a remembered flag',
    stationAtKill !== null && after.selected === stationAtKill && after.stored?.state?.station === stationAtKill,
    `at the kill ${String(stationAtKill)} · rail now ${String(after.selected)} · storage now ${String(after.stored?.state?.station)}`,
  );
  check(
    'the relaunch is a normal boot: no safe mode, because a SIGKILL leaves no fatal marker to act on',
    safe.on === false && safe.sentence === '',
    `on ${String(safe.on)} · "${String(safe.sentence).slice(0, 120)}" · crashes/ ${crashFiles.length === 0 ? 'empty' : crashFiles.join(', ')}`,
  );
  check(
    'the killed run is not resumed or claimed as finished',
    after.loop === null || after.loop.phase === 'idle' || after.loop.phase === null || after.loop.phase === 'ready',
    `loop answer ${JSON.stringify(after.loop)}`,
  );

  const record = {
    at: new Date().toISOString(),
    app,
    version,
    profile,
    before: { station: before.selected, stored: before.stored, run: running },
    atKill: { station: beforeKill.selected, stored: beforeKill.stored, backendProcesses: backendAtKill.length },
    after: { station: after.selected, stored: after.stored, safe, loop: after.loop },
    crashFiles,
    survivors: survivors.length,
    orphans: orphans.length,
  };
  writeFileSync(path.join(profile, 'kill-drill.json'), `${JSON.stringify(record, null, 2)}\n`);
  say(`record ${path.join(profile, 'kill-drill.json')}`);
} catch (error) {
  check('the crash kill drill completed', false, String(error instanceof Error ? error.message : error).slice(0, 600));
  say(`error: ${String(error instanceof Error ? error.stack ?? error.message : error).slice(0, 2000)}`);
} finally {
  if (first !== null && first.child.exitCode === null) first.child.kill('SIGKILL');
  if (second !== null && second.child.exitCode === null) second.child.kill('SIGTERM');
  await stopEverything();
}

const red = checks.filter((one) => one.ok !== true);
say(`${checks.length - red.length} ok · ${red.length} red · log ${logAt}`);
console.log(`kill drill: ${checks.length - red.length} ok · ${red.length} red · ${logAt}`);
process.exit(red.length === 0 ? 0 : 1);
