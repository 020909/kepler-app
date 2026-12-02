#!/usr/bin/env node
/**
 * The demo path, walked with keys only, in a hidden window, with a transcript.
 *
 * **Keys, not clicks.** Every gesture here is `Input.dispatchKeyEvent` over the DevTools protocol,
 * which the renderer receives as trusted input — the same path a keyboard takes. Nothing calls
 * `element.click()`, nothing reaches into a store, and nothing is dispatched as a synthetic DOM event:
 * a walkthrough that presses keys the browser did not deliver would be a walkthrough of the harness.
 *
 * The path is the product's own demo path on Home: the rail, the composer, the world switch, the run,
 * the result, the claim and the sign offer. Each step is recorded as the key, what appeared, and the
 * assertion that what appeared was the right thing — into `docs/accessibility.md`, and as JSON beside
 * the run's other measurements. A step that fails stops the walkthrough and is reported with the file
 * that owns the surface, because a stop that fails is a finding and not a flake.
 *
 * The window is the application's own, opened hidden, and the run refuses to continue unless the
 * application prints `kepler-window: hidden true · visible false`. Nothing appears on the owner's
 * screen.
 *
 *   node scripts/walkthrough-keys.mjs [--app <bundle|out/main/index.js>] [--port 9451] [--out <dir>]
 *
 * Heavy (an Electron launch held for the run), so run it under `~/.capy/work/kepler-mutex.sh`.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const flag = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : process.argv[at + 1];
};
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PORT = Number(flag('port', 9451));
const OUT = path.resolve(flag('out', path.join(os.homedir(), '.capy/work/kepo')));
const JSON_OUT = path.join(OUT, 'l23-keys.json');
const APP = path.resolve(flag('app', path.join(ROOT, 'out/main/index.js')));
const PACKAGED = APP.endsWith('.app');
const SENTENCE = 'pick up the red cup and put it in the drawer';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const say = (...parts) => console.log(`walkthrough: ${parts.join(' ')}`);
mkdirSync(OUT, { recursive: true });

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
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (exceptionDetails !== undefined) throw new Error(`${expression.slice(0, 70)}: ${exceptionDetails.text}`);
    return result.value;
  }

  close() {
    this.#socket.close();
  }
}

const HIDDEN_LINE = /kepler-window: hidden (true|false) · visible (true|false)/;

function requireHidden(printed) {
  const match = HIDDEN_LINE.exec(printed);
  if (match === null) throw new Error(`no "kepler-window" line. Output:\n${printed.slice(-600)}`);
  if (match[2] !== 'false') throw new Error(`the window reported visible ${match[2]}; refusing to walk a window on the owner's screen`);
}

/** The key table a virtual keyboard needs: the code, the legacy key code, and any text it types. */
const KEYS = {
  Tab: { code: 'Tab', keyCode: 9 },
  Enter: { code: 'Enter', keyCode: 13, text: '\r' },
  Escape: { code: 'Escape', keyCode: 27 },
  ArrowRight: { code: 'ArrowRight', keyCode: 39 },
  ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
  ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  ArrowUp: { code: 'ArrowUp', keyCode: 38 },
  ' ': { code: 'Space', keyCode: 32, text: ' ' },
};

async function press(client, name, modifiers = 0) {
  const spec = KEYS[name] ?? { code: `Key${name.toUpperCase()}`, keyCode: name.toUpperCase().charCodeAt(0), text: name };
  /**
   * Three shapes of key, because Chromium distinguishes them: a character is a `char` event and
   * nothing else; `Enter` is a `keyDown` that carries its own `\r`, which is what a form answers to;
   * and a navigation key is a `keyDown` with no text at all.
   */
  if (spec.text !== undefined && name !== 'Enter') {
    await client.send('Input.dispatchKeyEvent', { type: 'char', modifiers, key: name, code: spec.code, text: spec.text, unmodifiedText: spec.text });
    return;
  }
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    modifiers,
    key: name,
    code: spec.code,
    windowsVirtualKeyCode: spec.keyCode,
    nativeVirtualKeyCode: spec.keyCode,
    ...(name === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : {}),
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    modifiers,
    key: name,
    code: spec.code,
    windowsVirtualKeyCode: spec.keyCode,
    nativeVirtualKeyCode: spec.keyCode,
  });
}

/** Types a sentence one character at a time, the way a person does, with no field assignment. */
async function type(client, text) {
  for (const character of text) {
    await client.send('Input.dispatchKeyEvent', {
      type: 'char',
      key: character,
      text: character,
      unmodifiedText: character,
    });
    await sleep(4);
  }
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Unidentified' });
}

