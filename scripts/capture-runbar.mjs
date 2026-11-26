#!/usr/bin/env node
/**
 * Renders the run bar and runs the command it composed.
 *
 * The window is the application's own main process, so the launch travels the launcher, the
 * attempt book and the real spawn — not a fixture. The line is pasted through the input's own
 * value (the hash names it, the way a capture chooses a folder), the run is two acts, and the
 * probe reads the attempt back **from the record** rather than off the surface that started it:
 * the argv the book holds and the exit code the child actually left.
 *
 * The command is `sh -c "printf composed; exit 3"`: it exits non-zero on purpose, because an
 * exit code of zero is the one a capture could fake by never reading it.
 *
 *   ~/.capy/work/kepler-mutex.sh kepler-runbar-render npx electron scripts/capture-runbar.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-runbar-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 900;

const outputDir = path.resolve(process.argv[2] ?? 'renders/runbar');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const project = path.resolve(import.meta.dirname, '../fixtures/demo');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(async () => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const id = document.querySelector('[data-runbar-attempt]')?.getAttribute('data-runbar-attempt') ?? null;
    const recorded = id === null || id === 'none' ? null : await window.kepler?.attempt?.(id).catch(() => null) ?? null;
    return {
      station: document.querySelector('[data-station-body]')?.getAttribute('data-station-body') ?? null,
      runbar: document.querySelector('[data-runbar]')?.getAttribute('data-runbar') ?? null,
      framework: document.querySelector('[data-runbar-framework]')?.getAttribute('data-runbar-framework') ?? null,
      command: text('[data-runbar-argv]'),
      cwd: text('[data-runbar-cwd]'),
      attemptLine: text('[data-runbar-attempt]'),
      refusals: [...document.querySelectorAll('[data-runbar-refusal]')].map((node) => node.textContent),
      recorded: recorded === null ? null : {
        id: recorded.id,
        state: recorded.state,
        argv: recorded.plan.argv,
        cwd: recorded.plan.cwd,
        exitCode: recorded.exitCode,
        commandLine: (recorded.plan.argv || []).join(' '),
      },
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function waitFor(webContents, selector, attempts = 60) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const found = await webContents.executeJavaScript(
      `document.querySelector(${JSON.stringify(selector)}) !== null`,
    );
    if (found === true) return true;
    await sleep(250);
  }
  return false;
}

/** Waits until the attempt the surface names reports an end, and returns its state line. */
async function waitForExit(webContents, attempts = 60) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const line = await webContents.executeJavaScript(
      `document.querySelector('[data-runbar-attempt]')?.textContent ?? ''`,
    );
    if (typeof line === 'string' && /exit \d+/.test(line)) return line;
    await sleep(250);
  }
  return null;
}

function click(webContents, selector) {
  return webContents.executeJavaScript(`(() => {
    const button = document.querySelector(${JSON.stringify(selector)});
    if (button === null) return false;
    button.click();
    return true;
  })()`);
}

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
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
    const hash = [
      `run=${encodeURIComponent('sh -c "printf composed; exit 3"')}`,
      `cwd=${encodeURIComponent(project)}`,
      `station=train`,
    ].join('&');
    await window.loadFile(indexFile, { hash });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');

    /** The rail's third station is the one that owns a launch. */
    await webContents.executeJavaScript(`(() => {
      const key = new KeyboardEvent('keydown', { key: '3', metaKey: true, bubbles: true, cancelable: true });
      document.body.dispatchEvent(key);
      return true;
    })()`);
    const ready = await waitFor(webContents, '[data-runbar]');
    if (!ready) throw new Error('the run bar never appeared');
    await sleep(SETTLE_MS);

    const before = await probe(webContents);
    if (before.command === null) throw new Error('the run bar composed no command');

    await click(webContents, '[data-runbar-start]');
    await sleep(200);
    const confirmed = await waitFor(webContents, '[data-runbar-confirm-start]');
    if (!confirmed) throw new Error('the confirm step never opened');
    await click(webContents, '[data-runbar-confirm-start]');

    const ended = await waitForExit(webContents);
    if (ended === null) throw new Error('the attempt never reported an exit');
    await sleep(SETTLE_MS);

    const written = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const file = path.join(outputDir, `runbar-${size.name}.png`);
      writeFileSync(file, image.toPNG());
      written.push(file);
    }

    const measured = await probe(webContents);
    const probeFile = path.join(outputDir, 'runbar-probe.json');
    writeFileSync(probeFile, `${JSON.stringify({ ready, ended, before, written, ...measured }, null, 2)}\n`);
    console.log(JSON.stringify({ ready, ended, written, probe: probeFile, measured }, null, 2));

    window.destroy();
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(0);
  } catch (error) {
    console.error('run bar capture:', error instanceof Error ? error.message : String(error));
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
