#!/usr/bin/env node
/**
 * The accessibility pass on the built renderer: axe-core, injected into a hidden offscreen window,
 * over every station and the overlay the keyboard opens.
 *
 * `tests/axe-surfaces.test.tsx` is the pass that runs in the suite. This is the same rules against
 * the built bundle in a real Chromium — which is the one thing jsdom cannot do: it has no layout
 * and no canvas, so contrast, clipping and focus order there are `not judged`. Here they are
 * judged. Nothing is painted on the owner's screen: the window is offscreen and `KEPLER_HIDDEN=1`
 * is set before the main process loads.
 *
 *   ~/.capy/work/kepler-mutex.sh a11y npx electron scripts/axe-a11y.mjs [outputFile]
 *
 * What it writes is a probe, not a picture. A PNG from a hidden window on this Mac is not evidence
 * (CREW.md, 26 November); the DOM axe read is.
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-a11y-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const WIDTH = 1280;
const HEIGHT = 800;
const SETTLE_MS = 400;

const outputFile = path.resolve(process.argv[2] ?? 'docs/captures/a11y-1280x800.probe.json');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const axeSource = readFileSync(path.resolve(import.meta.dirname, '../node_modules/axe-core/axe.min.js'), 'utf8');
const axeVersion = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../node_modules/axe-core/package.json'), 'utf8')).version;

const STATIONS = ['project', 'code', 'record', 'train', 'data', 'visualise', 'replay', 'evaluate', 'loop'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The audit, as the page runs it: the WCAG 2.1 A and AA rules, and everything they wanted to say. */
const AUDIT = `(async () => {
  const results = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
  return {
    violations: results.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.map((node) => ({ target: node.target.join(' '), summary: node.failureSummary })),
    })),
    incomplete: results.incomplete.map((entry) => ({ id: entry.id, impact: entry.impact, nodes: entry.nodes.length })),
    passes: results.passes.reduce((sum, pass) => sum + pass.nodes.length, 0),
  };
})()`;

async function audit(webContents, surface, report) {
  const result = await webContents.executeJavaScript(AUDIT);
  const serious = result.violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical');
  const station = await webContents.executeJavaScript(`document.querySelector('#station-title')?.textContent ?? null`);
  const overflow = await webContents.executeJavaScript(
    `document.documentElement.scrollWidth - document.documentElement.clientWidth`,
  );
  report.push({ surface, station, overflowX: overflow, serious: serious.length, ...result });
  const line = `  ${surface}: ${serious.length} serious, ${result.violations.length - serious.length} other, ${result.incomplete.length} not judged, ${result.passes} nodes passed`;
  console.log(line);
  return serious.length;
}

