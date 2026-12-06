#!/usr/bin/env node
/**
 * What Settings → About says in the packaged app, read from the running app itself.
 *
 * The packaged app is launched with a private profile and without `show()`, so nothing appears on
 * the owner's screen; its renderer still runs, so the settings sheet can be opened and its text
 * read. That is the one link the page's build number had only by file layout: the app is packaged,
 * so `buildIdentity()` reads `app.getAppPath()/build-info.json` — the folder the packager writes.
 *
 *   node scripts/probe-about.mjs dist/Kepler-arm64.app/Contents/MacOS/Kepler
 *
 * It prints the About lines as JSON and writes /tmp/kepler-about.png. A missing commit line, or a
 * commit that disagrees with `build-info.json`, is a failure of the release, not of the probe.
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const binary = process.argv[2];
if (binary === undefined) throw new Error('usage: probe-about.mjs <app binary>');
const port = 9333;
const profile = `/tmp/kepler-about-profile-${process.pid}`;

const child = spawn(binary, [`--remote-debugging-port=${port}`], {
  env: { ...process.env, KEPLER_PROFILE: profile, KEPLER_HIDDEN: '1' },
  stdio: ['ignore', 'ignore', 'ignore'],
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function pageTarget() {
  for (let i = 0; i < 100; i += 1) {
    try {
      const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
      const page = list.find((t) => t.type === 'page' && String(t.url).includes('index.html'));
      if (page !== undefined) return page;
    } catch {
      /* not listening yet */
    }
    await sleep(200);
  }
  throw new Error('the packaged app never exposed a page');
}

const target = await pageTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});

let next = 1;
const waiting = new Map();
ws.addEventListener('message', (event) => {
  const message = JSON.parse(String(event.data));
  const settle = waiting.get(message.id);
  if (settle === undefined) return;
  waiting.delete(message.id);
  if (message.error !== undefined) settle.reject(new Error(JSON.stringify(message.error)));
  else settle.resolve(message.result);
});

function send(method, params = {}) {
  const id = next++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

const evaluate = async (expression) => {
  const answer = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (answer.exceptionDetails !== undefined) throw new Error(answer.exceptionDetails.text);
  return answer.result.value;
};

await send('Runtime.enable');
await send('Page.enable');
await sleep(2500);
await evaluate("document.querySelector('[data-rail-settings]')?.click(); true");
await sleep(1500);
/** The sheet is taller than the window: scroll to the About section before reading it. */
await evaluate(
  "(() => { const said = [...document.querySelectorAll('*')].find((el) => el.children.length === 0 && /about/i.test(el.textContent ?? '')); if (said) said.scrollIntoView({ block: 'center' }); return true; })()",
);
await sleep(800);
const text = await evaluate('document.body.innerText');
const lines = String(text)
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line !== '');
const about = lines.filter((line) => /commit|build|version|kepler/i.test(line)).slice(-14);
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync('/tmp/kepler-about.png', Buffer.from(shot.data, 'base64'));
console.log(JSON.stringify({ commitLine: about, tail: lines.slice(-24) }, null, 2));

ws.close();
child.kill('SIGTERM');
await sleep(300);
