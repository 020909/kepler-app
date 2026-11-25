#!/usr/bin/env node
/**
 * Renders the built application at each size and theme and writes a PNG per
 * combination. This is the step's acceptance evidence, so it drives the real
 * shell through the real toggle rather than faking a theme.
 *
 * Usage: pnpm capture -- [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const THEMES = ['dark', 'light'];
const SETTLE_MS = 400;

const outputDir = path.resolve(process.argv[2] ?? 'renders');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Reads the rendered shell back out of the page, so a screenshot and a set of
 * computed measurements describe the same frame.
 */
function probeShell(webContents) {
  return webContents.executeJavaScript(`(() => {
    const style = (selector, property) =>
      getComputedStyle(document.querySelector(selector)).getPropertyValue(property);
    return {
      theme: document.documentElement.getAttribute('data-theme'),
      station: document.querySelector('#station-title').textContent,
      stations: document.querySelectorAll('.rail-station[data-station]').length,
      rail: style('.rail', 'width'),
      strip: style('.strip', 'height'),
      inspector: style('.inspector', 'width'),
      rowHeight: style('.row', 'min-height'),
      font: style('body', 'font-family').split(',')[0],
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}


async function currentTheme(webContents) {
  return webContents.executeJavaScript('document.documentElement.getAttribute("data-theme")');
}

async function setTheme(webContents, wanted) {
  if ((await currentTheme(webContents)) === wanted) return;
  await webContents.executeJavaScript(
    'document.querySelector("[data-theme-toggle]").click()',
  );
  await sleep(SETTLE_MS);
}

async function captureAll() {
  await mkdir(outputDir, { recursive: true });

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
  await window.loadFile(indexFile);
  await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
  await sleep(SETTLE_MS);

  const written = [];
  for (const size of SIZES) {
    window.setContentSize(size.width, size.height);
    await sleep(SETTLE_MS);
    for (const theme of THEMES) {
      await setTheme(webContents, theme);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `${size.name}-${theme}.png`);
      await writeFile(file, png);
      const { width, height } = image.getSize();
      written.push({
        file: path.relative(process.cwd(), file),
        width,
        height,
        bytes: png.length,
        shell: await probeShell(webContents),
      });
    }
  }

  console.log(JSON.stringify(written, null, 2));
  return written.length;
}

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  try {
    const count = await captureAll();
    console.log(`capture: wrote ${count} images to ${outputDir}`);
    app.exit(0);
  } catch (error) {
    console.error('capture: failed', error);
    app.exit(1);
  }
});