/** The keys a person presses, dispatched the way the shell's keymap receives them. */
function press(webContents, init) {
  return webContents.executeJavaScript(
    `(window.dispatchEvent(new KeyboardEvent('keydown', ${JSON.stringify({ bubbles: true, cancelable: true, ...init })})) && true)`,
  );
}

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  const report = [];
  const keys = [];
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    for (const created of BrowserWindow.getAllWindows()) created.destroy();

    const window = new BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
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
    await window.loadFile(indexFile, { hash: 'adopt=none' });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await webContents.executeJavaScript(axeSource);
    await sleep(SETTLE_MS + 600);
    console.log(`axe ${axeVersion} at ${WIDTH}x${HEIGHT}, hidden ${process.env['KEPLER_HIDDEN'] === '1'}`);

    // The tab order, on the document as it loads: nothing has been focused yet, so this is the
    // order a person who presses Tab first meets. A real Tab through the browser's own focus
    // movement, not a `focus()` call.
    await webContents.executeJavaScript(`(() => { document.activeElement?.blur?.(); return true; })()`);
    const stops = [];
    for (let stop = 0; stop < 10; stop += 1) {
      // A real Tab through the browser's own focus movement, not a `focus()` call: the order a
      // person walks is the order the document declares.
      webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' });
      webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' });
      await sleep(120);
      stops.push(
        await webContents.executeJavaScript(`(() => {
          const element = document.activeElement;
          if (element === null) return null;
          return {
            tag: element.tagName.toLowerCase(),
            name: element.getAttribute('aria-label') ?? element.getAttribute('title') ?? (element.textContent ?? '').trim().slice(0, 28),
            rail: element.closest('.rail') !== null,
          };
        })()`),
      );
    }
    keys.push({ step: 'Tab from the top of the document', stops });

    for (const station of STATIONS) {
      const clicked = await webContents.executeJavaScript(`(() => {
        const button = document.querySelector('.rail-station[data-station="${station}"]');
        if (button === null) return false;
        button.click();
        return true;
      })()`);
      if (!clicked) throw new Error(`the rail has no ${station} control`);
      await sleep(SETTLE_MS);
      await audit(webContents, `station: ${station}`, report);
    }

    // The keyboard path, walked: each digit, the dock, the palette and the way out of it.
    const settle = async () =>
      webContents.executeJavaScript(`(() => ({
        station: document.querySelector('.rail-station[aria-current="true"]')?.getAttribute('data-station') ?? null,
        title: document.querySelector('.station-title')?.textContent ?? null,
      }))()`);
    for (const digit of ['1', '2', '3', '4', '5', '6', '7', '8', '9']) {
      await press(webContents, { key: digit });
      await sleep(120);
      const bare = await settle();
      await press(webContents, { key: digit, metaKey: true });
      await sleep(120);
      keys.push({ step: `digit ${digit}`, bare, withCommand: await settle() });
    }

    await press(webContents, { key: 'Escape' });
    await press(webContents, { key: '5' });
    await sleep(SETTLE_MS);

    await press(webContents, { key: 'j', metaKey: true });
    await sleep(SETTLE_MS);
    keys.push({
      step: 'Cmd J',
      operationPane: await webContents.executeJavaScript(`document.querySelector('[data-operation="pane"]') !== null`),
    });
    await press(webContents, { key: 'j', metaKey: true });
    await sleep(SETTLE_MS);

    // The palette, over the shell, and the same keystroke walked for the keyboard record.
    await press(webContents, { key: 'k', metaKey: true });
    await sleep(SETTLE_MS);
    const paletteOpen = await webContents.executeJavaScript(`document.querySelector('[data-command-palette]') !== null`);
    const focused = await webContents.executeJavaScript(`document.activeElement?.getAttribute('data-palette-field') !== null`);
    keys.push({
      step: 'Cmd K',
      paletteOpen,
      focusInField: focused,
      actionSurface: await webContents.executeJavaScript(`document.querySelector('[data-actions-phase]') !== null`),
    });
    await audit(webContents, 'command palette', report);

    await press(webContents, { key: 'Escape' });
    await sleep(SETTLE_MS);
    const closed = await webContents.executeJavaScript(`document.querySelector('[data-command-palette]') === null`);
    const back = await webContents.executeJavaScript(`document.activeElement?.className ?? ''`);
    const stillOpen = await webContents.executeJavaScript(`document.querySelector('[data-actions-phase]')?.getAttribute('data-actions-phase') ?? null`);
    keys.push({ step: 'Escape from the palette', closed, focusReturned: back, actionSurfacePhase: stillOpen });

    // The same nine stations and the palette at 200%, where the shell already overflows 132 px.
    webContents.setZoomFactor(2);
    await sleep(SETTLE_MS + 400);
    const zoomed = [];
    for (const station of STATIONS) {
      await webContents.executeJavaScript(`document.querySelector('.rail-station[data-station="${station}"]').click()`);
      await sleep(SETTLE_MS);
      const before = report.length;
      await audit(webContents, `200%: station: ${station}`, report);
      zoomed.push(report[before]);
    }
    await press(webContents, { key: 'k', metaKey: true });
    await sleep(SETTLE_MS);
    await audit(webContents, '200%: command palette', report);
    webContents.setZoomFactor(1);

    const serious = report.reduce((sum, surface) => sum + surface.serious, 0);
    const probe = {
      tool: `axe-core ${axeVersion}`,
      tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
      window: `${WIDTH}x${HEIGHT}`,
      hidden: process.env['KEPLER_HIDDEN'] === '1',
      bundle: path.relative(path.resolve(import.meta.dirname, '..'), indexFile),
      built: existsSync(indexFile),
      taken: new Date().toISOString(),
      surfaces: report.length,
      serious,
      keyboard: keys,
      zoom200: zoomed.map((surface) => ({ surface: surface.surface, overflowX: surface.overflowX, serious: surface.serious })),
      report,
    };
    mkdirSync(path.dirname(outputFile), { recursive: true });
    writeFileSync(outputFile, `${JSON.stringify(probe, null, 2)}\n`);
    console.log(`axe-a11y: ${serious} serious findings across ${report.length} surfaces · ${path.relative(process.cwd(), outputFile)}`);

    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(serious === 0 ? 0 : 1);
  } catch (error) {
    console.error('axe-a11y: failed', error);
    app.exit(1);
  }
});
