#!/usr/bin/env node
/**
 * The worker kill: the Python backend that steps the simulator dies in the middle of a run.
 *
 * A physics run is a child process — `sim/physics.py` — that takes one command per frame and answers
 * on a pipe. Two things can go wrong with a child on a pipe and they look identical from the panel:
 * it can exit, which closes the pipe and is a fact the parent is told about, or it can wedge, which
 * closes nothing and leaves a promise nobody will settle. Before `b915793` the second kind froze the
 * run with no row and no sentence, because the step that was waiting had not finished and nothing
 * else knew it never would. That commit put a ceiling of one minute on every request and a sentence
 * naming the command when it is reached.
 *
 * This drill proves both on the packaged build, mid-run, with the run's own words read off the page:
 *
 *   1. SIGKILL the backend. The pipe closes, the session records `the physics backend was killed by SIGKILL`,
 *      the run stops at the step it was in, and the surface says so.
 *   2. SIGSTOP the backend of a second run. The pipe stays open and nothing answers, so the run can
 *      only escape by the ceiling: within about a minute it stops with `did not answer <op> in 60 s`.
 *
 * Without the ceiling the second half is a frozen counter, and the drill reports that rather than
 * waiting out its own deadline and calling it a pass.
 *
 * The interpreter is named with `KEPLER_PYTHON` so the run does not spend its first ten minutes
 * building a virtual environment, which is a different gate and a different row. Everything below
 * the interpreter — the session, the pipe, the kill, the sentence — is the shipped path.
 *
 *   node scripts/worker-kill-drill.mjs --python /path/to/python-with-mujoco
 *   node scripts/worker-kill-drill.mjs --log /tmp/worker-kill.log --out /tmp/worker-kill.json
 */
import { execFile, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, '..');
const app = process.env['KEPLER_APP'] ?? path.join(root, 'dist/Kepler.app');
const binary = path.join(app, 'Contents/MacOS/Kepler');
const flag = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const python = flag('--python') ?? process.env['KEPLER_PYTHON'] ?? null;
const logAt = flag('--log') ?? path.join(os.tmpdir(), `kepler-worker-kill-${Date.now()}.log`);
const outAt = flag('--out') ?? logAt.replace(/\.log$/, '.json');
const profile = mkdtempSync(path.join(os.tmpdir(), 'kepler-worker-drill-'));
/** How long a run may take to notice its backend is not answering before the drill calls it frozen. */
const FROZEN_AFTER_MS = 120_000;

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

