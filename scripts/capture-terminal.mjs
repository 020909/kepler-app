#!/usr/bin/env node
/**
 * Renders the glue pane with a real shell in it.
 *
 * The window is the application's own main process: the capture imports the built `out/main`
 * so every channel a click reaches is registered, then loads the renderer with a `#project=`
 * hash naming a folder and a `#fossils=` hash naming the history beside it. `Tab` opens the
 * drawer, an iteration is selected first so the bar has something to name, and the line is
 * typed into xterm's own textarea so it travels the listener a person's keystroke travels.
 *
 *   ~/.capy/work/kepler-mutex.sh kepler-terminal-render npx electron scripts/capture-terminal.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-terminal-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 900;

const outputDir = path.resolve(process.argv[2] ?? 'renders/terminal');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const project = path.resolve(import.meta.dirname, '../fixtures/demo');
const config = path.join(project, 'config/train_diffusion_unet_real_image_workspace.yaml');
const fossils = project;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probe(webContents) {
  return webContents.executeJavaScript(`(async () => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    const sessions = await window.kepler?.terminalSessions?.(5).catch(() => []) ?? [];
    return {
      drawer: document.querySelector('[data-terminal-drawer]')?.getAttribute('data-terminal-drawer') ?? null,
      bar: document.querySelector('[data-terminal-bar]')?.getAttribute('data-terminal-bar') ?? null,
      iteration: document.querySelector('[data-terminal-iteration]')?.getAttribute('data-terminal-iteration') ?? null,
      attached: text('[data-terminal-iteration]'),
      session: document.querySelector('[data-terminal-session]')?.getAttribute('data-terminal-session') ?? null,
      pane: document.querySelectorAll('.xterm').length,
      rows: document.querySelectorAll('.xterm-rows > div').length,
      screen: [...document.querySelectorAll('.xterm-rows > div')].map((line) => line.textContent ?? '').join('\\n').trim().slice(-400),
      refusal: text('[data-terminal-refusal]'),
      sessions: sessions.map((session) => ({
        id: session.id,
        iteration: session.iteration,
        state: session.state,
        exitCode: session.exitCode,
        commands: session.commands,
        output: session.output.slice(-200),
        cwd: session.cwd,
      })),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

async function waitFor(webContents, selector, attempts = 40) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const found = await webContents.executeJavaScript(
      `document.querySelector(${JSON.stringify(selector)}) !== null`,
    );
    if (found === true) return true;
    await sleep(250);
  }
  return false;
}

/**
 * One keystroke, delivered to the element the application listens on.
 *
 * `body` is the target for the application's own keys: a focused Monaco or xterm textarea is a
 * text field, and `Tab` there belongs to indentation or completion rather than to the pane.
 */
function press(webContents, key, target = 'body') {
  const selector = target === 'pane' ? '.xterm-helper-textarea' : target;
  return webContents.executeJavaScript(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (element === null) return false;
    element.focus?.();
    element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    return element.dispatchEvent(new KeyboardEvent('keydown', ${JSON.stringify({ key, bubbles: true, cancelable: true })}));
  })()`);
}

/**
 * A whole line, as input events the window actually receives, then Return.
 *
 * Synthetic `keydown` events do not carry text into xterm; a char event is what a keyboard
 * sends, so the line travels the same listener a person's typing travels.
 */
async function type(webContents, holder, line) {
  holder.focus();
  webContents.focus();
  await webContents.executeJavaScript(`document.querySelector('.xterm-helper-textarea')?.focus?.() ?? null`);
  for (const character of line) {
    webContents.sendInputEvent({ type: 'char', keyCode: character });
    await sleep(20);
  }
  webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
  webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
}

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    if (!existsSync(config)) throw new Error(`no fixture config at ${config}`);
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
      `project=${encodeURIComponent(project)}`,
      `file=${encodeURIComponent(config)}`,
      `fossils=${encodeURIComponent(fossils)}`,
    ].join('&');
    await window.loadFile(indexFile, { hash });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    const ready = await waitFor(webContents, '[data-workbench-ready="workbench"]');
    if (!ready) throw new Error('the workbench never announced itself');

    /** Fit tempo is where `,` and `.` move the iteration; then one step picks the first one. */
    await press(webContents, 't');
    await sleep(200);
    await press(webContents, '.');
    await sleep(300);

    await press(webContents, 'Tab');
    const drawer = await waitFor(webContents, '[data-terminal-drawer]');
    if (!drawer) throw new Error('the drawer never opened');
    await waitFor(webContents, '.xterm');
    await sleep(SETTLE_MS);

    await type(webContents, window, 'echo kepler-terminal');
    await sleep(1200);
    await webContents.executeJavaScript(
      `document.querySelector('.xterm-helper-textarea')?.focus?.() ?? null`,
    );
    await sleep(400);

    const written = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const file = path.join(outputDir, `terminal-${size.name}.png`);
      writeFileSync(file, image.toPNG());
      written.push(file);
    }
    const measured = await probe(webContents);
    const probeFile = path.join(outputDir, 'terminal-probe.json');
    writeFileSync(probeFile, `${JSON.stringify({ ready, written, ...measured }, null, 2)}\n`);
    console.log(JSON.stringify({ ready, written, probe: probeFile, measured }, null, 2));

    window.destroy();
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(0);
  } catch (error) {
    console.error('terminal capture:', error instanceof Error ? error.message : String(error));
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
