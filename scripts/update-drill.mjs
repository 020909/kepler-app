#!/usr/bin/env node
/**
 * The update drill, against the packaged build and a feed served from this machine.
 *
 * The check's states are covered by tests, but a test of `checkForUpdate` proves a function, not the
 * thing a person meets: a dmg installed in `/Applications`, launched with no terminal, asked whether
 * there is a newer version. This drill serves a signed manifest over `127.0.0.1`, points the packaged
 * app at it with `KEPLER_UPDATE_FEED`, opens Settings from the rail the way a person does, presses
 * the row and reads the sentence off the screen — then does the same against a feed that lies, a feed
 * that is not JSON, a feed that answers 500, a feed that is not there, a build with no public key, and
 * a reveal asked for a file that is not a dmg.
 *
 * The refusal is the point. `offline` must never read as `up to date`, a tampered manifest must be
 * refused by name, and nothing here installs anything: the channel is `manual`, so the newest
 * version this build can offer is a sentence and a dmg a person installs by hand.
 *
 * The successful reveal (`Show the dmg in Finder`) is deliberately **not** driven: it opens a Finder
 * window on Aly's screen, and this drill runs on the machine he is using. The refusal path, which is
 * what a person meets when the download is wrong, is driven in full.
 *
 *   node scripts/update-drill.mjs
 *   node scripts/update-drill.mjs --log /tmp/update-drill.log
 */
import { execFile, spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { closeSync, createReadStream, mkdtempSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, '..');
const app = path.join(root, 'dist/Kepler.app');
const binary = path.join(app, 'Contents/MacOS/Kepler');
const logAt = process.argv.includes('--log')
  ? process.argv[process.argv.indexOf('--log') + 1]
  : path.join(os.tmpdir(), `kepler-update-drill-${Date.now()}.log`);
const work = mkdtempSync(path.join(os.tmpdir(), 'kepler-update-drill-'));

const lines = [];
const say = (line) => {
  const at = new Date().toISOString().slice(11, 23);
  lines.push(`${at}  ${line}`);
  console.log(`${at}  ${line}`);
  writeFileSync(logAt, `${lines.join('\n')}\n`);
};
const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'ok ' : 'red'}  ${name} · ${detail}`);
  say(`check ${ok ? 'ok' : 'RED'} ${name} · ${detail}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The signed bytes, built the way `canonicalManifest` builds them: the six fields in this order, so
 * the signature this drill makes is the signature the app verifies. Reimplemented rather than
 * imported because the app is TypeScript and this is a drill that runs against the built bundle.
 */
const canonical = (manifest) =>
  JSON.stringify({
    version: manifest.version,
    channel: manifest.channel,
    url: manifest.url,
    sha256: manifest.sha256,
    minimumVersion: manifest.minimumVersion,
    notes: manifest.notes,
  });

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

/** A file that stands in for the dmg: the reveal guard refuses anything that is not one. */
const fakeDmg = path.join(work, 'Kepler.dmg');
writeFileSync(fakeDmg, Buffer.from('not a real dmg, and the guard refuses anything that is not one\n'));
const fakeSha = createHash('sha256').update(readFileSync(fakeDmg)).digest('hex');
const notADmg = path.join(work, 'notes.txt');
writeFileSync(notADmg, 'this is not a dmg\n');

const newer = {
  version: '0.9.0-beta.2',
  channel: 'manual',
  url: 'https://example.invalid/Kepler.dmg',
  sha256: fakeSha,
  minimumVersion: '0.9.0',
  notes: 'a newer beta, served from this machine',
};
const older = { ...newer, version: '0.9.0-beta.0', notes: 'an older beta' };
const signedFeed = (manifest) => JSON.stringify({ manifest, signature: sign(null, Buffer.from(canonical(manifest), 'utf8'), privateKey).toString('base64') });
const tampered = (() => {
  const parsed = JSON.parse(signedFeed(newer));
  return JSON.stringify({ manifest: { ...parsed.manifest, notes: 'notes changed after signing' }, signature: parsed.signature });
})();

