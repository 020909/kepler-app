#!/usr/bin/env node
/**
 * The first two minutes, measured rather than asserted.
 *
 * A stranger's first launch runs the adoption scan against their own home, and the question this
 * harness answers is when a screen appears that says something true about this machine. It times
 * from the process starting to the shell's first paint, then to the scan's first row and its last,
 * polling the DOM rather than trusting a callback, because the screen is the evidence.
 *
 * It then presses the one action the scan offers — `open <dataset>` when it found one, the picker
 * otherwise — and times the episode table, because "useful" means a screen showing this person's
 * own records and not a summary about them.
 *
 * The profile is throwaway so the launch is a first launch: no ledger, no keymap of its own. With
 * `KEPLER_STRANGER_HOME` set it reads that home instead of the real one, which is how the "opened a
 * folder it found" path is measured without touching this machine's files.
 *
 *   ~/.capy/work/kepler-mutex.sh first-launch-measure npx electron scripts/measure-first-launch.mjs
 *
 * Nothing is judged here. The numbers are printed and this machine's load average and core count
 * are printed beside them, because a laptop doing other work makes a launch late without making it
 * expensive, and the note under every number says which of the two happened.
 */
import { app, BrowserWindow } from 'electron';
import { mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const started = performance.now();
const USER_DATA = path.join(os.tmpdir(), `kepler-first-launch-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    for (const created of BrowserWindow.getAllWindows()) created.destroy();
    const window = new BrowserWindow({
      width: 1280,
      height: 800,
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
    await window.loadFile(path.resolve(import.meta.dirname, '../out/renderer/index.html'), { hash: 'launch=ready' });

    const seen = [];
    let firstPaint = null;
    let report = null;
    let rows = null;
    for (let attempt = 0; attempt < 600; attempt += 1) {
      const state = await webContents.executeJavaScript(`({
        title: document.querySelector('#station-title')?.textContent ?? null,
        adopt: document.querySelector('[data-adopt]')?.getAttribute('data-adopt') ?? null,
        progress: document.querySelector('[data-progress]')?.textContent ?? null,
        rows: document.querySelectorAll('.adopt-row').length,
      })`).catch(() => null);
      const now = performance.now();
      if (state === null) {
        await sleep(50);
        continue;
      }
      if (firstPaint === null && state.title !== null && state.title !== '') firstPaint = now;
      if (state.adopt !== null && state.progress !== null) {
        const last = seen[seen.length - 1];
        if (last === undefined || last.progress !== state.progress || last.rows !== state.rows) {
          seen.push({ at: Math.round(now), adopt: state.adopt, progress: state.progress, rows: state.rows });
        }
      }
      if (report === null && (state.adopt === 'found' || state.adopt === 'empty')) {
        report = now;
        rows = state.rows;
        break;
      }
      await sleep(50);
    }

    // The one action the surface offers: a dataset's own button, or the picker, whose answer the
    // run supplies through the same seam a headless capture uses.
    const picked = process.env['KEPLER_STRANGER_DATASET'] ?? null;
    if (picked !== null) process.env['KEPLER_PICK_FOLDER'] = picked;
    let pressed = null;
    let table = null;
    const action = await webContents.executeJavaScript(
      `(() => {
         const open = document.querySelector('[data-open]');
         if (open !== null) { open.click(); return 'dataset'; }
         const picker = document.querySelector('.adopt-open');
         if (picker !== null) { picker.click(); return 'picker'; }
         return null;
       })()`,
    );
    if (action !== null) {
      pressed = performance.now();
      for (let attempt = 0; attempt < 400; attempt += 1) {
        const seenTable = await webContents.executeJavaScript(
          `document.querySelectorAll('[data-episode]').length`,
        ).catch(() => 0);
        if (seenTable > 0) {
          table = performance.now();
          break;
        }
        await sleep(50);
      }
    }

    const load = os.loadavg();
    const cores = os.cpus().length;
    const busy = load[0] > cores;
    console.log(
      `KEPLER_FIRST_LAUNCH=${JSON.stringify(
        {
          startedAt: new Date().toISOString(),
          firstPaintMs: firstPaint === null ? null : Math.round(firstPaint),
          reportMs: report === null ? null : Math.round(report),
          rows,
          action,
          episodeTableMs: table === null ? null : Math.round(table),
          totalMs: Math.round(performance.now()),
          timeline: seen,
          machine: { load1: Number(load[0].toFixed(2)), cores, busy, judged: busy ? 'not judged: the machine was already busier than its cores' : 'judged' },
        },
        null,
        2,
      )}`,
    );
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(0);
  } catch (error) {
    console.error('measure-first-launch: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
