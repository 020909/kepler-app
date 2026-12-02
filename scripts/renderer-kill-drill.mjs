#!/usr/bin/env node
/**
 * The renderer kill: a person's own window dies while a station is drawn.
 *
 * `crash-kill-drill.mjs` kills the *main* process, which is the whole application going away. This
 * one kills the process that draws: a renderer helper with its own pid, its own heap and, when it
 * dies, nothing on the way out. The question is not whether Electron survives — it does, the window
 * and its main process stay up — but what the window is worth afterwards. Row 16 of the launch gate
 * says a renderer kill recovers to a sentence. A sentence is either painted by a reloaded page or
 * written on the surface that is still there; a window whose drawing process is gone and whose main
 * process has no handler that reloads it is neither, and that is a finding.
 *
 * What it does, in order:
 *
 *   1. Launches the packaged bundle with `KEPLER_HIDDEN=1` and a throwaway `KEPLER_PROFILE`, with
 *      `--remote-debugging-port=0`, so nothing appears on Aly's screen and nothing he has opened is
 *      touched.
 *   2. Reads the station off the live page: which one is current, how many nodes the shell mounted,
 *      and the text of the surface a person is looking at. That probe is the evidence; there is no
 *      PNG, because on this Mac a hidden window's PNG is not evidence.
 *   3. Asks the app's own browser endpoint which processes it has (`SystemInfo.getProcessInfo`) and
 *      kills the one whose type is `renderer`. Not the app's pid, not a guess from `ps`.
 *   4. Asks the same endpoint what is left: whether a page target still exists, whether a new
 *      renderer took the dead one's place, and whether any surface says anything at all.
 *   5. Reads `crashes/` in the profile, relaunches on the same profile, and reads what the next
 *      launch tells the person about the kill that just happened.
 *
 * A kill the product does not survive is reported as a red line here and belongs in the gate row and
 * in `docs/limitations.md`. Nothing in this script turns a red into a green.
 *
 *   node scripts/renderer-kill-drill.mjs
 *   node scripts/renderer-kill-drill.mjs --log /tmp/renderer-kill.log --out /tmp/renderer-kill.json
 */
import { execFile, spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, '..');
const app = process.env['KEPLER_APP'] ?? path.join(root, 'dist/Kepler.app');
const binary = path.join(app, 'Contents/MacOS/Kepler');
const logAt = process.argv.includes('--log')
  ? process.argv[process.argv.indexOf('--log') + 1]
  : path.join(os.tmpdir(), `kepler-renderer-kill-${Date.now()}.log`);
const outAt = process.argv.includes('--out')
  ? process.argv[process.argv.indexOf('--out') + 1]
  : logAt.replace(/\.log$/, '.json');
const profile = mkdtempSync(path.join(os.tmpdir(), 'kepler-renderer-drill-'));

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
  console.log(`${ok === true ? 'ok  ' : 'FAIL'}  ${name} · ${detail}`);
  say(`check ${ok === true ? 'ok' : 'FAIL'} ${name} · ${detail}`);
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One socket to one endpoint of the app's debugger, with `send` on it. */
async function connect(url, what) {
  const socket = new WebSocket(url);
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
    socket.addEventListener('error', () => reject(new Error(`the ${what} socket refused the connection`)), { once: true });
  });
  const send = (method, params) =>
    new Promise((resolve, reject) => {
      const mine = id++;
      pending.set(mine, { resolve, reject });
      socket.send(JSON.stringify({ id: mine, method, params }));
    });
  return { send, close: () => socket.close(), readyState: () => socket.readyState };
}

/** The page target, when the application still has one. */
async function findPage(port) {
  const targets = await fetch(`http://127.0.0.1:${port}/json/list`)
    .then((answer) => answer.json())
    .catch(() => []);
  return targets.find((candidate) => candidate.type === 'page') ?? null;
}

