/**
 * The episode-local clock (B7).
 *
 * A LeRobot v3 camera file holds every episode of a chunk, so a video element's own duration is the
 * file's (42:45 for PushT), not the episode's (18 s). The player has one honest clock: the span the
 * episode metadata declares. This module is the arithmetic of that clock, kept pure so a component
 * test can pin the label, the clamp and the fraction without a video decoder.
 *
 * A missing or impossible span has no duration: the clock is zero, its label is `00:00`, and it says
 * it clamped so a caller never reads a made-up length as measured.
 */

export interface EpisodeClock {
  /** The span's length in seconds, 0 when there is no usable span. */
  readonly duration: number;
  /** The span's start in file time. */
  readonly start: number;
  /** The span's end in file time. */
  readonly end: number;
  /** The current position in file time, clamped to the span. */
  readonly at: number;
  /** Where `at` sits in the span, 0 to 1. */
  readonly fraction: number;
  /** The span's length as `mm:ss`, or `h:mm:ss` past an hour. */
  readonly label: string;
  /** True when the requested position was outside the span or there was no span at all. */
  readonly clamped: boolean;
}

const ZERO: EpisodeClock = { duration: 0, start: 0, end: 0, at: 0, fraction: 0, label: '00:00', clamped: true };

/** `mm:ss`, or `h:mm:ss` past an hour; whole seconds, so the label never drifts by rounding frames. */
export function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '00:00';
  const whole = Math.round(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = whole % 60;
  const two = (value: number): string => String(value).padStart(2, '0');
  return hours > 0 ? `${String(hours)}:${two(minutes)}:${two(rest)}` : `${two(minutes)}:${two(rest)}`;
}

/**
 * The clock of one episode span. `fromSeconds`/`toSeconds` are the span in the file's own time;
 * `currentSeconds` is the position to show, in that same time. A null or reversed span is zero.
 */
export function episodeClock(fromSeconds: number | null, toSeconds: number | null, currentSeconds: number): EpisodeClock {
  if (
    fromSeconds === null ||
    toSeconds === null ||
    !Number.isFinite(fromSeconds) ||
    !Number.isFinite(toSeconds) ||
    !Number.isFinite(currentSeconds) ||
    toSeconds <= fromSeconds
  ) {
    return ZERO;
  }
  const start = fromSeconds;
  const end = toSeconds;
  const duration = end - start;
  const at = Math.min(end, Math.max(start, currentSeconds));
  return {
    duration,
    start,
    end,
    at,
    fraction: duration > 0 ? (at - start) / duration : 0,
    label: formatClock(duration),
    clamped: currentSeconds < start || currentSeconds > end,
  };
}

/** The frame index a position names, clamped to the episode's own frames. Null without a frame range. */
export function episodeFrame(atSeconds: number, fps: number, frames: number): number | null {
  if (!Number.isFinite(fps) || fps <= 0 || !Number.isFinite(frames) || frames <= 0) return null;
  return Math.min(frames - 1, Math.max(0, Math.round(atSeconds * fps)));
}