const routes = {
  '/feed.json': { body: signedFeed(newer), type: 'application/json' },
  '/tampered.json': { body: tampered, type: 'application/json' },
  '/unsigned.json': { body: JSON.stringify({ manifest: newer }), type: 'application/json' },
  '/garbage.json': { body: 'this is not json, which is not a manifest', type: 'text/plain' },
  '/older.json': { body: signedFeed(older), type: 'application/json' },
  '/boom': { status: 500, body: 'the feed is down', type: 'text/plain' },
};

const server = http.createServer((request, response) => {
  const route = routes[request.url ?? '/'];
  if (route === undefined) {
    response.writeHead(404, { 'content-type': 'text/plain' });
    response.end('no such route');
    return;
  }
  response.writeHead(route.status ?? 200, { 'content-type': route.type });
  response.end(route.body);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const at = (route) => `http://127.0.0.1:${port}${route}`;
say(`feed served on ${at('/feed.json')} · key generated for this drill only · work ${work}`);

/** A closed port: a URL nothing listens on, which is what a machine with no route looks like. */
const deadPort = await new Promise((resolve) => {
  const probe = http.createServer(() => undefined);
  probe.listen(0, '127.0.0.1', () => {
    const closed = probe.address().port;
    probe.close(() => resolve(closed));
  });
});

async function openPage(pagePort, deadline) {
  let target = null;
  while (Date.now() < deadline) {
    const targets = await fetch(`http://127.0.0.1:${pagePort}/json/list`).then((answer) => answer.json()).catch(() => []);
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
  const evaluate = async (expression) => {
    const answer = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (answer.exceptionDetails !== undefined) throw new Error(String(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text));
    return answer.result?.value ?? null;
  };
  return { evaluate, close: () => socket.close() };
}

let printed = '';
let live = null;

/**
 * One launch, one check, one reading off the screen.
 *
 * The feed URL is read at boot (`KEPLER_UPDATE_FEED`), which is what a build does: this is why each
 * refusal is its own launch rather than a second press of the same button.
 */
async function launchAndCheck(options) {
  const profile = options.profile;
  await mkdir(profile, { recursive: true });
  if (options.publicKey === true) writeFileSync(path.join(profile, 'update-public-key.pem'), publicPem);
  const out = openSync(path.join(work, `${options.label}.out`), 'w');
  const child = spawn(binary, ['--remote-debugging-port=0'], {
    cwd: os.tmpdir(),
    env: {
      ...process.env,
      KEPLER_HIDDEN: '1',
      KEPLER_PROFILE: profile,
      KEPLER_AI: 'off',
      ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
      ...(options.feed === null ? {} : { KEPLER_UPDATE_FEED: options.feed }),
    },
    stdio: ['ignore', out, out],
  });
  closeSync(out);
  const from = printed.length;
  child.stdout?.on('data', (chunk) => (printed += String(chunk)));
  child.stderr?.on('data', (chunk) => (printed += String(chunk)));
  let pagePort = null;
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const match = /DevTools listening on ws:\/\/\S*?:(\d+)\//.exec(printed.slice(from));
    if (match) {
      pagePort = match[1];
      break;
    }
    await sleep(100);
  }
  if (pagePort === null) throw new Error(`${options.label}: no debugger endpoint in ${printed.slice(-1200)}`);
  const page = await openPage(pagePort, Date.now() + 90_000);
  live = { child, page };
  let mounted = false;
  const mountDeadline = Date.now() + 120_000;
  while (Date.now() < mountDeadline) {
    mounted = await page.evaluate('(() => (document.querySelector("#root")?.children.length ?? 0) > 0)()');
    if (mounted === true) break;
    await sleep(250);
  }
  if (mounted !== true) throw new Error(`${options.label}: the renderer never mounted`);

  /**
   * The first launch stands aside first: while it is drawn nothing behind it is mounted, so a rail
   * press would land on a screen that is not there yet. What is read after this is what a person
   * sees once they have pressed the one button the first launch offers.
   */
  const dismissed = await page.evaluate(`(() => {
    const done = document.querySelector('.adopt-done');
    if (done === null) return { clicked: false, text: null };
    const text = (done.textContent ?? '').trim();
    done.click();
    return { clicked: true, text };
  })()`);
  let overlayGone = false;
  const overlayDeadline = Date.now() + 20_000;
  while (Date.now() < overlayDeadline) {
    overlayGone = (await page.evaluate(`document.querySelector('[data-adopt]') === null`)) === true;
    if (overlayGone) break;
    await sleep(150);
  }
  say(`${options.label}: first launch dismissed ${JSON.stringify(dismissed)} · overlay gone ${String(overlayGone)}`);

  // The rail's settings control is the way a person gets here: no terminal, no flag, one button.
  await page.evaluate(`(() => { document.querySelector('[data-rail-settings]')?.click(); return true; })()`);
  let sheet = null;
  const sheetDeadline = Date.now() + 20_000;
  while (Date.now() < sheetDeadline) {
    sheet = await page.evaluate(`(() => ({
      open: document.querySelector('[data-settings-update]') !== null,
      row: (document.querySelector('[data-settings-check-update]')?.textContent ?? '').trim(),
      unavailable: (document.querySelector('[data-settings-update-unavailable]')?.textContent ?? '').trim(),
    }))()`);
    if (sheet.open === true) break;
    await sleep(250);
  }
  await page.evaluate(`(() => { document.querySelector('[data-settings-check-update]')?.click(); return true; })()`);
  let read = null;
  const readDeadline = Date.now() + 30_000;
  while (Date.now() < readDeadline) {
    read = await page.evaluate(`(() => {
      const line = document.querySelector('[data-settings-update-status]');
      return {
        status: line?.getAttribute('data-settings-update-status') ?? null,
        sentence: (line?.textContent ?? '').trim(),
        noDownload: (document.querySelector('[data-settings-update-nodownload]')?.textContent ?? '').trim(),
        busy: (document.querySelector('[data-settings-check-update]')?.textContent ?? '').trim(),
      };
    })()`);
    if (read.status !== null && read.busy !== 'Checking…') break;
    await sleep(200);
  }
  const reveal = options.revealPath === undefined
    ? null
    : await page.evaluate(`window.kepler.revealUpdate({ version: '0.9.0-beta.2', path: ${JSON.stringify(options.revealPath)} })`);
  const revealedLine = await page.evaluate(`(() => (document.querySelector('[data-settings-update-reveal]')?.textContent ?? '').trim())()`);
  say(`${options.label}: sheet ${JSON.stringify(sheet)}`);
  say(`${options.label}: read ${JSON.stringify(read)}${reveal === null ? '' : ` · reveal ${JSON.stringify(reveal)}`}`);

  page.close();
  child.kill('SIGTERM');
  for (let attempt = 0; attempt < 40 && child.exitCode === null; attempt += 1) await sleep(100);
  if (child.exitCode === null) child.kill('SIGKILL');
  await run('pkill', ['-9', '-f', app]).catch(() => null);
  await sleep(400);
  return { sheet, read, reveal, revealedLine, profile };
}

const profileWithKey = path.join(work, 'profile-keyed');
const profileNoKey = path.join(work, 'profile-nokey');

try {
  const cases = [
    {
      label: 'newer signed version',
      feed: at('/feed.json'),
      profile: profileWithKey,
      publicKey: true,
      expect: (result) =>
        check(
          'a newer signed version is offered, and this build says it cannot install it in place',
          result.read?.status === 'manual' &&
            result.read.sentence.includes('0.9.0-beta.2') &&
            /installed by hand/.test(result.read.sentence) &&
            /Nothing is downloaded on this machine yet/.test(result.read.noDownload),
          `${String(result.read?.status)} · "${String(result.read?.sentence).slice(0, 200)}" · no-download line: "${String(result.read?.noDownload).slice(0, 80)}"`,
        ),
    },
    {
      label: 'tampered manifest',
      feed: at('/tampered.json'),
      profile: profileWithKey,
      publicKey: true,
      expect: (result) =>
        check(
          'a manifest whose bytes changed after signing is refused by name',
          result.read?.status === 'failed' && /signature does not match its bytes/.test(result.read.sentence),
          `${String(result.read?.status)} · "${String(result.read?.sentence).slice(0, 200)}"`,
        ),
    },
    {
      label: 'no signature',
      feed: at('/unsigned.json'),
      profile: profileWithKey,
      publicKey: true,
      expect: (result) =>
        check(
          'a feed without a signature is refused rather than parsed and trusted',
          result.read?.status === 'failed' && /without a manifest and a signature/.test(result.read.sentence),
          `${String(result.read?.status)} · "${String(result.read?.sentence).slice(0, 200)}"`,
        ),
    },
    {
      label: 'not json',
      feed: at('/garbage.json'),
      profile: profileWithKey,
      publicKey: true,
      expect: (result) =>
        check(
          'a feed that is not JSON is refused as a failed check, not as current',
          result.read?.status === 'failed' && /did not answer with JSON/.test(result.read.sentence),
          `${String(result.read?.status)} · "${String(result.read?.sentence).slice(0, 200)}"`,
        ),
    },
    {
      label: 'feed answers 500',
      feed: at('/boom'),
      profile: profileWithKey,
      publicKey: true,
      expect: (result) =>
        check(
          'a feed that answers 500 is a failure, and the sentence says it is not a statement about being current',
          result.read?.status === 'failed' && /answered 500/.test(result.read.sentence) && /not a statement about whether/.test(result.read.sentence),
          `${String(result.read?.status)} · "${String(result.read?.sentence).slice(0, 200)}"`,
        ),
    },
    {
      label: 'feed not reachable',
      feed: `http://127.0.0.1:${deadPort}/feed.json`,
      profile: profileWithKey,
      publicKey: true,
      expect: (result) =>
        check(
          'an unreachable feed reads offline, never up to date',
          result.read?.status === 'offline' && /offline, not up to date/.test(result.read.sentence),
          `${String(result.read?.status)} · "${String(result.read?.sentence).slice(0, 200)}"`,
        ),
    },
    {
      label: 'older signed version',
      feed: at('/older.json'),
      profile: profileWithKey,
      publicKey: true,
      expect: (result) =>
        check(
          'an older signed version is up to date, not an update',
          result.read?.status === 'up-to-date',
          `${String(result.read?.status)} · "${String(result.read?.sentence).slice(0, 200)}"`,
        ),
    },
    {
      label: 'no public key in this profile',
      feed: at('/feed.json'),
      profile: profileNoKey,
      publicKey: false,
      expect: (result) =>
        check(
          'a build with no public key refuses instead of trusting the feed',
          result.read?.status === 'failed' && /ships no public key/.test(result.read.sentence),
          `${String(result.read?.status)} · "${String(result.read?.sentence).slice(0, 200)}"`,
        ),
    },
    {
      label: 'network only: slower and slower',
      feed: null,
      profile: profileWithKey,
      publicKey: true,
      expect: (result) =>
        check(
          'a build with no feed at all is manual, which is what this beta is',
          result.read?.status === 'manual' && /carries no update feed/.test(result.read.sentence),
          `${String(result.read?.status)} · "${String(result.read?.sentence).slice(0, 200)}"`,
        ),
    },
    {
      label: 'reveal a file that is not a dmg',
      feed: at('/feed.json'),
      profile: profileWithKey,
      publicKey: true,
      revealPath: notADmg,
      expect: (result) =>
        check(
          'asking Finder to show a file that is not a dmg is refused, and no window opens',
          result.reveal?.ok === false && /dmg/.test(String(result.reveal?.sentence)) && result.revealedLine === '',
          `reveal ${JSON.stringify(result.reveal)} · panel line "${String(result.revealedLine).slice(0, 80)}"`,
        ),
    },
  ];

  for (const one of cases) {
    const result = await launchAndCheck(one);
    one.expect(result);
  }
  say(`dmg the guard was asked about: ${fakeDmg} (sha256 ${fakeSha.slice(0, 16)}…)`);
  writeFileSync(
    path.join(work, 'update-drill.json'),
    `${JSON.stringify({ at: new Date().toISOString(), feed: at('/feed.json'), app, checks }, null, 2)}\n`,
  );
  say(`record ${path.join(work, 'update-drill.json')}`);
} catch (error) {
  check('the update drill completed', false, String(error instanceof Error ? error.message : error).slice(0, 600));
  say(`error: ${String(error instanceof Error ? error.stack ?? error.message : error).slice(0, 2000)}`);
} finally {
  if (live !== null) live.page.close();
  await run('pkill', ['-9', '-f', app]).catch(() => null);
  server.close();
}

const red = checks.filter((one) => one.ok !== true);
say(`${checks.length - red.length} ok · ${red.length} red · log ${logAt}`);
console.log(`update drill: ${checks.length - red.length} ok · ${red.length} red · ${logAt}`);
process.exit(red.length === 0 ? 0 : 1);
