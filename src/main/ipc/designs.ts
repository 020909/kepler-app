import type { DesignBook } from '../designs/index.ts';
import type { DesignRecord, DesignSampleRef, DesignWriteRequest, EvaluationDesign } from '../../shared/design.ts';
import type { IpcMain } from 'electron';

export const DESIGN_READ = 'kepler:designs:read';

export const DESIGN_RECORD = 'kepler:designs:record';

export function registerDesignIpc(ipcMain: IpcMain, designs: DesignBook): void {
  ipcMain.handle(DESIGN_READ, (_event, sample: DesignSampleRef): DesignRecord | null => designs.read(sample));
  /**
   * The design and the count of states it was written over, because `paired on 40 states` is one of
   * the six fields: a record that kept the design and left the count to whichever corpus was open
   * printed a line about a sample it had not been written against.
   */
  ipcMain.handle(DESIGN_RECORD, (_event, request: DesignWriteRequest | EvaluationDesign) => {
    const design = 'design' in request ? request.design : request;
    const sampleCount = 'design' in request && typeof request.sampleCount === 'number' ? request.sampleCount : 0;
    return designs.record(design, sampleCount);
  });
}
