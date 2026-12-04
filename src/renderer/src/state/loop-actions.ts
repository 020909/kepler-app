import { refusalSentence } from '../../../shared/refusal.ts';
import { useLoopRun } from './loop-run';

/**
 * Ask the loop one sentence: the reachability check first and alone, then the run.
 *
 * Out of the station so the queue can start the next task from any page: a sentence typed while a
 * run worked starts when that run ends, whichever station the person is looking at by then.
 */
export async function startTask(text: string): Promise<void> {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  if (bridge?.checkExperiment === undefined || bridge.runExperiment === undefined) {
    useLoopRun.getState().begin(text);
    useLoopRun.getState().failed('this window is not attached to the main process, so no run can start here');
    return;
  }
  useLoopRun.getState().begin(text);

  let preflight;
  try {
    preflight = await bridge.checkExperiment(text);
  } catch (error) {
    useLoopRun.getState().failed(refusalSentence(error));
    return;
  }
  useLoopRun.getState().checked(preflight.sentence, preflight.steps, preflight.refused !== null);
  if (preflight.refused !== null) return;

  const { mode, costs } = useLoopRun.getState();
  const chosen = costs[mode];
  if (mode === 'physics' && chosen?.refusal != null) {
    useLoopRun.getState().failed(chosen.refusal);
    return;
  }

  useLoopRun.getState().started();
  try {
    const finished = await bridge.runExperiment({ sentence: text, mode });
    useLoopRun.getState().finished(finished, finished.sentence);
  } catch (error) {
    useLoopRun.getState().failed(refusalSentence(error));
  }
}

/** Ask now, or queue it when a run is already working. Returns what happened. */
export function askOrQueue(text: string): 'started' | 'queued' | 'empty' {
  const sentence = text.trim();
  if (sentence === '') return 'empty';
  if (useLoopRun.getState().runningId !== null) {
    useLoopRun.getState().queue(sentence);
    return 'queued';
  }
  void startTask(sentence);
  return 'started';
}

/** Ask the open task's sentence again, as a new task. */
export function retryActive(): void {
  const asked = useLoopRun.getState().asked;
  if (asked !== null) askOrQueue(asked);
}

/** The queue drains when the run in flight ends. One subscription for the life of the window. */
let draining = false;
export function ensureQueueDrain(): void {
  if (draining) return;
  draining = true;
  useLoopRun.subscribe((state, previous) => {
    if (previous.runningId !== null && state.runningId === null && state.queued !== null) {
      const next = state.queued;
      useLoopRun.getState().queue(null);
      queueMicrotask(() => void startTask(next));
    }
  });
}

/** Stop the run in flight (Cursor's ■): the main process unwinds it at its next step. */
export function stopRun(): void {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  if (useLoopRun.getState().runningId === null) return;
  if (bridge?.cancelExperiment === undefined) {
    useLoopRun.getState().failed('stopped: you stopped this run, so no claim was written');
    return;
  }
  void bridge.cancelExperiment().catch(() => undefined);
}

/** A run the person stopped is not a failure, and is not drawn as one. */
export function wasStopped(detail: string | null): boolean {
  return detail !== null && detail.startsWith('stopped');
}
