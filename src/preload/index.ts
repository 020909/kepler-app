import { contextBridge, ipcRenderer } from 'electron';
import type { ComposeRequest, KeplerBridge, PairRequest, Platform } from '../shared/bridge.ts';
import type { ComposedConfig } from '../shared/config.ts';
import type { PairingReport } from '../shared/pairing.ts';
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
  composeConfig(request: ComposeRequest): Promise<ComposedConfig> {
    return ipcRenderer.invoke('kepler:config:compose', request) as Promise<ComposedConfig>;
  },
  pair(request: PairRequest): Promise<PairingReport> {
    return ipcRenderer.invoke('kepler:pairing:pair', request) as Promise<PairingReport>;
  },
};

contextBridge.exposeInMainWorld('kepler', bridge);
