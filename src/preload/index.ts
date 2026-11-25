import { contextBridge, ipcRenderer } from 'electron';
import type { KeplerBridge, Platform, ThemeName } from '../shared/theme';

const bridge: KeplerBridge = {
  version: __APP_VERSION__,
  platform: process.platform as Platform,
  setTheme(theme: ThemeName) {
    ipcRenderer.send('kepler:theme', theme);
  },
};

contextBridge.exposeInMainWorld('kepler', bridge);
