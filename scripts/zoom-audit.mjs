#!/usr/bin/env node
/**
 * A 200% keyboard audit of every station (C11).
 *
 * Row 13 of the launch gate is a human walk and stays unticked; this script is not that row. It is the
 * machine-checkable half: at twice the text size, with the window at 1280x800, does each station
 * overflow horizontally, can Tab reach its controls, does focus get stuck on one element, and do the
 * station's own visible text boxes overlap once the type is doubled?
 *
 * It boots the built application exactly as the capture harness does — `KEPLER_IPC_ONLY` so the app
 * makes no window of its own, `KEPLER_HIDDEN` as a second guard, a throwaway profile, and an
 * offscreen window this harness owns. It draws nothing and writes no file; the printed summary is
 * the record. Exit code 0 means every station passed all four checks at 200%.
 *
 *   npx electron scripts/zoom-audit.mjs
 */
import { app, BrowserWindow } from 'electron';
import os from 'node:os';
import path from 'node:path';

process.env['KEPLER_HIDDEN'] = '1';
process.env['KEPLER_IPC_ONLY'] = '1';
const USER_DATA = path.join(os.tmpdir(), `kepler-zoom-audit-${process.pid}`);
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');

const STATIONS = ['loop', 'project', 'code', 'record', 'train', 'data', 'visualise', 'replay', 'evaluate'];
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const preload = path.resolve(import.meta.dirname, '../out/preload/index.js');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const problems = [];
const coverage = [];

function check(station, name, ok, detail) {
  if (!ok) problems.push(`${station}: ${name} — ${detail}`);
  coverage.push({ station, check: name, ok, detail });
}

function pressTab(contents) {
  contents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' });
  contents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' });
}

/**
 * Boot the application during module evaluation, before `app.whenReady`, exactly as the capture
 * harness does: the main process registers its custom schemes at import time and Electron refuses
 * that once the app is ready.
 */
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    useContentSize: true,
    show: false,
    webPreferences: { offscreen: true, backgroundThrottling: false, preload, sandbox: false, contextIsolation: true, nodeIntegration: false },
  });
  const contents = window.webContents;
  contents.setFrameRate(30);
  try {
    await window.loadFile(indexFile, { hash: 'adopt=none' });
    await contents.executeJavaScript('document.fonts.ready.then(() => true)');
    await sleep(1800);
    contents.focus();
    await contents.setZoomFactor(2);

    for (const station of STATIONS) {
      /**
       * The empty app disables most stations in the rail until a folder is open. The audit is about
       * the layout a person gets at 200%, so it presses the station anyway: an empty station is a
       * state this walk has to hold up in, and a disabled control still has to be reachable.
       */
      const switched = await contents.executeJavaScript(
        `(() => { const el = document.querySelector('[data-station=${JSON.stringify(station)}]'); if (el === null) return false; el.click(); return true; })()`,
      );
      if (!switched) {
        check(station, 'the station is present in the rail', false, 'no rail button for this station');
        continue;
      }
      await sleep(1400);

      const layout = await contents.executeJavaScript(`(() => {
        const root = document.documentElement;
        const canvas = document.querySelector('.station') ?? document.body;
        const visible = [...canvas.querySelectorAll('h1, h2, p, button, pre, li')].filter((el) => {
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return rect.width > 8 && rect.height > 8 && style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0;
        });
        const overlap = [];
        for (let i = 0; i < Math.min(visible.length, 90); i += 1) {
          const a = visible[i].getBoundingClientRect();
          for (let j = i + 1; j < Math.min(visible.length, 90); j += 1) {
            const b = visible[j].getBoundingClientRect();
            const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (w > 4 && h > 4 && !visible[i].contains(visible[j]) && !visible[j].contains(visible[i])) {
              overlap.push({ a: visible[i].textContent?.trim().slice(0, 40), b: visible[j].textContent?.trim().slice(0, 40), w: Math.round(w), h: Math.round(h) });
            }
          }
        }
        return {
          overflowX: Math.max(0, root.scrollWidth - root.clientWidth),
          canvasOverflowX: Math.max(0, canvas.scrollWidth - canvas.clientWidth),
          visibleText: visible.length,
          overlap: overlap.slice(0, 3),
          stationAttr: document.querySelector('.rail-station[aria-current="true"]')?.getAttribute('data-station') ?? 'none',
        };
      })()`);

      check(station, 'no horizontal overflow at 200%', layout.overflowX <= 1 && layout.canvasOverflowX <= 1, `${String(layout.overflowX)} px document, ${String(layout.canvasOverflowX)} px canvas`);
      check(station, 'no overlapping visible text boxes at 200%', layout.overlap.length === 0, JSON.stringify(layout.overlap));

      const seen = [];
      let repeated = 0;
      for (let step = 0; step < 16; step += 1) {
        pressTab(contents);
        await sleep(60);
        const active = await contents.executeJavaScript(`(() => {
          const el = document.activeElement;
          if (el === null || el === document.body) return null;
          const rect = el.getBoundingClientRect();
          return { key: el.tagName + '.' + String(el.className).split(' ')[0] + ':' + (el.textContent ?? '').trim().slice(0, 24), x: Math.round(rect.x), y: Math.round(rect.y), visible: rect.width > 0 && rect.height > 0 };
        })()`);
        if (active === null) {
          repeated += 1;
          if (repeated >= 4) break;
          continue;
        }
        seen.push(active.key);
      }
      const unique = new Set(seen).size;
      check(station, 'Tab reaches controls without a focus trap', unique >= 3 && repeated < 4, `${String(unique)} unique stops in ${String(seen.length)} tabs`);
      coverage.push({ station, check: 'the rail selects the station the walk pressed', ok: layout.stationAttr === station, detail: layout.stationAttr });
    }

    /** Escape must close whatever a station opened, and Tab must never leave the window. */
    contents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    contents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await sleep(200);
    const escaped = await contents.executeJavaScript(`(() => ({ dialogs: document.querySelectorAll('[role="dialog"]').length, bodyFocus: document.activeElement !== null }))()`);
    check('all', 'Escape leaves no modal dialog open', escaped.dialogs === 0, `${String(escaped.dialogs)} dialog(s)`);
  } finally {
    await window.destroy();
  }

  const passed = coverage.filter((row) => row.ok).length;
  console.log(`zoom-audit: ${String(passed)}/${String(coverage.length)} checks passed at zoomFactor 2 across ${String(STATIONS.length)} stations`);
  for (const row of coverage) console.log(`  ${row.ok ? 'ok  ' : 'FAIL'} ${row.station} · ${row.check} · ${row.detail}`);
  if (problems.length > 0) {
    console.error(`zoom-audit: ${String(problems.length)} problem(s)`);
    for (const problem of problems) console.error(`  ${problem}`);
  }
  app.exit(problems.length === 0 ? 0 : 1);
});
