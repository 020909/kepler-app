import type { IpcMain } from 'electron';
import type { LaneReport } from '../../shared/lanes.ts';
import { readLanes } from '../lanes/index.ts';
import { MachineSampler } from '../machine/index.ts';

/** The lanes: a run's own numbers and the machine's, on one axis (spec 2.9). */
export const LANES_READ = 'kepler:lanes:read';

/**
 * The lanes, with the machine sampled while somebody is looking at them.
 *
 * `live: true` starts the sampler and answers with what it has; `live: false` stops it. Nothing is
 * sampled when nobody is watching, because a reading nobody asked for is a process this laptop does
 * not need to be running, and a sampler that outlives its panel is the watcher this build forbids.
 */
export function registerLanesIpc(ipcMain: IpcMain, sampler: MachineSampler = new MachineSampler()): void {
  ipcMain.handle(LANES_READ, async (_event, request: { attemptRoot?: string; live?: boolean }): Promise<LaneReport> => {
    if (request.live === true) sampler.start();
    else sampler.stop();
    return readLanes(String(request?.attemptRoot ?? ''), request.live === true ? sampler.samples : []);
  });
}
