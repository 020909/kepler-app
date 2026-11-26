/**
 * The capture strip's health, computed from what arrived rather than described.
 *
 * The specification asks a badge per camera for dropped frames, buffer depth, measured skew and USB
 * bandwidth. Three of those are counts and one is a sentence that must be able to say *none*: a
 * simulated camera has no bus, and a badge that printed `0 MB/s` for a camera fed by a process would
 * be inventing a measurement. So every badge is built here from the samples the strip actually holds,
 * and the badging rule is the same for one camera as for three.
 */

/** One frame as the strip received it: when the rig made it, and when the window saw it. */
export interface FrameSample {
  /** The rig's own index for the frame, which is how a dropped frame is counted. */
  readonly index: number;
  /** Milliseconds on the rig's clock when the frame was made. */
  readonly madeAt: number;
  /** Milliseconds on this window's clock when it arrived. */
  readonly seenAt: number;
  readonly path: string;
}

export interface StripHealth {
  /** Frames the rig says it wrote, which is the number the badge counts against. */
  readonly produced: number;
  /** Frames the ring discarded before anything read them. */
  readonly dropped: number;
  /** How many the ring holds: the buffer's depth as the rig was configured, not a guess. */
  readonly bufferDepth: number;
  /** Arrival rate measured over the samples the strip holds, or null with fewer than two. */
  readonly cadenceHz: number | null;
  /**
   * How far behind the row clock a frame arrives, in milliseconds.
   *
   * Measured as the gap between two consecutive arrivals, not against a wall clock in another
   * process: two clocks in two processes disagree by however much their start times differ, and a
   * skew computed that way would read the process start as a camera problem.
   */
  readonly skewMs: number | null;
  /** `the simulated camera has no bus` when there is no bus, never a zero. */
  readonly busReading: string;
  /** The one line the badge prints. */
  readonly badge: string;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2 : (sorted[middle] ?? 0);
}

/**
 * The badge for one camera.
 *
 * `measuredFps` is the rate the rig declared for this camera and is only used to say whether the
 * arrivals are keeping up with it; the cadence printed is the measured one, because a camera that is
 * declared at ten hertz and arriving at four is the finding, not the declaration.
 */
export function stripHealth(options: {
  readonly samples: readonly FrameSample[];
  readonly produced: number;
  readonly dropped: number;
  readonly bufferDepth: number;
  readonly measuredFps: number | null;
  readonly simulation: boolean;
}): StripHealth {
  const gaps: number[] = [];
  for (let at = 1; at < options.samples.length; at += 1) {
    const previous = options.samples[at - 1];
    const current = options.samples[at];
    if (previous === undefined || current === undefined) continue;
    gaps.push(current.seenAt - previous.seenAt);
  }
  const typicalGap = median(gaps);
  const cadenceHz = typicalGap === null || typicalGap <= 0 ? null : 1000 / typicalGap;
  // The skew is how much later than the typical arrival one frame came: a single late frame is the
  // thing a person acts on, and a mean would hide it.
  const skewMs = gaps.length === 0 || typicalGap === null ? null : Math.max(0, Math.max(...gaps) - typicalGap);

  const busReading = options.simulation
    ? 'no bus: the frames come from a process, not from a camera on a port'
    : 'usb bandwidth is not read on this rig yet';

  const parts = [
    `${options.dropped} dropped`,
    `buffer ${options.bufferDepth}`,
    skewMs === null ? 'skew not measured' : `skew ${skewMs.toFixed(0)} ms`,
    cadenceHz === null
      ? 'cadence not measured'
      : `${cadenceHz.toFixed(1)} Hz${options.measuredFps === null ? '' : ` of ${options.measuredFps.toFixed(0)}`}`,
  ];
  return {
    produced: options.produced,
    dropped: options.dropped,
    bufferDepth: options.bufferDepth,
    cadenceHz,
    skewMs,
    busReading,
    badge: parts.join(' \u00b7 '),
  };
}

/** `1 camera on this rig · the strip shows what the rig has, and a rig with three shows three`. */
export function cameraCountLine(cameras: number): string {
  const plural = cameras === 1 ? 'camera' : 'cameras';
  if (cameras >= 3) return `${cameras} ${plural} live · ${cameras} tiles at usable size`;
  return `${cameras} ${plural} on this rig · the strip shows what the rig has, and a rig with three shows three`;
}

/** What the policy actually receives, said in the inset's own line rather than implied. */
export function policyInsetLine(options: {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly sourceWidth: number;
}): string {
  const decimation = options.width > 0 && options.sourceWidth > 0 ? options.sourceWidth / options.width : null;
  const from =
    decimation === null || Math.abs(decimation - 1) < 0.01
      ? 'at the camera’s own size'
      : `decimated ${decimation.toFixed(0)}x from the ${options.sourceWidth} px render`;
  return `policy sees this · ${options.width}x${options.height} at ${options.fps} Hz, ${from}`;
}