/** What has focus, in the words a screen reader would use, so the transcript can say where a key landed. */
const FOCUS = `(() => {
  const active = document.activeElement;
  if (active === null || active === document.body) return { name: 'the document', role: null, station: null };
  const label = active.getAttribute('aria-label') ?? (active.textContent ?? '').trim().slice(0, 60);
  return {
    name: label === '' ? active.tagName.toLowerCase() : label,
    role: active.getAttribute('role') ?? active.tagName.toLowerCase(),
    station: active.getAttribute('data-station'),
    tag: active.tagName.toLowerCase(),
  };
})()`;

const STATION_BODY = (id) => `!!document.querySelector('section.station[data-station="${id}"], section.station[data-station-body="${id}"]')`;

const LOOP_STATE = `(() => {
  const root = document.querySelector('[data-loop-phase]');
  const src = root === null ? document.querySelector('section.station') : root;
  return {
    phase: document.querySelector('[data-loop-phase]')?.getAttribute('data-loop-phase') ?? null,
    mode: document.querySelector('[data-loop-mode]')?.getAttribute('data-loop-mode') ?? null,
    sentence: document.querySelector('[data-loop-sentence]')?.value ?? null,
    result: document.querySelector('[data-loop-result]')?.getAttribute('data-loop-result') ?? null,
    rate: document.querySelector('[data-loop-rate]')?.textContent?.trim() ?? null,
    claim: document.querySelector('[data-loop-claim]')?.getAttribute('data-loop-claim') ?? null,
    claimSentence: document.querySelector('[data-loop-claim-sentence]')?.textContent?.trim() ?? null,
    signOffered: document.querySelector('[data-loop-sign]') !== null,
    signed: document.querySelector('[data-loop-signed]')?.textContent?.trim() ?? null,
    answer: document.querySelector('[data-loop-answer]')?.textContent?.trim() ?? null,
    detail: document.querySelector('[data-loop-detail]')?.textContent?.trim() ?? null,
    rows: document.querySelectorAll('[data-loop-step]').length,
    done: document.querySelectorAll('[data-loop-step][data-state="ran"]').length,
    refused: src === null ? null : null,
  };
})()`;

async function waitFor(client, expression, budgetMs) {
  const until = Date.now() + budgetMs;
  while (Date.now() < until) {
    const held = await client.evaluate(expression).catch(() => false);
    if (held === true) return true;
    await sleep(120);
  }
  return false;
}

/** Tabs until the focused element matches, so the transcript can show every stop on the way. */
async function tabTo(client, selector, limit = 14) {
  const stops = [];
  for (let at = 0; at < limit; at += 1) {
    await press(client, 'Tab');
    await sleep(90);
    const focus = await client.evaluate(FOCUS);
    stops.push(focus);
    if (await client.evaluate(`document.activeElement !== null && document.activeElement.matches(${JSON.stringify(selector)})`)) {
      return { reached: true, stops };
    }
  }
  return { reached: false, stops };
}

const transcript = [];
function note(step) {
  transcript.push(step);
  say(step.id, step.passed ? 'ok' : 'FAILED', '·', step.key, '·', step.appeared);
}

