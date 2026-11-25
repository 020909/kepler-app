import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { appendFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

/** `pnpm release:check` boots the packaged app and proves it is complete. */
const SMOKE = process.env['KEPLER_SMOKE'] === '1';

/**
 * A throwaway profile for every automated launch. The shared default profile is what
 * collided with his own Electron applications before, and a harness that leaves one
 * behind leaves the next run with somebody else's state.
 */
const THROWAWAY = DEMO || SMOKE || HIDDEN;
const PROFILE = join(tmpdir(), `kepler-${SMOKE ? 'smoke' : 'demo'}-${process.pid}`);
if (THROWAWAY) {
  app.setPath('userData', PROFILE);
}

/**
 * The demo: the real refusal path in the real main process, with the model replaced by
 * the committed canned proposals and `KEPLER_AI=off` set by the runner. It prints one
 * JSON line for the script to assert on, then quits so nothing is left running.
 */
async function runDemo(): Promise<void> {
  const fixture = process.env['KEPLER_DEMO_FIXTURE'];
  const started = Date.now();
  const report = await runDemoPass(fixture ?? 'fixtures/demo');
  createWindow(() => {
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

function createWindow(onReady?: () => void): BrowserWindow {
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

  if (!HIDDEN && !DEMO && !SMOKE) {
    window.once('ready-to-show', () => {
      window.show();
    });
  }

  window.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  /**
   * The listener goes on before the load starts, not after: a small local page can finish
   * loading in the same tick the load begins, and a harness that attaches late waits for
   * an event that already happened.
   */
  if (onReady) {
    window.webContents.once('did-finish-load', onReady);
    window.webContents.once('did-fail-load', (_event, code, description) => {
      const file = process.env['KEPLER_SMOKE_OUT'];
      if (file) writeFileSync(file, `${JSON.stringify({ stage: 'load-failed', code, description })}\n`);
      onReady();
    });
  }

  const rendererUrl = process.env['ELECTRON_RENDERER_URL'];
  if (rendererUrl) {
    void window.loadURL(rendererUrl);
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'));
  }

  return window;
}

/**
 * The release check: does the packaged application load its window, and can it open the
 * database the product actually uses? A dmg that opens into a blank window, or one whose
 * native module was left out of the bundle, is worse than no dmg, so both are asserted
 * here rather than assumed from hdiutil's exit code.
 */
async function runSmoke(): Promise<void> {
  const started = Date.now();
  /**
   * A packaged macOS app's stdout is not a reliable channel, so the smoke report goes to
   * a file the runner names. This is evidence rather than convenience: the check has to
   * read what the app wrote, not what a terminal happened to keep.
   */
  const reportFile = process.env['KEPLER_SMOKE_OUT'];
  const mark = (stage: string, extra: Record<string, unknown> = {}): void => {
    const line = `${JSON.stringify({ stage, at: Date.now() - started, ...extra })}\n`;
    if (reportFile) appendFileSync(reportFile, line);
    console.log(`kepler-smoke: ${line.trim()}`);
  };
  mark('main-ready');
  createWindow(() => {
    void (async () => {
    let sqlite = false;
    let sqliteError: string | null = null;
    try {
      const { default: Database } = await import('better-sqlite3');
      const database = new Database(':memory:');
      database.exec('CREATE TABLE probe (n INTEGER)');
      database.close();
      sqlite = true;
    } catch (error) {
      sqliteError = String((error as Error).message ?? error);
    }
    mark('loaded', { windowReadyMs: Date.now() - started, sqlite, sqliteError, profile: PROFILE });
    app.quit();
    })();
  });
}

app.whenReady().then(() => {
  app.setName('Kepler');
  registerDatasetIpc(ipcMain);

  if (SMOKE) {
    void runSmoke().catch((error: unknown) => {
      console.error(`kepler-smoke: failed: ${String(error)}`);
      app.quit();
    });
    return;
  }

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

app.on('will-quit', () => {
  if (THROWAWAY) rmSync(PROFILE, { recursive: true, force: true });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
