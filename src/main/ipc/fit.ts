import type { AttemptBook } from '../attempts/index.ts';
import type { AttemptRecord } from '../../shared/attempt.ts';
import type { FitRequest } from '../fit/index.ts';
import type { FitRunner } from '../fit/index.ts';
import type { FitScore } from '../fit/score.ts';
import type { IpcMain } from 'electron';
import { queue, type QueueRow } from '../queue/index.ts';
import type { RemoteView } from '../../shared/remote.ts';

export interface FitSubmitRequest {
  readonly attemptId: string;
  readonly fit: FitRequest;
}

export const FIT_SUBMIT = 'kepler:fit:submit';

export const FIT_POLL = 'kepler:fit:poll';

export const QUEUE_LIST = 'kepler:queue:list';

export const FIT_SCORE = 'kepler:fit:score';

export function registerFitIpc(
  ipcMain: IpcMain,
  runner: FitRunner,
  book: AttemptBook,
  sightings: () => Promise<ReadonlyMap<string, RemoteView>>,
  score: (attemptId: string) => Promise<FitScore>,
): void {
  ipcMain.handle(FIT_SUBMIT, async (_event, request: FitSubmitRequest): Promise<AttemptRecord> => {
    if (!request.attemptId.startsWith('fit-')) {
      throw new Error(`${request.attemptId} is not a fit identity: a fit is named fit-<kernel>-<stamp>`);
    }
    return runner.submit(request.attemptId, request.fit);
  });

  ipcMain.handle(FIT_POLL, async (_event, attemptId: string): Promise<AttemptRecord> => runner.poll(attemptId));

  ipcMain.handle(QUEUE_LIST, async (_event, limit?: number): Promise<readonly QueueRow[]> => queue(book, await sightings(), limit ?? 50));

  /** Driving the checkpoint is a real run, so this answers when the run has ended rather than before. */
  ipcMain.handle(FIT_SCORE, async (_event, attemptId: string): Promise<FitScore> => score(attemptId));
}
