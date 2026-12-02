/**
 * What this window is allowed to paint at, and whether the frame in hand may be drawn.
 *
 * Two frame rates, one setting and one gate. `frameBudgetOf` answers the only question a surface
 * has — how many milliseconds a frame has — from the settings values, so the 30 fps resource mode is
 * a value rather than a branch inside every animation. The stylesheet's half of the same decision is
 * emitted from the registry in `design/emit.ts`: the motion scale is rounded up onto the same grid,
 * because a transition that ends between two frames spends paint nobody sees.
 *
 * The gate is a count, not a timer: a frame arriving inside the budget is dropped and the next one is
 * drawn, so a 30 fps window paints at 30 whatever the compositor offered. Nothing here schedules
 * anything — a caller that already runs on `requestAnimationFrame` asks `frameDue` and returns early.
 *
 * The reading is printed in the status bar, which is the point of the row: a budget a person cannot
 * see is a number in a test.
 */
import { useSyncExternalStore } from 'react';
import { frameRates } from './tokens.ts';
import type { SettingValue } from './settings-store.ts';

export interface FrameBudget {
  /** Frames a second this window paints at. */
  readonly fps: number;
  /** The milliseconds one frame of that rate has. */
  readonly frameMs: number;
}

/** The settings row that turns the resource mode on. */
export const FRAME_CAP_KEY = 'appearance.thirtyFps';

export const FULL_RATE: FrameBudget = { fps: frameRates.full, frameMs: 1000 / frameRates.full };
export const POWER_RATE: FrameBudget = { fps: frameRates.power, frameMs: 1000 / frameRates.power };

/** The budget the values ask for: the 30 fps mode or the full rate, and nothing in between. */
export function frameBudgetOf(values: Readonly<Record<string, SettingValue>>): FrameBudget {
  return values[FRAME_CAP_KEY] === true ? POWER_RATE : FULL_RATE;
}

/** The reading the status bar prints. One decimal, because 16.666 is not a number anyone reads. */
export function frameBudgetReading(budget: FrameBudget): string {
  return `${budget.fps} fps · ${budget.frameMs.toFixed(1)} ms a frame`;
}

/**
 * Whether a frame arriving at `nowMs` may be drawn, given the last frame was at `lastMs`.
 *
 * The half millisecond is not slack in the budget: a 60 Hz compositor delivers 16.62 ms timestamps,
 * and a strict comparison against 16.66 would drop every other frame and halve the rate the window
 * was supposed to be allowed. It is smaller than the gap between any two rates this product offers,
 * so it cannot let a 30 fps window paint at 60.
 */
export function frameDue(nowMs: number, lastMs: number, budget: FrameBudget): boolean {
  return nowMs - lastMs + 0.5 >= budget.frameMs;
}

/**
 * What the gate has let through, so the budget can be measured instead of asserted.
 *
 * `frameDue` is a pure predicate and stays one; a loop that drew a frame calls `recordPaintedFrame`
 * with the stamp it drew at. The intervals are the last few hundred, which is enough for a harness to
 * read a rate and a longest frame out of the window that actually painted, and small enough that it
 * cannot grow. The counters are also `window.keplerFrameStats` — a read-only snapshot, so a person
 * or a script can ask the window what it painted rather than inferring it from pixels.
 */
const RECENT_INTERVALS = 512;
let drawn = 0;
let lastDrawnAt = 0;
let recent: number[] = [];

export function recordPaintedFrame(nowMs: number): void {
  if (lastDrawnAt > 0) {
    recent.push(nowMs - lastDrawnAt);
    if (recent.length > RECENT_INTERVALS) recent.shift();
  }
  drawn += 1;
  lastDrawnAt = nowMs;
}

export interface FrameStats {
  /** Frames the gate has let through since this document loaded. */
  readonly drawn: number;
  /** The gaps between them, newest last. */
  readonly intervals: readonly number[];
}

export function frameStats(): FrameStats {
  return { drawn, intervals: [...recent] };
}

if (typeof window !== 'undefined') {
  (window as unknown as { keplerFrameStats: () => FrameStats }).keplerFrameStats = frameStats;
}

let live: FrameBudget = FULL_RATE;
const listeners = new Set<() => void>();

/** The budget in force in this renderer, for a loop that cannot read React state. */
export function currentFrameBudget(): FrameBudget {
  return live;
}

/** Applies a budget. A no-op when the rate has not moved, so a re-apply cannot wake every surface. */
export function setFrameBudget(budget: FrameBudget): void {
  if (budget.fps === live.fps) return;
  live = budget;
  for (const listener of [...listeners]) listener();
}

export function subscribeFrameBudget(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The live budget, for a surface that prints it or draws with it. */
export function useFrameBudget(): FrameBudget {
  return useSyncExternalStore(subscribeFrameBudget, currentFrameBudget, currentFrameBudget);
}
