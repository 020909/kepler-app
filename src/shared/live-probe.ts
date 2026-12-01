/** One event read from a live source during a bounded probe. */
export interface LiveProbeEvent {
  /** The source's own clock, in milliseconds. */
  readonly at: number;
  /** A sentence when the event itself is an error, or null. */
  readonly error: string | null;
  /** Whether the source says it was calibrated at this event, or null when it does not say. */
  readonly calibrated: boolean | null;
}

/** The measurement of one foreground, bounded live probe. */
export interface LiveProbeResult {
  /** The result format. */
  readonly version: 1;
  /** The project the probe belongs to. */
  readonly root: string;
  /** When it started, ISO form. */
  readonly startedAt: string;
  /** When it stopped, ISO form. */
  readonly finishedAt: string;
  /** Events measured. */
  readonly events: number;
  /** Events with an error sentence. */
  readonly errors: number;
  /** Errors divided by events, or zero when no event arrived. */
  readonly errorRate: number;
  /** Milliseconds from start to the first event, or null when none arrived. */
  readonly startupMs: number | null;
  /** Milliseconds from the stop request to the source's close, or null when it never closed. */
  readonly shutdownMs: number | null;
  /** Whether calibration was available. */
  readonly calibration: 'available' | 'unavailable' | 'unknown';
  /** True when a caller's signal stopped it before N events. */
  readonly cancelled: boolean;
  /** True when the probe's own timeout stopped it. */
  readonly timedOut: boolean;
}

/** What the panel is allowed to show: status and one sentence, not the measurements. */
export interface LiveProbeStatusView {
  /** `none` before any probe, `ok` for a clean recent one, `degraded` for errors or a timeout, `stale` when the cache is old. */
  readonly state: 'none' | 'ok' | 'degraded' | 'stale';
  /** The sentence a person reads. */
  readonly sentence: string;
  /** When the cached probe finished, or null. */
  readonly checkedAt: string | null;
}
