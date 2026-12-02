/**
 * The session cap, and the checkpoints that make it survivable.
 *
 * Kaggle's sessions end at twelve hours whether the job has finished or not. A fit that only writes
 * at the end therefore loses everything it computed when the cap lands mid-epoch, and a fit that
 * writes every epoch spends the session on disk. The two numbers here are the beta's answer: save
 * every thirty minutes, and stop a little before the cap so the last write is a completed one rather
 * than a write interrupted by a kill.
 *
 * The arithmetic lives here so the worker and the surface cannot disagree about when a checkpoint is
 * due. `sim/train.py` takes both numbers as arguments and applies the same rule in its epoch loop;
 * this module is what a test, a preflight and a record read.
 */

/** The service's own cap, in minutes. Anything longer is not a longer session, it is a killed one. */
export const SESSION_CAP_MINUTES = 720;

/** How often a checkpoint is written while the fit is still running. */
export const CHECKPOINT_EVERY_MINUTES = 30;

/**
 * How much of the cap a fit may use before it stops itself.
 *
 * Not the cap itself: a stop that begins exactly at the cap is a stop the service has already
 * started, and the checkpoint it would have written is the one that gets truncated. Stopping six
 * minutes early costs a hundredth of the session and buys the write.
 */
export const SESSION_STOP_MARGIN_MINUTES = 6;

export interface SessionPlan {
  readonly capMinutes: number;
  readonly stopAfterMinutes: number;
  readonly checkpointEveryMinutes: number;
  /** How many checkpoints a session that runs to the stop writes, which is the resume budget. */
  readonly checkpoints: number;
  readonly sentence: string;
}

export function sessionPlan(input: { readonly capMinutes?: number | undefined; readonly checkpointEveryMinutes?: number | undefined } = {}): SessionPlan {
  const capMinutes = input.capMinutes ?? SESSION_CAP_MINUTES;
  const every = input.checkpointEveryMinutes ?? CHECKPOINT_EVERY_MINUTES;
  if (capMinutes <= 0) throw new Error(`a ${capMinutes} minute session cap is not a cap: nothing would run`);
  if (every <= 0) throw new Error(`a ${every} minute checkpoint interval would write a checkpoint every frame`);
  const stopAfterMinutes = Math.max(1, capMinutes - Math.min(SESSION_STOP_MARGIN_MINUTES, capMinutes / 2));
  return {
    capMinutes,
    stopAfterMinutes,
    checkpointEveryMinutes: every,
    checkpoints: Math.max(1, Math.floor(stopAfterMinutes / every)),
    sentence: `a ${capMinutes} minute session stops at ${stopAfterMinutes} minutes with a checkpoint every ${every} minutes`,
  };
}

/** One run's shape, as far as the cap is concerned: when it started and what it has written. */
export interface SessionProgress {
  readonly startedAtMs: number;
  readonly lastCheckpointAtMs: number;
  readonly checkpointsWritten: number;
}

export interface SessionDecision {
  /** The fit should save now rather than at the next interval. */
  readonly checkpointDue: boolean;
  /** The fit should stop after this checkpoint, because the next one would land past the stop. */
  readonly stop: boolean;
  readonly elapsedMinutes: number;
  readonly sentence: string;
}

/**
 * What to do at this moment in a run.
 *
 * `stop` is decided against the **stop margin**, not the cap, and it is decided *before* the epoch
 * that would cross it: a run that asks after crossing has already spent the time the margin was
 * protecting.
 */
export function sessionDecision(progress: SessionProgress, plan: SessionPlan, nowMs: number): SessionDecision {
  const elapsedMinutes = (nowMs - progress.startedAtMs) / 60_000;
  const sinceCheckpoint = (nowMs - progress.lastCheckpointAtMs) / 60_000;
  const checkpointDue = sinceCheckpoint >= plan.checkpointEveryMinutes || elapsedMinutes >= plan.stopAfterMinutes;
  const stop = elapsedMinutes >= plan.stopAfterMinutes || elapsedMinutes + plan.checkpointEveryMinutes > plan.stopAfterMinutes;
  if (stop) {
    return {
      checkpointDue: true,
      stop: true,
      elapsedMinutes,
      sentence: `stopping at ${elapsedMinutes.toFixed(0)} minutes of the ${plan.capMinutes} minute cap: checkpoint ${progress.checkpointsWritten + 1} is the last this session writes`,
    };
  }
  if (checkpointDue) {
    return {
      checkpointDue: true,
      stop: false,
      elapsedMinutes,
      sentence: `checkpoint ${progress.checkpointsWritten + 1} is due at ${elapsedMinutes.toFixed(0)} minutes`,
    };
  }
  return {
    checkpointDue: false,
    stop: false,
    elapsedMinutes,
    sentence: `${elapsedMinutes.toFixed(0)} minutes in, next checkpoint in ${(plan.checkpointEveryMinutes - sinceCheckpoint).toFixed(0)} minutes`,
  };
}

/**
 * The last checkpoint a session that ran out of cap actually wrote.
 *
 * This is the honest answer to what a capped run left behind, and the number a resume starts from.
 * A cap of 12 hours with a 30-minute interval and a 6-minute margin is 714 minutes, which is 23
 * checkpoints and a partial; the reported figure is the last one that was written whole.
 */
export function lastCheckpointUnderCap(input: {
  readonly capMinutes: number;
  readonly checkpointEveryMinutes?: number | undefined;
  readonly startedAtMs: number;
}): { readonly atMinutes: number; readonly count: number } {
  const plan = sessionPlan({ capMinutes: input.capMinutes, checkpointEveryMinutes: input.checkpointEveryMinutes });
  const count = Math.max(0, plan.checkpoints);
  return { atMinutes: count * plan.checkpointEveryMinutes, count };
}