async function openPage(port, deadline) {
  let target = null;
  while (Date.now() < deadline) {
    target = await findPage(port);
    if (target?.webSocketDebuggerUrl !== undefined) break;
    await sleep(200);
  }
  if (target === null) throw new Error('the app never offered a page target');
  const socket = await connect(target.webSocketDebuggerUrl, 'page');
  await socket.send('Runtime.enable', {});
  return {
    evaluate: async (expression) => {
      const answer = await socket.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (answer.exceptionDetails !== undefined) throw new Error(String(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text));
      return answer.result?.value ?? null;
    },
    close: () => socket.close(),
  };
}

/** The browser endpoint: the application's own view of the processes and targets it has. */
async function openBrowser(port) {
  const version = await fetch(`http://127.0.0.1:${port}/json/version`)
    .then((answer) => answer.json())
    .catch(() => null);
  if (version?.webSocketDebuggerUrl === undefined) return null;
  return connect(version.webSocketDebuggerUrl, 'browser');
}

let printed = '';

async function launch(label) {
  const child = spawn(binary, ['--remote-debugging-port=0'], {
    cwd: os.tmpdir(),
    env: {
      ...process.env,
      KEPLER_HIDDEN: '1',
      KEPLER_PROFILE: profile,
      KEPLER_AI: 'off',
      ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const from = printed.length;
  child.stdout?.on('data', (chunk) => (printed += String(chunk)));
  child.stderr?.on('data', (chunk) => (printed += String(chunk)));
  const deadline = Date.now() + 90_000;
  let port = null;
  while (Date.now() < deadline) {
    const match = /DevTools listening on ws:\/\/\S*?:(\d+)\//.exec(printed.slice(from));
    if (match) {
      port = match[1];
      break;
    }
    if (child.exitCode !== null) break;
    await sleep(100);
  }
  if (port === null) throw new Error(`${label}: the app printed no debugger endpoint:\n${printed.slice(-2000)}`);
  const page = await openPage(port, Date.now() + 90_000);
  const mountedDeadline = Date.now() + 120_000;
  let mounted = false;
  while (Date.now() < mountedDeadline) {
    mounted = (await page.evaluate('(() => (document.querySelector("#root")?.children.length ?? 0) > 0)()')) === true;
    if (mounted) break;
    await sleep(250);
  }
  say(`${label}: pid ${String(child.pid)} · debugger port ${port} · mounted ${String(mounted)}`);
  return { child, page, port, mounted };
}

/** What the surface is showing, read off the live page rather than off a picture of it. */
const probe = () => `
  (() => {
    const current = document.querySelector('.rail-station[aria-current="true"]');
    const root = document.querySelector('#root');
    const surface = document.querySelector('[data-station-body], main, .station-body') ?? root;
    const text = (surface?.innerText ?? '').replace(/\\s+/g, ' ').trim();
    return {
      station: current?.getAttribute('data-station') ?? null,
      nodes: root?.querySelectorAll('*').length ?? 0,
      textChars: text.length,
      textHead: text.slice(0, 160),
      sentence: document.querySelector('[data-crash-notice], [role="alert"]')?.textContent?.trim() ?? null,
      title: document.title,
    };
  })()
`;

const bundleProcesses = async () =>
  (await run('ps', ['-Ao', 'pid=,command='], { maxBuffer: 8 * 1024 * 1024 }).catch(() => ({ stdout: '' }))).stdout
    .split('\n')
    .filter((line) => line.includes(binary) || line.includes(path.join(app, 'Contents/Frameworks')))
    .map((line) => line.trim())
    .filter((line) => line !== '');

const alive = async (pid) => run('ps', ['-p', String(pid)], { timeout: 10_000 }).then(() => true, () => false);

async function stopEverything() {
  await run('pkill', ['-9', '-f', app]).catch(() => null);
  await sleep(600);
}

function crashReports() {
  const dir = path.join(profile, 'crashes');
  const files = (() => {
    try {
      return readdirSync(dir).filter((file) => file.endsWith('.txt'));
    } catch {
      return [];
    }
  })();
  return files.map((file) => {
    const text = readFileSync(path.join(dir, file), 'utf8');
    return { file, kind: /^kind (\w+)/.exec(text)?.[1] ?? 'unknown', text };
  });
}

let first = null;
let second = null;
try {
  say(`drill on ${app} · profile ${profile} · log ${logAt}`);
  check('the packaged bundle exists where the drill points', readFileSync(path.join(app, 'Contents/Info.plist'), 'utf8').includes('Kepler'), app);
  const build = JSON.parse(readFileSync(path.join(app, 'Contents/Resources/app/build-info.json'), 'utf8'));
  say(`bundle version ${String(build.version)} · commit ${String(build.commit)} · built ${String(build.builtAt)} · dirty ${String(build.dirty)}`);

  // --- 1. a window with a station drawn in it ----------------------------------------------------
  first = await launch('live');
  check('the packaged app mounts a window', first.mounted === true, `pid ${String(first.child.pid)}`);

  await first.page.evaluate(`(() => { document.querySelector('.adopt-done')?.click(); return true; })()`);
  const overlayDeadline = Date.now() + 20_000;
  while (Date.now() < overlayDeadline) {
    if ((await first.page.evaluate('document.querySelector("[data-adopt]") === null')) === true) break;
    await sleep(150);
  }
  const station = 'loop';
  await first.page.evaluate(`(() => { document.querySelector('[data-station="${station}"]')?.click(); return true; })()`);
  await sleep(1_200);
  const drawn = await first.page.evaluate(probe());
  const probeAt = path.join(profile, 'renderer-before-probe.json');
  writeFileSync(probeAt, `${JSON.stringify(drawn, null, 2)}\n`);
  say(`probe before the kill (${probeAt}): ${JSON.stringify(drawn)}`);
  check(
    'a station is drawn on the page when the kill lands',
    drawn.station === station && drawn.nodes > 50 && drawn.textChars > 0,
    `station ${String(drawn.station)} · ${String(drawn.nodes)} nodes · ${String(drawn.textChars)} chars · "${String(drawn.textHead).slice(0, 80)}"`,
  );

  // --- 2. the renderer is a process of its own, named by the app --------------------------------
  const browser = await openBrowser(first.port);
  const renderers = async () =>
    (await browser?.send('SystemInfo.getProcessInfo').catch(() => null))?.processInfo
      ?.filter((entry) => entry.type === 'renderer')
      .map((entry) => entry.id) ?? [];
  const renderersBefore = await renderers();
  say(`renderer processes ${JSON.stringify(renderersBefore)} · main pid ${String(first.child.pid)}`);
  check(
    'the renderer is its own process, and it is not the app\u2019s',
    renderersBefore.length === 1 && renderersBefore[0] !== first.child.pid,
    `${renderersBefore.length} renderer(s) ${JSON.stringify(renderersBefore)} vs main ${String(first.child.pid)}`,
  );
  const rendererPid = renderersBefore[0];
  if (rendererPid === undefined) throw new Error('the app named no renderer process, so there is nothing to kill');

  // --- 3. the kill -------------------------------------------------------------------------------
  say(`killing renderer pid ${String(rendererPid)} with SIGKILL`);
  await run('kill', ['-9', String(rendererPid)]).catch(() => null);
  const goneDeadline = Date.now() + 20_000;
  let rendererGone = false;
  while (Date.now() < goneDeadline) {
    rendererGone = (await alive(rendererPid)) === false;
    if (rendererGone) break;
    await sleep(150);
  }
  const mainAlive = first.child.exitCode === null && (await alive(first.child.pid));
  say(`after the kill: renderer gone ${String(rendererGone)} · main alive ${String(mainAlive)} · window pids ${JSON.stringify(await bundleProcesses().then((list) => list.map((line) => Number(line.split(/\s+/)[0]))))}`);
  check('the kill took the renderer process', rendererGone, `pid ${String(rendererPid)} no longer answers ps`);
  check(
    'the main process and the window stay up, so this is a renderer kill rather than an app exit',
    mainAlive === true,
    `app pid ${String(first.child.pid)} ${mainAlive ? 'alive' : 'gone'} · exit ${String(first.child.exitCode)}`,
  );

  // --- 4. what a person is left looking at -------------------------------------------------------
  /**
   * Two things can happen after a renderer dies, and only one of them is a recovery. A recovery
   * reloads the page: a new renderer process appears and a page target comes back with a document
   * in it, which is where a sentence would be read. Otherwise the window keeps its frame and loses
   * the only process that could redraw or answer it.
   */
  const killedAt = Date.now();
  const recoveryDeadline = killedAt + 25_000;
  let replacement = null;
  let recovered = null;
  let afterProbe = null;
  let targetAfter = await findPage(first.port);
  /**
   * The recovery is a page that draws again, and a reload takes time, so this polls to the deadline
   * instead of reading once a moment after the kill. Chromium puts a crash page up in the dead
   * renderer's place — which is why a replacement process appears either way — and that page
   * answers a probe with an empty document. Reading it once would measure the instant, not the
   * recovery, so the acceptance is a document with a mounted surface in it.
   *
   * A page target listed is also not a page that answers: after the renderer is gone the target can
   * stay in the list with a socket nothing is behind. Every reading here is a live probe, never the
   * presence of a target.
   */
  while (Date.now() < recoveryDeadline) {
    const now = await renderers().catch(() => []);
    replacement = now.find((pid) => pid !== rendererPid) ?? replacement;
    const target = await findPage(first.port);
    targetAfter = target ?? targetAfter;
    if (target?.webSocketDebuggerUrl !== undefined) {
      const page = await openPage(first.port, Date.now() + 5_000).catch(() => null);
      if (page !== null) {
        const read = await page.evaluate(probe()).catch(() => null);
        page.close();
        if (read !== null) afterProbe = read;
        if (read !== null && (read.nodes > 50 || read.sentence !== null)) {
          recovered = read;
          break;
        }
      }
    }
    await sleep(400);
  }
  const recoveredMs = recovered === null ? null : Date.now() - killedAt;
  const hiddenLoads = printed.split('\n').filter((line) => line.includes('kepler-window: hidden true · visible false')).length;
  say(`after the kill: replacement renderer ${String(replacement)} · page target ${targetAfter === null ? 'none' : 'listed'} · a document reads back ${String(afterProbe !== null)} · recovered after ${recoveredMs === null ? 'never' : `${String(recoveredMs)} ms`} · hidden loads ${String(hiddenLoads)} · probe ${JSON.stringify(afterProbe)}`);

  const reports = crashReports();
  const rendererReports = reports.filter((one) => one.kind === 'renderer');
  const tokensLeaked = reports.some((one) => /sk-[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{20,}/.test(one.text));
  say(`crash reports after the kill: ${reports.length === 0 ? 'none' : reports.map((one) => `${one.file} (${one.kind})`).join(', ')}`);
  check(
    'the renderer kill is recorded in the profile, redacted, with no token in it',
    rendererReports.length === 1 && tokensLeaked === false,
    `${rendererReports.length} renderer report(s) · ${reports.length} total · token leaked ${String(tokensLeaked)} · ${rendererReports[0]?.text.split('\n').slice(2, 3).join('') ?? 'none'}`,
  );

  const sentenceOnScreen = afterProbe?.sentence ?? null;
  /**
   * Two documents have to have loaded in hidden mode by now: the one that drew the station the kill
   * landed on, and the one that came back after it. A single load means the window a person reads
   * after the kill is the page that was already there, which is the failure this drill is about.
   */
  check(
    'the window recovers to something a person can read on a reloaded page, with nothing shown on the screen',
    recovered !== null && (recovered.textChars > 0 || sentenceOnScreen !== null) && hiddenLoads >= 2,
    recovered !== null
      ? `a document reads back after ${String(recoveredMs)} ms: station ${String(recovered.station)} · ${String(recovered.textChars)} chars · sentence ${JSON.stringify(sentenceOnScreen)} · hidden loads ${String(hiddenLoads)} · visible window ${hiddenLoads >= 2 ? 'none' : 'a load is missing'}`
      : `no replacement renderer (${String(replacement)}) and no document reads back in 25 s: the drawing process is gone and nothing on the main side reloads it, so the window a person is looking at is a frame no process will redraw · hidden loads ${String(hiddenLoads)}`,
  );

  // --- 5. the next launch, which is the only recovery a person actually has ----------------------
  first.page.close();
  browser?.close();
  await stopEverything();
  second = await launch('relaunch');
  check('the packaged app relaunches on the same profile after a renderer kill', second.mounted === true, `pid ${String(second.child.pid)}`);
  await second.page.evaluate(`(() => { document.querySelector('.adopt-done')?.click(); return true; })()`);
  await sleep(900);
  const after = await second.page.evaluate(probe());
  const safe = await second.page.evaluate(`(async () => {
    if (typeof window.kepler?.safeMode !== 'function') return { on: null, sentence: 'this build has no safeMode bridge' };
    const answer = await window.kepler.safeMode();
    return { on: answer.on, sentence: answer.sentence };
  })()`);
  const saysAnything = await second.page.evaluate(`(() => {
    const text = (document.body?.innerText ?? '').replace(/\\s+/g, ' ');
    return {
      rendererMentioned: /renderer/i.test(text),
      crashMentioned: /crash/i.test(text),
      notice: document.querySelector('[data-crash-notice]')?.textContent?.trim() ?? null,
    };
  })()`);
  const relaunchProbe = path.join(profile, 'relaunch-probe.json');
  writeFileSync(relaunchProbe, `${JSON.stringify({ after, safe, saysAnything }, null, 2)}\n`);
  say(`relaunch probe (${relaunchProbe}): station ${String(after.station)} · safe ${JSON.stringify(safe)} · ${JSON.stringify(saysAnything)}`);
  check(
    'the relaunch is a normal boot, not safe mode, because a renderer crash is not a fatal main crash',
    safe.on === false || safe.on === null,
    `safe mode ${String(safe.on)} · "${String(safe.sentence).slice(0, 100)}"`,
  );
  check(
    'the relaunch tells the person the renderer died, rather than starting as if nothing happened',
    saysAnything.rendererMentioned === true || saysAnything.crashMentioned === true,
    `renderer mentioned ${String(saysAnything.rendererMentioned)} · crash mentioned ${String(saysAnything.crashMentioned)} · notice ${JSON.stringify(saysAnything.notice)} · crashes/ holds ${String(reports.length)} report(s), and the notice names ${saysAnything.notice === null ? 'none of them' : 'one'}`,
  );

  const record = {
    at: new Date().toISOString(),
    app,
    build,
    profile,
    before: drawn,
    rendererPid,
    mainPid: first.child.pid,
    after: { replacement, pageTarget: targetAfter === null ? null : 'present', probe: afterProbe },
    crashes: reports.map((one) => ({ file: one.file, kind: one.kind })),
    relaunch: { probe: after, safe, saysAnything },
    checks,
  };
  writeFileSync(outAt, `${JSON.stringify(record, null, 2)}\n`);
  say(`record ${outAt}`);
  say(`stdout tail · ${printed.split('\n').filter((line) => line.trim() !== '').slice(-6).join(' | ').slice(0, 400)}`);
} catch (error) {
  check('the renderer kill drill completed', false, String(error instanceof Error ? error.message : error).slice(0, 600));
  say(`error: ${String(error instanceof Error ? (error.stack ?? error.message) : error).slice(0, 2000)}`);
  writeFileSync(outAt, `${JSON.stringify({ at: new Date().toISOString(), app, profile, error: String(error), checks }, null, 2)}\n`);
} finally {
  if (first !== null && first.child.exitCode === null) first.child.kill('SIGKILL');
  if (second !== null && second.child.exitCode === null) second.child.kill('SIGTERM');
  await stopEverything();
}

const red = checks.filter((one) => one.ok !== true);
say(`${checks.length - red.length} ok · ${red.length} FAIL · log ${logAt}`);
console.log(`renderer kill drill: ${checks.length - red.length} ok · ${red.length} FAIL · ${logAt} · ${outAt}`);
process.exit(red.length === 0 ? 0 : 1);
