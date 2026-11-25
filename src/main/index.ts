import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { join } from 'node:path';
import { runDemoPass } from './demo/index.ts';
import { registerDatasetIpc } from './ipc.ts';

const WINDOW = {
  width: 1440,
  height: 900,
  minWidth: 1080,
  minHeight: 720,
  /** The registry's canvas. There is one theme, so there is one background. */
  background: '#07080A',
} as const;

/** Automated renders load the real application without putting it on screen. */
const HIDDEN = process.env['KEPLER_HIDDEN'] === '1';

/** `pnpm demo` runs the refusals in this process, then times the window. */
const DEMO = process.env['KEPLER_DEMO'] === '1';

/**
 * The demo: the real refusal path in the real main process, with the model replaced by
 * the committed canned proposals and `KEPLER_AI=off` set by the runner. It prints one
 * JSON line for the script to assert on, then quits so nothing is left running.
 */
async function runDemo(): Promise<void> {
  const fixture = process.env['KEPLER_DEMO_FIXTURE'];
  const started = Date.now();
  const report = await runDemoPass(fixture ?? 'fixtures/demo');
  const window = createWindow();
  window.webContents.once('did-finish-load', () => {
    const payload = {
      wrongKeyRefused: report.wrongKey.refused,
      retargetedRenders: report.retargeted.renders,
      retargetedCloses: report.retargeted.closes,
      egressRows: report.egressRows,
      windowReadyMs: Date.now() - started,
    };
    console.log(`kepler-demo: ${JSON.stringify(payload)}`);
    app.quit();
  });
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: WINDOW.width,
    height: WINDOW.height,
    minWidth: WINDOW.minWidth,
    minHeight: WINDOW.minHeight,
    show: false,
    backgroundColor: WINDOW.background,
    title: 'Kepler',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (!HIDDEN && !DEMO) {
    window.once('ready-to-show', () => {
      window.show();
    });
  }

  window.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  const rendererUrl = process.env['ELECTRON_RENDERER_URL'];
  if (rendererUrl) {
    void window.loadURL(rendererUrl);
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'));
  }

  return window;
}

app.whenReady().then(() => {
  app.setName('Kepler');
  registerDatasetIpc(ipcMain);

  if (DEMO) {
    void runDemo().catch((error: unknown) => {
      console.error(`kepler-demo: failed: ${String(error)}`);
      app.quit();
    });
    return;
  }

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
