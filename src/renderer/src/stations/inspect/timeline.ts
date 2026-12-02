/**
 * The inspect timeline: six tracks, one time cursor, and gaps drawn as gaps.
 *
 * A recording is a sequence of frames with a timestamp each. Two kinds of damage are common and
 * both are invisible if a viewer interpolates: a **missing frame** (the index jumps) and a **clock
 * gap** (the timestamps jump while the indices do not). Neither may be smoothed over — stretching
 * the last frame across a gap turns a dropped camera frame into a video that looks continuous,
 * which is the same lie the product exists to catch in other people's data.
 *
 * So the timeline carries: the tracks a person can turn on, one cursor every view reads, and the
 * gaps computed from the frame indices and the timestamps rather than assumed to be absent.
 */
import { useSyncExternalStore } from 'react';

export type TrackId = 'qpos' | 'qvel' | 'action' | 'contact' | 'arrival' | 'latency';

export interface Track {
  readonly id: TrackId;
  readonly label: string;
  readonly unit: string;
  /** Which pane draws it: the viewport, the plot row, or the transport strip. */
  readonly where: 'viewport' | 'plot' | 'transport';
}

export const TRACKS: readonly Track[] = [
  { id: 'qpos', label: 'qpos', unit: 'rad', where: 'plot' },
  { id: 'qvel', label: 'qvel', unit: 'rad/s', where: 'plot' },
  { id: 'action', label: 'action', unit: 'norm', where: 'plot' },
  { id: 'contact', label: 'contact', unit: 'count', where: 'viewport' },
  { id: 'arrival', label: 'frame arrival', unit: 'ms', where: 'transport' },
  { id: 'latency', label: 'latency', unit: 'ms', where: 'transport' },
];

export const DEFAULT_TRACKS: readonly TrackId[] = ['qpos', 'action', 'contact'];

/** The tracks a saved view has on, filtered to the ones this build knows. */
export function tracksOf(ids: readonly string[]): readonly TrackId[] {
  return TRACKS.map((track) => track.id).filter((id) => ids.includes(id));
}

export interface Span {
  /** First frame of the span, inclusive. */
  readonly from: number;
  /** Last frame of the span, inclusive. */
  readonly to: number;
  readonly kind: 'missing-frame' | 'clock-gap';
  /** How many frames are missing, or how long the clock jumped. */
  readonly size: number;
}

/**
 * The missing frames in a sequence of indices, as spans. A sequence `0,1,2,6,7` has one span of
 * three missing frames at 3 to 5 — a dropped four-frame stretch (`3,4,5,6` absent as delivered)
 * reads as its own span rather than as a sloped line.
 */
export function missingFrames(indices: readonly number[]): readonly Span[] {
  const spans: Span[] = [];
  for (let position = 1; position < indices.length; position += 1) {
    const previous = indices[position - 1];
    const current = indices[position];
    if (previous === undefined || current === undefined) continue;
    const gap = current - previous - 1;
    if (gap > 0) spans.push({ from: previous + 1, to: current - 1, kind: 'missing-frame', size: gap });
  }
  return spans;
}

/**
 * Clock gaps: timestamps further apart than the nominal step by more than half a step.
 *
 * The threshold is relative rather than absolute because a 30 fps recording and a 10 fps recording
 * have different nominal steps, and a fixed 50 ms would call every frame of the second one a gap.
 */
export function clockGaps(timestamps: readonly number[], nominalMs: number): readonly Span[] {
  const spans: Span[] = [];
  if (!(nominalMs > 0)) return spans;
  for (let position = 1; position < timestamps.length; position += 1) {
    const previous = timestamps[position - 1];
    const current = timestamps[position];
    if (previous === undefined || current === undefined) continue;
    const delta = current - previous;
    if (delta > nominalMs * 1.5) {
      spans.push({ from: position - 1, to: position, kind: 'clock-gap', size: Math.round(delta - nominalMs) });
    }
  }
  return spans;
}

/** The frame a cursor at a fraction of the way through lands on. Frames, not milliseconds. */
export function frameAt(fraction: number, total: number): number {
  if (total <= 0) return 0;
  const clamped = Math.min(1, Math.max(0, fraction));
  return Math.min(total - 1, Math.round(clamped * (total - 1)));
}

let cursor = 0;
const listeners = new Set<() => void>();

/** One cursor, read by the viewport, the plots and the transport. */
export function setTime(frame: number): void {
  cursor = Math.max(0, Math.round(frame));
  for (const listener of listeners) listener();
}

export function timeCursor(): number {
  return cursor;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTime(): number {
  return useSyncExternalStore(subscribe, timeCursor, timeCursor);
}

export function resetTime(): void {
  setTime(0);
}
