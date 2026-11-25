/**
 * The camera wall's arithmetic and its vocabulary, with no DOM in it.
 *
 * The budget itself is not here and never will be: `window.kepler.allocateBudget`
 * prices the tiles in the main process, because what a machine can decode is a
 * fact about the machine. This module decides only what the wall does with that
 * answer: how many columns, what each tile's own offset is, and which sentence a
 * demoted or refused tile is owed.
 */

export const MAX_TILES = 9;

/** Columns for a wall of this many tiles. One row until it stops fitting. */
export function columnsFor(count: number): number {
  if (count <= 1) {
    return 1;
  }
  if (count <= 4) {
    return 2;
  }
  return 3;
}

export function rowsFor(count: number): number {
  const columns = columnsFor(count);
  return Math.max(1, Math.ceil(Math.max(0, count) / columns));
}

/**
 * One frame period in milliseconds, from a stream's own rate. This is the
 * tolerance the wall is judged against: a tile inside one frame period of the
 * playhead is showing the right picture, and a tile past it is late.
 */
export function framePeriodMs(fps: number): number {
  return fps > 0 ? 1000 / fps : 1000 / 30;
}

export interface TileOffset {
  /** Signed milliseconds the shown frame is behind the playhead. Positive is late. */
  readonly offsetMs: number;
  /** True when the tile is showing a frame more than one frame period off. */
  readonly late: boolean;
}

/**
 * How many whole frames behind the playhead a tile is showing.
 *
 * Measured in frames and not in milliseconds, because a camera that presents ten
 * times a second is *always* showing a frame up to a hundred milliseconds old:
 * that is what ten frames a second means, not lateness.
 *
 * Counted by flooring, not rounding. A tile showing the newest frame available
 * is between nought and one period behind at every instant, and rounding turns
 * the top half of that interval into a whole frame of lateness that is not
 * there: a wall measured with rounding reads exactly one frame late on every
 * tile, uniformly, which is the metric's phase and not the decoder's behaviour.
 * Floored, a tile in sync reads nought and a tile showing the previous frame
 * reads one, which is the only distinction the wall needs.
 */
export function framesBehind(playheadSeconds: number, shownSeconds: number, fps: number): number {
  return Math.floor((playheadSeconds - shownSeconds) * fps + 1e-9);
}

export function classifyOffset(offsetMs: number, fps: number): TileOffset {
  const period = framePeriodMs(fps);
  return { offsetMs, late: Math.abs(offsetMs) >= period - 1e-6 };
}

/** `3.1 ms` or `124 ms`, in the units a person reads at a glance. */
export function formatOffset(offsetMs: number): string {
  const magnitude = Math.abs(offsetMs);
  const sign = offsetMs < 0 ? '-' : '';
  if (magnitude >= 100) {
    return `${sign}${Math.round(magnitude)} ms`;
  }
  return `${sign}${magnitude.toFixed(1)} ms`;
}

export interface OffsetSummary {
  readonly count: number;
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
}

export function summariseOffsets(samples: readonly number[]): OffsetSummary | null {
  if (samples.length === 0) {
    return null;
  }
  const sorted = [...samples].sort((a, b) => a - b);
  // Nearest rank, which is how a latency percentile is read: the 95th percentile
  // is the value with 95 percent of the samples at or below it, not an
  // interpolated number between two frames that never happened.
  const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ?? 0;
  return {
    count: sorted.length,
    p50: at(0.5),
    p95: at(0.95),
    max: sorted[sorted.length - 1] ?? 0,
  };
}

/**
 * The one thing the wall is allowed to say about a budget it did not compute:
 * the sentence the governor wrote, or nothing when nothing was demoted.
 */
export function demotionSentence(demoted: readonly { name: string; reason: string }[]): string | null {
  if (demoted.length === 0) {
    return null;
  }
  const [first] = demoted;
  if (!first) {
    return null;
  }
  if (demoted.length === 1) {
    return first.reason;
  }
  const rest = demoted.length - 1;
  return `${first.reason} and ${rest} more tile${rest === 1 ? '' : 's'} at a proxy`;
}
