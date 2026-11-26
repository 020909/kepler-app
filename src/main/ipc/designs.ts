import type { DesignBook } from '../designs/index.ts';
import type { DesignRecord, DesignSampleRef, EvaluationDesign } from '../../shared/design.ts';
import type { IpcMain } from 'electron';

export const DESIGN_READ = 'kepler:designs:read';

export const DESIGN_RECORD = 'kepler:designs:record';

export function registerDesignIpc(ipcMain: IpcMain, designs: DesignBook): void {
  ipcMain.handle(DESIGN_READ, (_event, sample: DesignSampleRef): DesignRecord | null => designs.read(sample));
  ipcMain.handle(DESIGN_RECORD, (_event, design: EvaluationDesign) => designs.record(design));
}