async function main() {
  if (!(await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => false, () => true))) {
    throw new Error(`port ${PORT} is already answering; another launch is still alive`);
  }
  const profile = mkdtempSync(path.join(os.tmpdir(), 'kepler-keys-walk-'));
  const args = PACKAGED
    ? [`--remote-debugging-port=${PORT}`]
    : [path.join(ROOT, 'node_modules/electron/cli.js'), APP, `--remote-debugging-port=${PORT}`];
  const child = spawn(PACKAGED ? path.join(APP, 'Contents/MacOS/Kepler') : process.execPath, args, {
    cwd: ROOT,
    detached: true,
    env: { ...process.env, KEPLER_HIDDEN: '1', KEPLER_PROFILE: profile, KEPLER_AI: 'off', ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let printed = '';
  child.stdout.on('data', (chunk) => (printed += String(chunk)));
  child.stderr.on('data', (chunk) => (printed += String(chunk)));
  const stop = () => {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {}
    rmSync(profile, { recursive: true, force: true });
  };

  try {
    let page = null;
    const until = Date.now() + 90_000;
    while (Date.now() < until && page === null) {
      const targets = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((answer) => answer.json()).catch(() => []);
      page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl !== undefined) ?? null;
      if (page === null) await sleep(100);
    }
    if (page === null) throw new Error(`no debugging port. Output:\n${printed.slice(-800)}`);
    const client = await Cdp.attach(page.webSocketDebuggerUrl);
    await waitFor(client, '(document.querySelector("#root")?.childElementCount ?? 0) > 0', 60_000);
    requireHidden(printed);
    say('hidden confirmed');
    await client.evaluate('document.body.focus()');

    // 1. The rail, by Tab. A person with only a keyboard starts on nothing, so this is the first stop.
    const rail = await tabTo(client, '.rail-station[data-station]');
    note({
      id: 'rail',
      key: `Tab ×${rail.stops.length}`,
      appeared: rail.stops.map((stop) => `${stop.role} "${stop.name}"`).join(' → '),
      assertion: 'a rail station holds focus',
      held: rail.stops.at(-1)?.station ?? rail.stops.at(-1)?.name ?? 'nothing',
      passed: rail.reached,
      owns: 'src/renderer/src/components/Rail.tsx',
    });

    // 2. Home. Enter is the key a button answers to; anything else is a station you cannot reach.
    await press(client, 'Enter');
    const home = await waitFor(client, STATION_BODY('loop'), 8000);
    note({
      id: 'home',
      key: 'Enter',
      appeared: home ? 'the Home station body' : 'nothing',
      assertion: 'the Home station renders',
      held: home ? 'rendered' : await client.evaluate(FOCUS).then((focus) => `focus stayed on ${focus.name}`),
      passed: home,
      owns: 'src/renderer/src/state/store.ts',
    });

    // 3. The composer.
    const intoField = await tabTo(client, 'input[data-loop-sentence]');
    const before = await client.evaluate(LOOP_STATE);
    await type(client, SENTENCE);
    const typed = await client.evaluate(LOOP_STATE);
    note({
      id: 'composer',
      key: `Tab ×${intoField.stops.length}, then ${SENTENCE.length} characters`,
      appeared: `"${typed.sentence ?? ''}"`,
      assertion: 'the sentence is in the field, typed a character at a time',
      held: typed.sentence === SENTENCE ? 'the sentence' : `"${typed.sentence ?? ''}"`,
      passed: intoField.reached && typed.sentence === SENTENCE,
      owns: 'src/renderer/src/stations/loop/LoopStation.tsx',
      also: { modeBefore: before.mode },
    });

    // 4. The world switch. A radiogroup answers the arrow keys; a group that does not is a stop.
    const intoMode = await tabTo(client, '.loop-mode [data-loop-mode-option]');
    const modeBefore = await client.evaluate(LOOP_STATE).then((state) => state.mode);
    await press(client, 'ArrowRight');
    const afterRight = await client.evaluate(LOOP_STATE);
    await press(client, 'ArrowLeft');
    const afterLeft = await client.evaluate(LOOP_STATE);
    note({
      id: 'mode-switch',
      key: `Tab ×${intoMode.stops.length}, ArrowRight, ArrowLeft`,
      appeared: `${modeBefore} → ${afterRight.mode} → ${afterLeft.mode}`,
      assertion: 'the arrow keys move the world switch',
      held: afterRight.mode !== modeBefore && afterLeft.mode === modeBefore ? 'both arrows move it' : `right ${afterRight.mode}, left ${afterLeft.mode}`,
      passed: intoMode.reached && afterRight.mode !== modeBefore && afterLeft.mode === modeBefore,
      owns: 'src/renderer/src/stations/loop/LoopStation.tsx',
    });

    // 5. Run. The form's own submit, from the field, is the key a person presses.
    const intoFieldAgain = await tabTo(client, 'input[data-loop-sentence]');
    await press(client, 'Enter');
    const started = await waitFor(client, `document.querySelector('[data-loop-phase]')?.getAttribute('data-loop-phase') !== 'idle'`, 15_000);
    const running = await client.evaluate(LOOP_STATE);
    note({
      id: 'run',
      key: 'Enter in the composer',
      appeared: `phase ${running.phase}, ${running.rows} step rows`,
      assertion: 'the run leaves idle',
      held: started ? `phase ${running.phase}` : `${running.phase ?? 'no phase attribute'} · ${running.detail ?? running.answer ?? 'no sentence'}`,
      passed: started || running.answer !== null,
      owns: 'src/renderer/src/stations/loop/LoopStation.tsx',
      also: { refocused: intoFieldAgain.reached },
    });

    // 6. The result. A run that answered with a refusal is a result of a kind, and the transcript says which.
    const settled = await waitFor(client, `document.querySelector('[data-loop-result="present"]') !== null || document.querySelector('[data-loop-answer]')?.getAttribute('data-loop-refusal') === 'yes'`, 240_000);
    const result = await client.evaluate(LOOP_STATE);
    note({
      id: 'result',
      key: 'waited',
      appeared: result.result === 'present' ? `rate ${result.rate}, ${result.done}/${result.rows} steps ran` : `${result.answer ?? 'nothing'} · ${result.detail ?? ''}`,
      assertion: 'a result is on screen',
      held: result.result === 'present' ? `rate ${result.rate}` : (result.answer ?? 'no result and no refusal'),
      passed: settled && result.result === 'present',
      owns: 'src/main/experiment/index.ts',
    });

    // 7. The claim.
    const claim = await client.evaluate(LOOP_STATE);
    note({
      id: 'claim',
      key: 'none — it follows the result',
      appeared: claim.claim === null ? 'no claim section' : `claim ${claim.claim}: ${claim.claimSentence ?? ''}`,
      assertion: 'a claim appears with a state',
      held: claim.claim ?? 'no claim',
      passed: claim.claim !== null,
      owns: 'src/renderer/src/stations/loop/LoopStation.tsx',
    });

    // 8. The sign offer, pressed with the key a button answers to.
    const intoSign = await tabTo(client, '[data-loop-sign]', 20);
    if (intoSign.reached) await press(client, 'Enter');
    const signed = await waitFor(client, `document.querySelector('[data-loop-signed]') !== null`, 30_000);
    const after = await client.evaluate(LOOP_STATE);
    note({
      id: 'sign-offer',
      key: `Tab ×${intoSign.stops.length}, Enter`,
      appeared: signed ? after.signed : `button ${intoSign.reached ? 'pressed, nothing signed' : 'never reached'}`,
      assertion: 'pressing the sign offer produces a signature line',
      held: after.signed ?? (intoSign.reached ? 'pressed with no answer' : 'the sign offer was not reachable by Tab'),
      passed: intoSign.reached && signed,
      owns: 'src/renderer/src/stations/loop/LoopStation.tsx',
    });

    const passed = transcript.filter((step) => step.passed).length;
    report(transcript, { measuredAt: new Date().toISOString(), app: APP, sentence: SENTENCE, passed, total: transcript.length, load: os.loadavg(), cores: os.cpus().length });
    client.close();
    stop();
    process.exit(passed === transcript.length ? 0 : 1);
  } catch (error) {
    writeFileSync(JSON_OUT, `${JSON.stringify({ transcript, failure: String(error), printed: printed.slice(-2000) }, null, 2)}\n`);
    say('FAILED', String(error));
    stop();
    process.exit(1);
  }
}

/**
 * Writes the transcript where a person reads it.
 *
 * The section is replaced, not appended: a walkthrough recorded twice would otherwise read as two
 * passes that disagree, and the file's job is to say what the keys did on the day they were pressed.
 */
function report(rows, meta) {
  writeFileSync(JSON_OUT, `${JSON.stringify({ ...meta, transcript: rows }, null, 2)}\n`);
  say('wrote', JSON_OUT);
  const lines = rows.map((row) => `| ${row.key} | ${row.appeared} | ${row.held} | ${row.passed ? 'pass' : `**fails** — \`${row.owns}\``} |`);
  const table = [
    '| Key | What appeared | What was held | Assertion |',
    '| --- | --- | --- | --- |',
    ...lines,
  ].join('\n');
  const section = `<!-- the-keyboard-walkthrough -->
## The keyboard walkthrough

Recorded ${meta.measuredAt} on the built application in a hidden window (\`kepler-window: hidden true · visible false\` before the first key), driven by \`scripts/walkthrough-keys.mjs\` over the DevTools protocol so every gesture arrives as trusted input — no \`element.click()\`, no synthetic DOM event. ${meta.passed} of ${meta.total} stops passed. JSON beside it: \`${JSON_OUT}\`.

${table}

${meta.passed === meta.total ? 'Every stop on the demo path is reachable with keys and every one answered with the surface it promised.' : 'A stop that fails is listed with the file that owns it.'}
`;
  const file = path.join(ROOT, 'docs/accessibility.md');
  let text = existsSync(file) ? readFileSync(file, 'utf8') : '# Accessibility\n';
  const marker = '<!-- the-keyboard-walkthrough -->';
  if (text.includes(marker)) text = `${text.slice(0, text.indexOf(marker))}${section}`;
  else text = `${text.trimEnd()}\n\n${section}`;
  writeFileSync(file, text);
  say('wrote', file);
}

main().catch((error) => {
  say('FAILED', String(error));
  process.exit(1);
});
