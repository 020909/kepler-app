/**
 * A sweep, asked from the page, answered through the channels a surface will use.
 *
 * Everything below the page is the application's own: `window.kepler.saveSweep` records the
 * definition, `window.kepler.runSweep` asks every question it names through the same runner a fit
 * uses, and `window.kepler.promoteSweep` chooses the winner. Nothing here submits a job itself, so
 * what it proves is that a surface can run a sweep — not that a runner can.
 */
import os from 'node:os';
import type { BrowserWindow } from 'electron';
import type { SweepDefinition, SweepRecord } from '../../shared/sweep.ts';
import { sweepSentence, gpuSessions, winnerOf } from '../../shared/sweep.ts';

const page = async <T>(view: BrowserWindow, expression: string): Promise<T> =>
  (await view.webContents.executeJavaScript(expression)) as T;

export interface SweepLiveRun {
  readonly definition: SweepDefinition;
  readonly record: SweepRecord;
  readonly promoted: string | null;
  readonly sentence: string;
  readonly gpuSessions: number;
  readonly progress: readonly { readonly kind: string; readonly attemptId: string | null; readonly text: string }[];
  readonly wallMs: number;
  readonly load: readonly number[];
}

export async function runSweepLive(options: {
  readonly view: BrowserWindow;
  readonly definition: SweepDefinition;
}): Promise<SweepLiveRun> {
  const started = Date.now();
  /** A surface watches the sweep happen, so the harness does too rather than polling for news. */
  await page<void>(
    options.view,
    `(() => { window.__keplerSweep = []; window.kepler.onSweepProgress((progress) => window.__keplerSweep.push(progress)); })()`,
  );

  const saved = await page<SweepDefinition>(options.view, `window.kepler.saveSweep(${JSON.stringify(options.definition)})`);
  const record = await page<SweepRecord>(options.view, `window.kepler.runSweep(${JSON.stringify(saved.id)})`);
  const winner = winnerOf(record.definition, record.runs);
  const promoted =
    winner === null
      ? null
      : (await page<SweepRecord>(
          options.view,
          `window.kepler.promoteSweep(${JSON.stringify({ id: saved.id, attemptId: winner.attemptId })})`,
        )) && winner.attemptId;

  const progress = await page<readonly { kind: string; attemptId: string | null; text: string }[]>(
    options.view,
    'window.__keplerSweep',
  );

  return {
    definition: saved,
    record,
    promoted,
    sentence: sweepSentence(record),
    gpuSessions: gpuSessions(record.runs),
    progress,
    wallMs: Date.now() - started,
    load: os.loadavg(),
  };
}