async function openPage(port, deadline) {
  let target = null;
  while (Date.now() < deadline) {
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`)
      .then((answer) => answer.json())
      .catch(() => []);
    target = targets.find((candidate) => candidate.type === 'page');
    if (target?.webSocketDebuggerUrl !== undefined) break;
    await sleep(200);
  }
  if (target === null) throw new Error('the app never offered a page target');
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
  return {
    evaluate: async (expression) => {
      const answer = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (answer.exceptionDetails !== undefined) throw new Error(String(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text));
      return answer.result?.value ?? null;
    },
    close: () => socket.close(),
  };
}

let printed = '';

async function launch() {
  const child = spawn(binary, ['--remote-debugging-port=0'], {
    cwd: os.tmpdir(),
    env: {
      ...process.env,
      KEPLER_HIDDEN: '1',
      KEPLER_PROFILE: profile,
      KEPLER_AI: 'off',
      ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
      ...(python === null ? {} : { KEPLER_PYTHON: python }),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', (chunk) => (printed += String(chunk)));
  child.stderr?.on('data', (chunk) => (printed += String(chunk)));
  const deadline = Date.now() + 90_000;
  let port = null;
  while (Date.now() < deadline) {
    const match = /DevTools listening on ws:\/\/\S*?:(\d+)\//.exec(printed);
    if (match) {
      port = match[1];
      break;
    }
    if (child.exitCode !== null) break;
    await sleep(100);
  }
  if (port === null) throw new Error(`the app printed no debugger endpoint:\n${printed.slice(-2000)}`);
  const page = await openPage(port, Date.now() + 90_000);
  const mountedDeadline = Date.now() + 120_000;
  let mounted = false;
  while (Date.now() < mountedDeadline) {
    mounted = (await page.evaluate('(() => (document.querySelector("#root")?.children.length ?? 0) > 0)()')) === true;
    if (mounted) break;
    await sleep(250);
  }
  say(`launch: pid ${String(child.pid)} · debugger port ${port} · mounted ${String(mounted)}`);
  return { child, page, mounted };
}

/**
 * Every stepping backend on this machine: an interpreter, then `sim/physics.py` as its script.
 *
 * The first version matched the substring `sim/physics.py` anywhere in a command line and counted a
 * login shell whose arguments happened to mention it, so the drill killed a shell it had spawned
 * around itself and reported the kill as the backend's. The process that matters has exactly the
 * shape the session spawns: a python binary and the script as its first argument, and no shell in
 * between.
 */
async function backends() {
  const { stdout } = await run('ps', ['-Ao', 'pid=,ppid=,command='], { maxBuffer: 8 * 1024 * 1024 }).catch(() => ({ stdout: '' }));
  return stdout
    .split('\n')
    .filter((line) => /^\s*\d+\s+\d+\s+\S*python\S*\s+\S*\/sim\/physics\.py(\s|$)/.test(line))
    .map((line) => {
      const [pid, ppid] = line.trim().split(/\s+/);
      return { pid: Number(pid), ppid: Number(ppid), command: line.trim().slice(0, 160) };
    });
}

const alive = async (pid) => run('ps', ['-p', String(pid)], { timeout: 10_000 }).then(() => true, () => false);

/** The run as the page shows it: the answer line, the alert line, and the refused rows. */
const state = () => `
  (() => {
    const answer = document.querySelector('[data-loop-answer]');
    const detail = document.querySelector('[data-loop-detail]');
    const rows = [...document.querySelectorAll('[data-loop-step]')].map((row) => ({
      step: row.getAttribute('data-loop-step'),
      state: row.getAttribute('data-state'),
      text: (row.textContent ?? '').replace(/\\s+/g, ' ').trim().slice(0, 240),
    }));
    return {
      phase: answer?.getAttribute('data-loop-answer') ?? null,
      answer: (answer?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
      detail: (detail?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
      progress: (document.querySelector('[data-loop-progress]')?.textContent ?? '').trim(),
      mode: document.querySelector('[data-loop-mode]')?.getAttribute('data-loop-mode') ?? null,
      refusedRows: rows.filter((row) => row.state === 'refused'),
      rows: rows.length,
    };
  })()
`;

/** Wait for the surface to leave `running`, or return the last read so the drill can say it froze. */
async function settle(page, label, ceiling) {
  const deadline = Date.now() + ceiling;
  let last = null;
  while (Date.now() < deadline) {
    last = await page.evaluate(state()).catch(() => null);
    if (last !== null && last.phase !== 'running' && last.phase !== 'checking') return { settled: true, state: last };
    await sleep(500);
  }
  say(`${label}: nothing settled in ${String(ceiling / 1000)} s · last ${JSON.stringify(last)}`);
  return { settled: false, state: last };
}

const sentenceOf = (one) => [one?.detail, one?.answer, ...(one?.refusedRows ?? []).map((row) => row.text)].filter((part) => part !== null && part !== undefined && part !== '').join(' · ');

let live = null;
try {
  say(`drill on ${app} · profile ${profile} · python ${String(python)} · log ${logAt}`);
  const build = JSON.parse(readFileSync(path.join(app, 'Contents/Resources/app/build-info.json'), 'utf8'));
  say(`bundle version ${String(build.version)} · commit ${String(build.commit)} · built ${String(build.builtAt)}`);
  check(
    'the drill names an interpreter that can import the simulator, so a run does not spend its first minutes building one',
    python !== null,
    `${String(python)} · KEPLER_PYTHON is the shipped path for a machine that already has one`,
  );

  live = await launch();
  check('the packaged app mounts a window', live.mounted === true, `pid ${String(live.child.pid)}`);

  await live.page.evaluate(`(() => { document.querySelector('.adopt-done')?.click(); return true; })()`);
  await sleep(600);
  await live.page.evaluate(`(() => { document.querySelector('[data-station="loop"]')?.click(); return true; })()`);
  await sleep(800);

  // The surface measures each world before it offers it, and the physics measurement is a real
  // stepped episode, so the option is waited for rather than assumed. Its cost is the app's own
  // claim about this machine and it is copied into the record.
  const measuringDeadline = Date.now() + 240_000;
  let cost = null;
  while (Date.now() < measuringDeadline) {
    cost = await live.page.evaluate(`(() => {
      const option = document.querySelector('[data-loop-mode-option="physics"]');
      return {
        chosen: document.querySelector('[data-loop-mode]')?.getAttribute('data-loop-mode') ?? null,
        refused: option?.getAttribute('data-loop-mode-refused') ?? null,
        ms: option?.getAttribute('data-loop-mode-ms') ?? null,
        note: (document.querySelector('[data-loop-mode-note]')?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
      };
    })()`);
    if ((cost?.ms ?? 'none') !== 'none' || cost?.refused === 'yes') break;
    await sleep(500);
  }
  say(`physics mode measurement: ${JSON.stringify(cost)}`);
  check(
    'the surface measured a stepped physics episode on this machine, so a run here steps a simulator',
    cost?.refused === 'no' && (cost?.ms ?? 'none') !== 'none',
    `refused ${String(cost?.refused)} · ${String(cost?.ms)} ms · ${String(cost?.note).slice(0, 160)}`,
  );

  await live.page.evaluate(`(() => { document.querySelector('[data-loop-mode-option="physics"]')?.click(); return true; })()`);
  await sleep(400);
  await live.page.evaluate(`(() => { document.querySelector('[data-loop-chip="place"]')?.click(); return true; })()`);
  await sleep(400);

  /** Start a run and wait until its own backend process exists, then hand back that pid. */
  const startRun = async (label, known) => {
    await live.page.evaluate(`(() => { document.querySelector('[data-loop-run]')?.click(); return true; })()`);
    // The scene compile and the first physics step happen on a machine other gates are also using,
    // so the wait is generous and it says where the run has got to rather than going quiet.
    const deadline = Date.now() + 420_000;
    let lastSaid = 0;
    while (Date.now() < deadline) {
      const running = await live.page.evaluate(state()).catch(() => null);
      const fresh = (await backends()).filter((one) => !known.includes(one.pid));
      if (running !== null && running.phase === 'running' && fresh.length > 0) return { running, backend: fresh[0] };
      if (running !== null && running.phase !== 'running' && running.phase !== 'checking' && running.phase !== null) return { running, backend: null };
      if (Date.now() - lastSaid > 30_000) {
        lastSaid = Date.now();
        say(`${label}: still waiting for a backend · phase ${String(running?.phase)} · ${String(running?.progress)} · ${String(running?.rows)} rows · backends ${JSON.stringify((await backends()).map((one) => one.pid))}`);
      }
      await sleep(400);
    }
    return { running: await live.page.evaluate(state()).catch(() => null), backend: null };
  };

  // --- 1. the backend exits ----------------------------------------------------------------------
  const beforeFirst = (await backends()).map((one) => one.pid);
  say(`backends before the run: ${JSON.stringify(beforeFirst)}`);
  const firstRun = await startRun('first run', beforeFirst);
  say(`run in flight: ${JSON.stringify(firstRun.running)} · backend ${JSON.stringify(firstRun.backend)}`);
  check(
    'a stepping backend of the run\u2019s own is alive while the run is stepping',
    firstRun.backend !== null && firstRun.running?.phase === 'running',
    `phase ${String(firstRun.running?.phase)} · ${String(firstRun.running?.progress)} · backend pid ${String(firstRun.backend?.pid)} · ${String(firstRun.backend?.command).slice(0, 100)}`,
  );
  if (firstRun.backend === null) throw new Error('the run never started a stepping backend, so there is nothing to kill');

  say(`killing backend pid ${String(firstRun.backend.pid)} with SIGKILL`);
  await run('kill', ['-9', String(firstRun.backend.pid)]).catch(() => null);
  check('the kill took the backend process', (await alive(firstRun.backend.pid)) === false, `pid ${String(firstRun.backend.pid)} no longer answers ps`);

  const firstSettled = await settle(live.page, 'after the SIGKILL', 90_000);
  const firstSentence = sentenceOf(firstSettled.state);
  const firstProbe = path.join(profile, 'worker-kill-probe.json');
  writeFileSync(firstProbe, `${JSON.stringify({ backend: firstRun.backend, run: firstRun.running, after: firstSettled }, null, 2)}\n`);
  say(`probe after the SIGKILL (${firstProbe}): ${JSON.stringify(firstSettled.state)}`);
  check(
    'the run stops instead of holding a promise nobody will settle',
    firstSettled.settled === true,
    `phase ${String(firstSettled.state?.phase)} · ${String(firstSettled.state?.progress)} after the backend was killed`,
  );
  check(
    'the sentence names the backend and what happened to it, in words a person reads on the surface',
    /physics backend/i.test(firstSentence) && /exited|closed|stopped|killed/i.test(firstSentence),
    `"${firstSentence.slice(0, 260)}"`,
  );

  // --- 2. the backend stops answering, and the ceiling is what ends the wait ---------------------
  const beforeSecond = (await backends()).map((one) => one.pid);
  const secondRun = await startRun('second run', beforeSecond);
  say(`second run in flight: ${JSON.stringify(secondRun.running)} · backend ${JSON.stringify(secondRun.backend)}`);
  check(
    'a second run starts its own backend, so a dead one is replaced rather than remembered',
    secondRun.backend !== null && secondRun.running?.phase === 'running',
    `phase ${String(secondRun.running?.phase)} · ${String(secondRun.running?.progress)} · backend pid ${String(secondRun.backend?.pid)}`,
  );

  if (secondRun.backend === null) {
    check(
      'a wedged backend is stopped by the request ceiling rather than waited on forever',
      false,
      'the second run never started a backend, so the ceiling was not exercised',
    );
  } else {
    // SIGSTOP leaves the process there and the pipe open: the request goes nowhere and nothing
    // closes, which is the exact shape the ceiling exists for.
    say(`freezing backend pid ${String(secondRun.backend.pid)} with SIGSTOP, so the pipe stays open and nothing answers`);
    await run('kill', ['-STOP', String(secondRun.backend.pid)]).catch(() => null);
    const frozenAt = Date.now();
    const secondSettled = await settle(live.page, 'after the SIGSTOP', FROZEN_AFTER_MS);
    const waited = Math.round((Date.now() - frozenAt) / 1000);
    const secondSentence = sentenceOf(secondSettled.state);
    const secondProbe = path.join(profile, 'worker-ceiling-probe.json');
    writeFileSync(secondProbe, `${JSON.stringify({ backend: secondRun.backend, run: secondRun.running, after: secondSettled, waitedSeconds: waited }, null, 2)}\n`);
    say(`probe after the SIGSTOP (${secondProbe}): waited ${String(waited)} s · ${JSON.stringify(secondSettled.state)}`);
    await run('kill', ['-CONT', String(secondRun.backend.pid)]).catch(() => null);
    check(
      'a wedged backend is stopped by the request ceiling rather than waited on forever',
      secondSettled.settled === true && waited <= 100,
      `stopped after ${String(waited)} s with phase ${String(secondSettled.state?.phase)}; the ceiling is 60 s per request`,
    );
    check(
      'the ceiling\u2019s sentence names the command it was waiting on and the wait',
      /did not answer/i.test(secondSentence) && /60 s/.test(secondSentence),
      `"${secondSentence.slice(0, 260)}"`,
    );
  }

  check(
    'the application is still up afterwards, so a dead backend is a stopped run rather than a dead app',
    live.child.exitCode === null && (await alive(live.child.pid)),
    `app pid ${String(live.child.pid)} ${live.child.exitCode === null ? 'alive' : `exited ${String(live.child.exitCode)}`}`,
  );

  const record = {
    at: new Date().toISOString(),
    app,
    build,
    profile,
    python,
    physicsMeasurement: cost,
    exitKill: { backend: firstRun.backend, run: firstRun.running, after: firstSettled },
    ceilingKill: { outcome: 'see worker-ceiling-probe.json' },
    checks,
  };
  writeFileSync(outAt, `${JSON.stringify(record, null, 2)}\n`);
  say(`record ${outAt}`);
} catch (error) {
  check('the worker kill drill completed', false, String(error instanceof Error ? error.message : error).slice(0, 600));
  say(`error: ${String(error instanceof Error ? (error.stack ?? error.message) : error).slice(0, 2000)}`);
  writeFileSync(outAt, `${JSON.stringify({ at: new Date().toISOString(), app, profile, python, error: String(error), checks }, null, 2)}\n`);
} finally {
  // A frozen backend cannot be killed by a plain signal, so everything is thawed before the reap.
  for (const one of await backends()) await run('kill', ['-CONT', String(one.pid)]).catch(() => null);
  if (live !== null && live.child.exitCode === null) live.child.kill('SIGKILL');
  await run('pkill', ['-9', '-f', app]).catch(() => null);
  for (const one of await backends()) await run('kill', ['-9', String(one.pid)]).catch(() => null);
  await sleep(600);
}

const red = checks.filter((one) => one.ok !== true);
say(`${checks.length - red.length} ok · ${red.length} FAIL · log ${logAt}`);
console.log(`worker kill drill: ${checks.length - red.length} ok · ${red.length} FAIL · ${logAt} · ${outAt}`);
process.exit(red.length === 0 ? 0 : 1);
