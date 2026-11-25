import { app, BrowserWindow, ipcMain, nativeTheme, shell } from 'electron';
import { join } from 'node:path';
import type { ThemeName } from '../shared/theme';
import { registerDatasetIpc } from './ipc.ts';

const WINDOW = {
  width: 1440,
  height: 900,
  minWidth: 1080,
  minHeight: 720,
  background: { dark: '#0B0C0D', light: '#F7F8F9' },
} as const;

const THEME_CHANNEL = 'kepler:theme';

/** Automated renders load the real application without putting it on screen. */
const HIDDEN = process.env['KEPLER_HIDDEN'] === '1';

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: WINDOW.width,
    height: WINDOW.height,
    minWidth: WINDOW.minWidth,
    minHeight: WINDOW.minHeight,
    show: false,
    backgroundColor: WINDOW.background.dark,
    title: 'Kepler',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (!HIDDEN) {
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

function applyTheme(theme: ThemeName): void {
  nativeTheme.themeSource = theme;
  for (const window of BrowserWindow.getAllWindows()) {
    window.setBackgroundColor(WINDOW.background[theme]);
  }
}

app.whenReady().then(() => {
  app.setName('Kepler');
  applyTheme('dark');

  registerDatasetIpc(ipcMain);

  ipcMain.on(THEME_CHANNEL, (_event, theme: ThemeName) => {
    if (theme === 'dark' || theme === 'light') {
      applyTheme(theme);
    }
  });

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
