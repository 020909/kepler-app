import { contextBridge, ipcRenderer } from 'electron';
import type { KeplerBridge, Platform } from '../shared/bridge.ts';
import type { AllocateRequest, BudgetReport } from '../shared/governor.ts';
import type { FossilIndexView } from '../shared/fossil.ts';
import type { DatasetIndex } from '../shared/lerobot.ts';

const bridge: KeplerBridge = {
  version: __APP_VERSION__,
  platform: process.platform as Platform,
  openDataset(root: string): Promise<DatasetIndex> {
    return ipcRenderer.invoke('kepler:dataset:open', root) as Promise<DatasetIndex>;
  },
  allocateBudget(request: AllocateRequest): Promise<BudgetReport> {
    return ipcRenderer.invoke('kepler:governor:allocate', request) as Promise<BudgetReport>;
  },
  fossilIndex(root: string): Promise<FossilIndexView> {
    return ipcRenderer.invoke('kepler:fossil:index', root) as Promise<FossilIndexView>;
  },
};

contextBridge.exposeInMainWorld('kepler', bridge);
