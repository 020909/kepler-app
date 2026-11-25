#!/usr/bin/env node
/**
 * Renders the camera wall at each size and reads what it is actually showing:
 * the governor's sentence, its numbers, and every tile's rung.
 *
 * The application's own main process is imported first, so the budget on screen
 * is the machine's real answer. A harness that only loads the renderer reports
 * "budget not measured", which proves nothing about the wall.
 *
 *   ~/.capy/work/kepler-mutex.sh wall-render node scripts/capture-wall.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-wall-render-${process.pid}`);
app.setPath('userData', USER_DATA);
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;

const HOME = process.env.HOME ?? '';
const DATASETS = path.join(HOME, '.capy/work/kepler-datasets');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const FEEDS = [
  { name: 'image', file: path.join(DATASETS, 'libero/image-chunk000-file000.mp4'), fps: 10, width: 256, height: 256 },
  { name: 'image2', file: path.join(DATASETS, 'libero/image2-chunk000-file000.mp4'), fps: 10, width: 256, height: 256 },
  { name: 'top', file: path.join(DATASETS, 'aloha/top-chunk000-file000.mp4'), fps: 50, width: 640, height: 480 },
].filter((stream) => existsSync(stream.file));

/**
 * The wall the spec names for the budget: nine feeds at the size a modern camera
 * records, which is more full-resolution tiles than the governor will grant. One
 * file, nine decoders: the pressure is the pixels, and nine tiles of a 1920 by
 * 1080 clip at thirty frames a second is the case the sentence exists for.
 */
const UHD = path.join(HOME, '.capy/work/e1/feeds/uhd-1080p-30.mp4');
const NINE = Array.from({ length: 9 }, (_, at) => ({
  name: `cam ${at + 1}`,
  file: UHD,
  fps: 30,
  width: 1920,
  height: 1080,
}));

const WALLS = { four: FEEDS, nine: NINE };
const wallName = process.env.KEPLER_WALL ?? 'four';
const STREAMS = WALLS[wallName] ?? FEEDS;
const outputDir = path.resolve(process.argv[2] ?? `renders/wall-${wallName}`);

if (!existsSync(STREAMS[0]?.file ?? '')) {
  console.error(`capture-wall: no feed at ${STREAMS[0]?.file}`);
  process.exit(1);
}

const hash = `wall=${STREAMS.map((s) => `${s.name}:${s.file}:${s.fps}:${s.width}:${s.height}`).join(',')}&adopt=none`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function probeWall(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    return {
      title: text('#station-title'),
      sentence: text('.wall-sentence'),
      demoted: document.querySelector('.wall-sentence')?.getAttribute('data-demoted') ?? null,
      budget: text('.wall-budget-read'),
      tiles: [...document.querySelectorAll('[data-tile]')].map((tile) => ({
        name: tile.getAttribute('data-name'),
        rung: tile.querySelector('.wall-rung')?.textContent ?? 'full',
        opened: tile.getAttribute('data-opened'),
        offsetMs: tile.getAttribute('data-offset-ms'),
        late: tile.getAttribute('data-late'),
      })),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

app.whenReady().then(async () => {
  try {
    process.env['KEPLER_HIDDEN'] = '1';
    await import(path.resolve(import.meta.dirname, '../out/main/index.js'));
    await sleep(200);
    for (const created of BrowserWindow.getAllWindows()) created.destroy();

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
    webContents.setFrameRate(60);
    await window.loadFile(indexFile, { hash });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await webContents.executeJavaScript(
      `document.querySelector('[data-station="visualise"]')?.click()`,
    );

    for (let attempt = 0; attempt < 150; attempt += 1) {
      const ready = await webContents.executeJavaScript(`(() => {
        const frames = [...document.querySelectorAll('[data-tile] video')];
        return frames.length > 0 && frames.every((v) => v.readyState >= 2 && v.videoWidth > 0);
      })()`);
      if (ready) break;
      await sleep(100);
    }

    // One camera opened at full size, so the wall has a demotion to name.
    await webContents.executeJavaScript(`(() => {
      const buttons = [...document.querySelectorAll('.wall-open')];
      buttons[buttons.length - 1]?.click();
    })()`);
    await sleep(1200);

    mkdirSync(outputDir, { recursive: true });
    const written = [];
    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `${wallName}-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, wall: await probeWall(webContents) });
    }

    console.log(`KEPLER_WALL_RENDER=${JSON.stringify(written)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    // A set of renders that silently holds a duplicate looks complete and proves
    // less than it claims, so the capture refuses to pass with one.
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-wall: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(1);
  }
});
