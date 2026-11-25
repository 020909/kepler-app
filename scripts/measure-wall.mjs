#!/usr/bin/env node
/**
 * The wall's acceptance, measured: four cameras playing together for sixty
 * seconds, with each tile's distance from the playhead sampled every frame.
 *
 * A hidden offscreen window, a throwaway profile, and a process that exits when
 * it is done. Per tile, not averaged across tiles: an average hides the one
 * camera that is late, which is the only thing this measurement exists to show.
 *
 *   ~/.capy/work/kepler-mutex.sh wall node scripts/measure-wall.mjs
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-wall-${process.pid}`);
app.setPath('userData', USER_DATA);
app.disableHardwareAcceleration();

const SECONDS = Number(process.env.KEPLER_WALL_SECONDS ?? 60);
const HOME = process.env.HOME ?? '';
const DATASETS = path.join(HOME, '.capy/work/kepler-datasets');

const STREAMS = [
  { name: 'image', file: path.join(DATASETS, 'libero/image-chunk000-file000.mp4'), fps: 10, width: 256, height: 256 },
  { name: 'image2', file: path.join(DATASETS, 'libero/image2-chunk000-file000.mp4'), fps: 10, width: 256, height: 256 },
  { name: 'top', file: path.join(DATASETS, 'aloha/top-chunk000-file000.mp4'), fps: 50, width: 640, height: 480 },
  { name: 'pusht', file: path.join(DATASETS, 'pusht-file-000.mp4'), fps: 10, width: 96, height: 96 },
].filter((stream) => existsSync(stream.file));

const hash = `wall=${STREAMS.map((s) => `${s.name}:${s.file}:${s.fps}:${s.width}:${s.height}`).join(',')}&adopt=none`;
const indexPath = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const cleanUp = () => rmSync(USER_DATA, { recursive: true, force: true });
process.on('exit', cleanUp);

function percentile(sorted, q) {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ?? 0;
}

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexPath)) {
      throw new Error(`nothing built at ${indexPath}`);
    }
    // The budget and the fossil index are facts about the machine, and the main
    // process owns them: a harness that only loads the renderer answers "No
    // handler registered" and the wall honestly reports "budget not measured".
    // Importing the application's own main registers those handlers for this
    // process, and its window is thrown away so this one stays offscreen.
    process.env['KEPLER_HIDDEN'] = '1';
    await import(path.resolve(import.meta.dirname, '../out/main/index.js'));
    await sleep(200);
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
    webContents.setFrameRate(60);
    webContents.on('console-message', (_event, _level, message) => {
      if (message.startsWith('kepler-wall:')) console.error(message);
    });

    await window.loadFile(indexPath, { hash });
    await webContents.executeJavaScript(
      `document.querySelector('[data-station="visualise"]')?.click()`,
    );

    // Wait for every tile to have a video with dimensions, then for the first
    // measured offset to arrive.
    for (let attempt = 0; attempt < 150; attempt += 1) {
      const ready = await webContents.executeJavaScript(`(() => {
        const tiles = [...document.querySelectorAll('[data-tile]')];
        const frames = tiles.map((tile) => tile.querySelector('video'));
        return tiles.length > 0 && frames.every((v) => v && v.readyState >= 2 && v.videoWidth > 0);
      })()`);
      if (ready) break;
      await sleep(100);
    }

    // The wall as it plays, with nothing opened: the budget is still the machine's
    // answer, and opening a camera at full size is measured by the render harness
    // that has nine tiles contending for the budget.
    const opened = await webContents.executeJavaScript(`(() => ({
      read: document.querySelector('.wall-budget-read')?.textContent ?? null,
      sentence: document.querySelector('.wall-sentence')?.textContent ?? null,
      tiles: [...document.querySelectorAll('[data-tile]')].map((tile) => tile.getAttribute('data-name')),
    }))()`);

    const result = await webContents.executeJavaScript(`(async () => {
      const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const samples = new Map();
      const late = new Map();
      const started = performance.now();
      let frames = 0;
      while (performance.now() - started < ${SECONDS * 1000}) {
        await raf();
        frames += 1;
        for (const tile of document.querySelectorAll('[data-tile]')) {
          const raw = tile.getAttribute('data-offset-ms') ?? '';
          if (raw === '') continue;
          const name = tile.getAttribute('data-name') ?? tile.getAttribute('data-tile');
          const value = Number(raw);
          if (!Number.isFinite(value)) continue;
          if (!samples.has(name)) samples.set(name, []);
          samples.get(name).push(value);
          if (tile.getAttribute('data-late') === 'true') {
            late.set(name, (late.get(name) ?? 0) + 1);
          }
        }
      }
      const videos = [...document.querySelectorAll('[data-tile]')].map((tile) => {
        const video = tile.querySelector('video');
        return {
          name: tile.getAttribute('data-name'),
          readyState: video?.readyState ?? -1,
          width: video?.videoWidth ?? 0,
          height: video?.videoHeight ?? 0,
          paused: video?.paused ?? true,
          currentTime: video?.currentTime ?? 0,
          corrections: Number(tile.getAttribute('data-corrections') ?? 0),
        };
      });
      return { frames, seconds: (performance.now() - started) / 1000, samples: [...samples], late: [...late], videos };
    })()`);

    const perTile = result.samples.map(([name, values]) => {
      const sorted = [...values].sort((a, b) => a - b);
      return {
        name,
        samples: sorted.length,
        p50: +percentile(sorted, 0.5).toFixed(2),
        p95: +percentile(sorted, 0.95).toFixed(2),
        max: +Math.max(...values).toFixed(2),
        min: +Math.min(...values).toFixed(2),
        lateFrames: result.late.find(([tile]) => tile === name)?.[1] ?? 0,
        corrections: result.videos.find((v) => v.name === name)?.corrections ?? 0,
      };
    });

    const report = {
      seconds: +result.seconds.toFixed(1),
      frames: result.frames,
      fps: +(result.frames / result.seconds).toFixed(1),
      streams: STREAMS.map((s) => ({ name: s.name, fps: s.fps, file: path.basename(s.file) })),
      governor: opened,
      tiles: perTile,
      videos: result.videos,
    };
    console.log(`KEPLER_WALL=${JSON.stringify(report)}`);
    writeFileSync(path.join(os.tmpdir(), 'kepler-wall.json'), JSON.stringify(report, null, 1));

    const budget = Number(process.env.KEPLER_WALL_TOLERANCE_MS ?? 100);
    const outside = perTile.filter((tile) => tile.p95 > budget);
    await webContents.executeJavaScript('[...document.querySelectorAll("video")].forEach((v) => v.pause())');
    cleanUp();
    app.exit(outside.length === 0 ? 0 : 1);
  } catch (error) {
    console.error('measure-wall: failed', error);
    cleanUp();
    app.exit(1);
  }
});
