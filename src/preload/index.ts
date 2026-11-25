import { contextBridge, ipcRenderer } from 'electron';
import type { DatasetIndex } from '../shared/lerobot.ts';
import type { KeplerBridge, Platform, ThemeName } from '../shared/theme';

const bridge: KeplerBridge = {
  version: __APP_VERSION__,
  platform: process.platform as Platform,
  setTheme(theme: ThemeName) {
    ipcRenderer.send('kepler:theme', theme);
  },
  openDataset(root: string): Promise<DatasetIndex> {
    return ipcRenderer.invoke('kepler:dataset:open', root) as Promise<DatasetIndex>;
  },
};

contextBridge.exposeInMainWorld('kepler', bridge);
