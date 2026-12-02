#!/usr/bin/env node
/**
 * Renders the Evaluate station on the A/B demo pair, at both widths, in both states.
 *
 * The window is the application's own main process, imported from `out/main`, so the suite list and
 * the comparison read are the channels a person's click reaches. The folder comes from a
 * `#project=` hash and the station is chosen by pressing `7` the way a person would; the comparison
 * file is typed into the field and the Load button is pressed.
 *
 * The PNG is decoration and the probe is the evidence. On this Mac a hidden offscreen window does not
 * repaint, so a shot can be an hour old and byte-identical to the last one; this script hashes every
 * capture, flags a repeat inside the run or against the previous run, and prints that the picture is
 * not evidence for that state.
 *
 *   ~/.capy/work/kepler-mutex.sh evaluate-capture npx electron scripts/capture-evaluate.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-evaluate-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 1440, height: 900, name: '1440x900' },
];
const SETTLE_MS = 900;

const outputDir = path.resolve(process.argv[2] ?? 'renders/k7-evaluate');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const project = path.resolve(import.meta.dirname, '../fixtures/ab-demo');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Everything the station says, read out of the DOM rather than out of the code. */
function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const rows = [...document.querySelectorAll('[data-evaluate-row]')].map((row) => ({
      scene: row.getAttribute('data-evaluate-row'),
      category: row.getAttribute('data-evaluate-category'),
    }));
    return {
      station: document.querySelector('[data-evaluate]')?.getAttribute('data-evaluate') ?? null,
      verdict: document.querySelector('[data-evaluate-verdict]')?.getAttribute('data-evaluate-verdict') ?? null,
      delta: text('[data-evaluate-delta]'),
      interval: text('[data-evaluate-interval]'),
      p: text('[data-evaluate-p]'),
      pairs: text('[data-evaluate-pairs]'),
      status: text('[data-evaluate-status]'),
      sentence: text('[data-evaluate-sentence]'),
      refusals: [...document.querySelectorAll('[data-evaluate-refusal]')].map((node) => ({
        code: node.getAttribute('data-evaluate-refusal'),
        sentence: node.querySelector('.evaluate-refusal-sentence')?.textContent ?? null,
      })),
      preflight: document.querySelector('[data-evaluate-preflight]')?.getAttribute('data-evaluate-preflight') ?? null,
      preflightRefusal: text('[data-evaluate-preflight-refusal]'),
      minutes: text('[data-evaluate-minutes]'),
      rows: rows.length,
      categories: [...new Set(rows.map((row) => row.category))].sort(),
      exportDisabled: document.querySelector('[data-evaluate-export]')?.disabled ?? null,
      exportReason: text('[data-evaluate-export-refusal]'),
      pairOpened: document.querySelector('[data-evaluate-pair]')?.getAttribute('data-evaluate-pair') ?? null,
      pairArms: text('[data-evaluate-pair-arms]'),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function waitFor(webContents, expression, attempts = 60) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const found = await webContents.executeJavaScript(expression);
    if (found === true) return true;
    await sleep(250);
  }
  return false;
}

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  const digests = [];
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    for (const created of BrowserWindow.getAllWindows()) created.destroy();
    mkdirSync(outputDir, { recursive: true });

    const window = new BrowserWindow({
      width: SIZES[0].width,
      height: SIZES[0].height,
      show: false,
      webPreferences: {
        preload: path.resolve(import.meta.dirname, '../out/preload/index.js'),
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false,
        offscreen: true,
      },
    });
    const webContents = window.webContents;
    await window.loadFile(indexFile, { hash: `project=${encodeURIComponent(project)}` });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');

    // The Evaluate station, by the rail control a person clicks. A synthetic keypress does not reach
    // the app's keymap in an offscreen window with no focus, so the click is the honest route.
    const pressed = await webContents.executeJavaScript(`(() => {
      const control = [...document.querySelectorAll('button, a')].find((node) => (node.textContent ?? '').trim() === 'Evaluate');
      if (control === undefined || control === null) return false;
      control.click();
      return true;
    })()`);
    await sleep(SETTLE_MS);
    const mounted = await waitFor(webContents, `document.querySelector('[data-evaluate]') !== null`);

    const shoot = async (state) => {
      for (const size of SIZES) {
        window.setContentSize(size.width, size.height);
        await sleep(SETTLE_MS);
        const bytes = (await webContents.capturePage()).toPNG();
        writeFileSync(path.join(outputDir, `evaluate-${state}-${size.name}.png`), bytes);
        digests.push({ state, size: size.name, sha256: createHash('sha256').update(bytes).digest('hex').slice(0, 16) });
      }
    };

    /**
     * Type a file name into the field the way the page's own setter would, then press Load.
     *
     * Every step reports what it found rather than throwing inside the page, because an exception in
     * an injected script arrives as one opaque sentence and hides which control was missing.
     */
    const load = async (name) => {
      const outcome = await webContents.executeJavaScript(`(() => {
        try {
          const input = document.querySelector('[aria-label="Comparison file"]');
          const button = document.querySelector('[data-evaluate-read]');
          if (input === null || button === null) {
            return { ok: false, why: 'no comparison field', station: document.querySelector('[data-evaluate]')?.getAttribute('data-evaluate') ?? null, body: document.body.textContent.slice(0, 160) };
          }
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(input, ${JSON.stringify(name)});
          input.dispatchEvent(new Event('input', { bubbles: true }));
          button.click();
          return { ok: true };
        } catch (error) {
          return { ok: false, why: String(error) };
        }
      })()`);
      if (!outcome.ok) throw new Error(`load ${name}: ${outcome.why} (station ${outcome.station ?? 'unknown'}) ${outcome.body ?? ''}`);
      const shown = await waitFor(webContents, `document.querySelector('[data-evaluate-verdict]') !== null || document.querySelector('[data-evaluate-note="error"]') !== null`);
      const failure = await webContents.executeJavaScript(`document.querySelector('[data-evaluate-note="error"]')?.textContent ?? null`);
      if (!shown || failure !== null) throw new Error(`load ${name}: ${failure ?? 'the verdict strip never appeared'}`);
      await sleep(SETTLE_MS);
    };

    const states = {};
    await load('honest.json');
    states.honest = await probe(webContents);
    // The paired replay, from the row a person would click.
    await webContents.executeJavaScript(`document.querySelector('[data-evaluate-open="1"]')?.click()`);
    await sleep(SETTLE_MS);
    states.honestPair = await probe(webContents);
    await shoot('honest');

    await load('rigged.json');
    states.rigged = await probe(webContents);
    // The regressions filter, on the refused pair, so the copy of an empty filter is on the record.
    await webContents.executeJavaScript(`document.querySelector('[data-evaluate-regressions]')?.click()`);
    await sleep(SETTLE_MS);
    states.riggedFiltered = await probe(webContents);
    await shoot('rigged');

    const repeats = [];
    for (const [at, digest] of digests.entries()) {
      for (const earlier of digests.slice(0, at)) {
        if (earlier.sha256 === digest.sha256) repeats.push(`${digest.state}/${digest.size} repeats ${earlier.state}/${earlier.size}`);
      }
    }
    const previousFile = path.join(outputDir, 'evaluate-probe.prev.json');
    if (existsSync(previousFile)) {
      const before = JSON.parse(readFileSync(previousFile, 'utf8'));
      for (const digest of digests) {
        if ((before.captures ?? []).some((entry) => entry.sha256 === digest.sha256)) repeats.push(`${digest.state}/${digest.size} repeats the previous run`);
      }
    }

    const document = { fixture: project, built: indexFile, pressed, mounted, states, captures: digests, repeats };
    const probeFile = path.join(outputDir, 'evaluate-probe.json');
    writeFileSync(probeFile, `${JSON.stringify(document, null, 2)}\n`);
    writeFileSync(previousFile, `${JSON.stringify(document, null, 2)}\n`);

    console.log(`evaluate: rail ${pressed ? 'clicked' : 'not found'}, mounted ${mounted}, honest ${states.honest?.verdict} / ${states.honest?.delta}, rigged ${states.rigged?.verdict} by ${(states.rigged?.refusals ?? []).map((refusal) => refusal.code).join(',')}`);
    console.log(`evaluate: probe ${probeFile}`);
    for (const repeat of repeats) console.log(`evaluate: ${repeat} — the PNG is NOT evidence for that state; the probe is.`);
    if (!mounted) throw new Error('the Evaluate station never rendered');
  } catch (error) {
    console.error(`capture-evaluate: ${error instanceof Error ? error.message : String(error)}`);
    app.exit(1);
  } finally {
    app.exit(0);
  }
});
