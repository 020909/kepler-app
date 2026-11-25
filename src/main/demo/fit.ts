/**
 * One fit, submitted from the page, through the channels the surface will use.
 *
 * Everything below the page is the application's own: `window.kepler.submitFit` crosses the preload,
 * the registered `kepler:fit:submit` handler, `FitRunner`, `RemoteLauncher` and the Kaggle driver.
 * Nothing here calls the driver directly or reaches around the bridge, because the claim being tested
 * is that a *surface* can start a fit — and a harness that shortcuts the surface would prove the
 * driver works, which was never in doubt.
 *
 * What it records is what a person would read: the waiting row, each poll's state word and note as
 * the service gave them, the completion with its checkpoint, and the comparison sentence the
 * measurement produced. A poll loop that sees the same answer twenty times is a stall rather than
 * patience, so it stops and reports instead of waiting forever.
 */
import os from 'node:os';
import type { BrowserWindow } from 'electron';
import type { QueueRow } from '../queue/index.ts';
import type { FitScore } from '../fit/score.ts';
import { fitAttemptId, type FitRequest } from '../fit/index.ts';
import type { AttemptRecord } from '../../shared/attempt.ts';

/** The words an attempt can end in. Anything else is still in flight. */
const ENDED: readonly string[] = ['exited', 'refused', 'unknown'];

export interface FitLivePoll {
  readonly at: string;
  readonly state: string;
  readonly note: string | null;
  readonly lines: number;
}

export interface FitLiveRun {
  readonly slug: string;
  readonly attemptId: string;
  /** The row the surface renders the instant submit answers. */
  readonly waiting: { readonly state: string; readonly note: string | null; readonly recordedAt: string };
  readonly polls: readonly FitLivePoll[];
  /** The first poll that said anything other than what submit said, in the service's own words. */
  readonly moved: FitLivePoll | null;
  /** The same word repeated, which is a stall rather than progress. */
  readonly stall: number;
  readonly ended: FitLivePoll | null;
  readonly score: FitScore | null;
  /** The interpreter the application built for itself, when it had to build one to score at all. */
  readonly environment: { readonly python: string; readonly builtMs: number | null };
  readonly queue: readonly QueueRow[];
  readonly wallMs: number;
  readonly load: readonly number[];
}

const page = async <T>(view: BrowserWindow, expression: string): Promise<T> =>
  (await view.webContents.executeJavaScript(expression)) as T;

/** The two files a fit request needs, as the page would send them. */
export async function runFitLive(options: {
  readonly view: BrowserWindow;
  readonly slug: string;
  readonly takes: string;
  readonly episodes: number;
  readonly epochs: number;
  readonly gpu: boolean;
  readonly pollMs: number;
  readonly maxPolls: number;
  readonly onPoll: (poll: FitLivePoll) => void;
}): Promise<FitLiveRun> {
  const started = Date.now();
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const request: FitRequest = {
    takes: options.takes,
    episodes: options.episodes,
    epochs: options.epochs,
    slug: options.slug,
    gpu: options.gpu,
  };
  const attemptId = fitAttemptId(request, stamp);

  const submitted = await page<AttemptRecord>(
    options.view,
    `window.kepler.submitFit(${JSON.stringify({ attemptId, fit: request })})`,
  );
  const waiting = { state: submitted.state, note: submitted.note ?? null, recordedAt: submitted.recordedAt };

  const polls: FitLivePoll[] = [];
  let moved: FitLivePoll | null = null;
  let stall = 0;
  let ended: FitLivePoll | null = null;
  let last: string = submitted.state;
  if (ENDED.includes(submitted.state)) {
    ended = { at: new Date().toISOString(), state: submitted.state, note: submitted.note ?? null, lines: submitted.lines };
  }

  /** A submission refused outright has nothing to poll: the record already says why. */
  for (let index = 0; index < options.maxPolls && !ENDED.includes(submitted.state); index += 1) {
    await new Promise((resolve) => setTimeout(resolve, options.pollMs));
    const record = await page<AttemptRecord>(options.view, `window.kepler.pollFit(${JSON.stringify(attemptId)})`);
    const poll: FitLivePoll = {
      at: new Date().toISOString(),
      state: record.state,
      note: record.note ?? null,
      lines: record.lines,
    };
    polls.push(poll);
    options.onPoll(poll);
    if (poll.state === last) stall += 1;
    else {
      stall = 0;
      moved ??= poll;
    }
    last = poll.state;
    if (ENDED.includes(poll.state)) {
      ended = poll;
      break;
    }
    if (stall >= 20) {
      throw new Error(
        `twenty polls said ${poll.state} with nothing changing: ${poll.note ?? 'no note'}. A stall is a finding, so this stops here rather than asking again`,
      );
    }
  }

  /**
   * The measurement, through the same bridge. It only means something once the attempt has ended with
   * a checkpoint, so a fit that ended any other way records no score rather than a zero.
   */
  /**
   * Measuring needs an interpreter, and a profile that has never run a rollout has none. This asks
   * the application to build the one it ships the ability to build, which is what a person on a fresh
   * machine would go through rather than a shortcut invented here.
   */
  let environment: { python: string; builtMs: number | null } = { python: '', builtMs: null };
  let score: FitScore | null = null;
  if (ended !== null && ended.state === 'exited') {
    const status = await page<{ python: string | null }>(options.view, 'window.kepler.envStatus()');
    if (status.python === null) {
      const builtAt = Date.now();
      const built = await page<{ python: string | null }>(options.view, 'window.kepler.envBuild()');
      if (built.python === null) throw new Error('the application could not build an interpreter, so a checkpoint cannot be driven');
      environment = { python: built.python, builtMs: Date.now() - builtAt };
    } else {
      environment = { python: status.python, builtMs: null };
    }
    score = await page<FitScore>(options.view, `window.kepler.scoreCheckpoint(${JSON.stringify(attemptId)})`);
  }

  const queue = await page<readonly QueueRow[]>(options.view, 'window.kepler.queue(20)');

  return {
    slug: options.slug,
    attemptId,
    waiting,
    polls,
    moved,
    stall,
    ended,
    environment,
    score,
    queue,
    wallMs: Date.now() - started,
    load: os.loadavg(),
  };
}

/** What a second process sees: the book's rows, with no sighting of its own. */
export async function readQueue(view: BrowserWindow): Promise<readonly QueueRow[]> {
  return page<readonly QueueRow[]>(view, 'window.kepler.queue(20)');
}
