import type { FitRequest } from '../fit/index.ts';
import type { IpcMain } from 'electron';
import type { SweepBook, SweepProgress, SweepRunner } from '../sweep/index.ts';
import { comparisonRefusal, type SweepDefinition, type SweepRecord } from '../../shared/sweep.ts';
import type { QuotaWindow } from '../../shared/quota.ts';
import { fitAttemptId } from '../fit/index.ts';
import { runSweep } from '../sweep/index.ts';

export const SWEEP_SAVE = 'kepler:sweep:save';

export const SWEEP_LIST = 'kepler:sweep:list';

export const SWEEP_READ = 'kepler:sweep:read';

export const SWEEP_RUN = 'kepler:sweep:run';

export const SWEEP_PROMOTE = 'kepler:sweep:promote';

export const SWEEP_PROGRESS = 'kepler:sweep:progress';

export function registerSweepIpc(
  ipcMain: IpcMain,
  book: SweepBook,
  runner: SweepRunner,
  report: (progress: SweepProgress) => void,
  /** The budget as this machine knows it, asked at the moment a sweep would start spending it. */
  quota?: () => QuotaWindow,
): void {
  ipcMain.handle(SWEEP_SAVE, (_event, definition: SweepDefinition): SweepDefinition => {
    const refusal = comparisonRefusal(definition);
    /** A definition that cannot be compared is saved only when it says so: the refusal is the field. */
    if (refusal !== null && definition.metric.direction !== 'none') throw new Error(refusal);
    return book.save(definition);
  });

  ipcMain.handle(SWEEP_LIST, (): readonly SweepDefinition[] => book.definitions());

  ipcMain.handle(SWEEP_READ, (_event, id: string): SweepRecord | null => book.read(id));

  ipcMain.handle(SWEEP_RUN, async (_event, id: string): Promise<SweepRecord> => {
    const definition = book.definition(id);
    if (definition === null) throw new Error(`there is no sweep ${id}, so there is nothing to run`);
    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
    return runSweep({
      book,
      runner,
      definition,
      attemptId: (plan, index) => fitAttemptId(requestOf(definition, plan), `${stamp}-${index}`),
      report,
      ...(quota === undefined ? {} : { quota: quota() }),
    });
  });

  ipcMain.handle(SWEEP_PROMOTE, (_event, request: { id: string; attemptId: string }): SweepRecord => {
    book.promote(request.id, request.attemptId);
    const record = book.read(request.id);
    if (record === null) throw new Error(`there is no sweep ${request.id}`);
    return record;
  });
}

function requestOf(definition: SweepDefinition, plan: Readonly<Record<string, number>>): FitRequest {
  return {
    ...definition.base,
    episodes: plan['episodes'] ?? definition.base.episodes,
    epochs: plan['epochs'] ?? definition.base.epochs,
  };
}
