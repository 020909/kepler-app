/**
 * The checkpoint regression watch over IPC (K31), and its tick: every two minutes Kepler looks for
 * a new checkpoint in each watched run and starts its test, one at a time per watch.
 */
import type { IpcMain } from 'electron';
import path from 'node:path';
import type { BenchmarkId } from '../../shared/model-test.ts';
import { CheckpointWatcher, type CheckpointWatch, type WatchView } from '../watch/checkpoints.ts';
import { tool, stringArg, type AgentTool } from '../operation/tools.ts';
import { modelTests, type ModelTestIpcDeps } from './model-test.ts';

export const WATCH_LIST = 'kepler:watch:list';
export const WATCH_ADD = 'kepler:watch:add';
export const WATCH_REMOVE = 'kepler:watch:remove';
export const WATCH_TICK = 'kepler:watch:tick';

let shared: CheckpointWatcher | null = null;
let timer: NodeJS.Timeout | null = null;

export function watcher(deps: ModelTestIpcDeps): CheckpointWatcher {
  if (shared !== null) return shared;
  shared = new CheckpointWatcher({ storeFile: path.join(deps.userData, 'checkpoint-watches.json'), tests: modelTests(deps) });
  return shared;
}

export function registerWatchIpc(ipcMain: IpcMain, deps: ModelTestIpcDeps): void {
  const watches = watcher(deps);
  ipcMain.handle(WATCH_LIST, (): Promise<WatchView[]> => watches.views());
  ipcMain.handle(WATCH_ADD, async (_event, raw: Record<string, unknown> | undefined): Promise<CheckpointWatch> => {
    const runner = raw?.['runner'] === 'ssh' ? 'ssh' : 'local';
    const added = await watches.add({
      runDir: String(raw?.['runDir'] ?? ''),
      /** K31: the team's own eval names its results; its benchmark is that name. */
      benchmark: (typeof raw?.['command'] === 'string' && raw['command'].trim() !== '' ? `custom:${String(raw?.['evalName'] ?? 'eval').trim() || 'eval'}` : String(raw?.['benchmark'] ?? '')) as BenchmarkId,
      episodes: Number(raw?.['episodes'] ?? 50),
      runner,
      host: runner === 'ssh' ? String(raw?.['host'] ?? '').trim() : null,
      ...(raw?.['trustRemoteCode'] === true ? { trustRemoteCode: true } : {}),
      ...(typeof raw?.['pattern'] === 'string' && raw['pattern'].trim() !== '' ? { pattern: raw['pattern'].trim() } : {}),
      ...(typeof raw?.['command'] === 'string' && raw['command'].trim() !== '' ? { command: raw['command'].trim(), evalName: String(raw?.['evalName'] ?? 'eval').trim() || 'eval' } : {}),
    });
    void watches.tick().catch(() => undefined);
    return added;
  });
  ipcMain.handle(WATCH_REMOVE, async (_event, raw: { id?: unknown }): Promise<void> => watches.remove(String(raw?.id ?? '')));
  ipcMain.handle(WATCH_TICK, async (): Promise<WatchView[]> => {
    await watches.tick();
    return watches.views();
  });
  if (timer === null) {
    timer = setInterval(() => void watches.tick().catch(() => undefined), 120_000);
    timer.unref();
  }
}

/** The agent reads the watch: which checkpoints regressed, by how much, against which. */
export function watchTools(deps: ModelTestIpcDeps): AgentTool[] {
  return [
    tool({
      name: 'checkpoint_watch_status',
      description:
        'Read the checkpoint regression watches: for each watched training run, every tested checkpoint with its verdict against the previous one on the same benchmark episodes (baseline, better, no clear change, regression), and any new checkpoint still waiting to be tested.',
      channel: WATCH_LIST,
      surface: 'the Watch a run panel on the Train station',
      properties: { run: { type: 'string', description: "part of a run folder's name to narrow to; omit for every watch" } },
      call: async (args) => {
        const narrow = stringArg(args, 'run');
        const views = await watcher(deps).views();
        return views
          .filter((view) => narrow === '' || view.runDir.includes(narrow))
          .map((view) => ({ run: view.name, benchmark: view.benchmark, waiting: view.waiting, checkpoints: view.rows.map((row) => ({ step: row.step, verdict: row.verdict, line: row.line })) }));
      },
      unexpected: (detail) => `the watches could not be read (${detail})`,
    }),
  ];
}
