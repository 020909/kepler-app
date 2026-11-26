/**
 * Lanes (spec 2.9 and 2.13): the run's metrics and the machine's own numbers on one shared x axis,
 * drawn as the samples that exist and nothing between them.
 *
 * Two arguments live here and they are the whole module.
 *
 * The first is 2.9's: a tracker plots what it was given, and the number that explains a slowdown —
 * how busy the box was while the step took longer — has to be sampled by whoever owns the box. A
 * B200 deployment in September 2026 ran with its GPU idle thirty per cent of the time and no metric
 * said so. So the machine's lanes sit on the same axis as the loss, and when a step time rises while
 * utilisation falls the row says `host bound, kernel launch` rather than leaving a person to notice
 * a shape.
 *
 * The second is 2.13's: **a curve drawn between two samples tells the eye a joint moved smoothly
 * between two readings it never had.** So a lane holds its real samples at their true timestamps,
 * paints each as a two pixel mark, and at a playhead shows the nearest sample as a hollow marker
 * with the distance it had to travel to reach it. Past one and a half frame periods the lane dims
 * and reads an em dash, because the honest answer to "what was the value here" is that nothing was
 * recorded here.
 */

/** One reading, at the time it was taken. */
export interface LaneSample {
  /** Milliseconds since the run's own zero. */
  readonly t: number;
  readonly value: number;
}

/** A lane is one signal, its samples, and where it sits relative to the shared axis. */
export interface Lane {
  /** Stable id: `loss`, `step_s`, `gpu_util`, `dataloader_wait`, `wrist_j1`. */
  readonly id: string;
  readonly label: string;
  /** `loss` above the fold, the machine's own numbers below it (2.9). */
  readonly row: 'above' | 'below';
  readonly unit: string;
  readonly samples: readonly LaneSample[];
}

/** How a lane's numbers are read at a moment the lane has no sample of its own. */
export interface LaneReading {
  /** The nearest sample's value, or null when nothing is near enough to claim. */
  readonly value: number | null;
  /** How far the nearest sample was, in milliseconds. Null when the lane holds nothing. */
  readonly distanceMs: number | null;
  /** True when the nearest sample is far enough that the value is a reference, not a reading. */
  readonly hollow: boolean;
}

/** One and a half frame periods at the dataset's own rate: past this, the lane dims (2.13). */
export const DASH_PERIODS = 1.5;

function sorted(lane: Lane): readonly LaneSample[] {
  return [...lane.samples].sort((left, right) => left.t - right.t);
}

/**
 * What a lane can honestly say at `t`.
 *
 * The nearest sample is reported with its own distance, which is the number a person needs to judge
 * whether the reading describes the moment they are looking at.
 */
export function readAt(lane: Lane, t: number, periodMs: number): LaneReading {
  const samples = sorted(lane);
  if (samples.length === 0) return { value: null, distanceMs: null, hollow: true };
  let best = samples[0]!;
  for (const sample of samples) {
    if (Math.abs(sample.t - t) < Math.abs(best.t - t)) best = sample;
  }
  const distanceMs = Math.abs(best.t - t);
  const hollow = distanceMs > periodMs * DASH_PERIODS;
  return { value: hollow ? null : best.value, distanceMs, hollow };
}

/** What a lane's cell prints at a moment: the number, or an em dash when it has nothing to claim. */
export function laneText(lane: Lane, t: number, periodMs: number): string {
  const reading = readAt(lane, t, periodMs);
  if (reading.value === null) return '\u2014';
  const decimals = Math.abs(reading.value) >= 100 ? 0 : Math.abs(reading.value) >= 10 ? 1 : 2;
  return reading.value.toFixed(decimals);
}

/** The shared domain every lane is drawn in, so two lanes cannot disagree about where time is. */
export interface LaneWindow {
  readonly from: number;
  readonly to: number;
}

export function windowOf(lanes: readonly Lane[]): LaneWindow {
  let from = Number.POSITIVE_INFINITY;
  let to = Number.NEGATIVE_INFINITY;
  for (const lane of lanes) {
    for (const sample of lane.samples) {
      if (sample.t < from) from = sample.t;
      if (sample.t > to) to = sample.t;
    }
  }
  return Number.isFinite(from) && Number.isFinite(to) ? { from, to } : { from: 0, to: 0 };
}

/** A sample's x within the window, as 0 to 1, or null when the window has no width. */
export function placeAt(window: LaneWindow, t: number): number | null {
  const width = window.to - window.from;
  return width <= 0 ? null : (t - window.from) / width;
}

/**
 * The 2.9 reading: is the model slow, or is the machine that is running it slow?
 *
 * A step time rising while utilisation falls is the signature of a run waiting on something other
 * than its accelerator, and the sentence names the two mechanisms it is usually one of. Nothing is
 * claimed from a handful of samples: five of each are the floor, because two points make any line.
 */
/**
 * One read of a run's lanes: the signals, the window the run occupies, what the two together say,
 * and why there is nothing when there is nothing.
 */
export interface LaneReport {
  readonly attemptRoot: string;
  readonly lanes: readonly Lane[];
  readonly verdict: LaneVerdict;
  /** The window the run itself occupies, in milliseconds since its first step. */
  readonly window: LaneWindow;
  /** Why there are no lanes, when there are none. Null when a run was read. */
  readonly absence: string | null;
  readonly elapsedMs: number;
}

export interface LaneVerdict {
  readonly state: 'quiet' | 'host-bound' | 'accelerator-bound' | 'unclear';
  /** The row's own explanation, in the words the spec prints beside an amber row. */
  readonly sentence: string;
}

const FLOOR = 5;

function trend(samples: readonly LaneSample[]): number | null {
  if (samples.length < FLOOR) return null;
  const recent = [...samples].sort((left, right) => left.t - right.t).slice(-FLOOR);
  const first = recent[0]!;
  const last = recent[recent.length - 1]!;
  const span = last.t - first.t;
  if (span <= 0) return null;
  return (last.value - first.value) / span;
}

export function laneVerdict(lanes: readonly Lane[]): LaneVerdict {
  const stepTime = lanes.find((lane) => lane.id === 'step_s');
  /**
   * The side of the comparison the machine answers from: the accelerator when the box has one, the
   * host when it does not, and the dataloader's own wait when neither recorded enough to read — a
   * run waiting on its loader is host bound whatever the GPU is doing, and a laptop with no
   * accelerator still deserves the sentence when its loader is the bottleneck.
   */
  const candidates = ['gpu_util', 'host_cpu', 'dataloader_wait']
    .map((id) => lanes.find((lane) => lane.id === id))
    .filter((lane): lane is Lane => lane !== undefined);
  const utilisation = candidates.find((lane) => lane.samples.length >= FLOOR);
  if (stepTime === undefined || utilisation === undefined) {
    return {
      state: 'unclear',
      sentence:
        candidates.length === 0
          ? 'no step time and utilisation share this axis, so nothing here says which side is slow'
          : `fewer than ${FLOOR} samples of ${stepTime?.id ?? 'step_s'} and ${candidates.map((lane) => lane.id).join(' or ')}, so the shape is not there to read yet`,
    };
  }
  const stepTrend = trend(stepTime.samples);
  const useTrend = trend(utilisation.samples);
  if (stepTrend === null || useTrend === null) {
    return {
      state: 'unclear',
      sentence: `fewer than ${FLOOR} samples of ${stepTime.id} and ${utilisation.id}, so the shape is not there to read yet`,
    };
  }
  if (stepTrend > 0 && useTrend < 0) {
    return { state: 'host-bound', sentence: 'host bound, kernel launch' };
  }
  if (stepTrend > 0 && utilisation.id === 'dataloader_wait' && useTrend > 0) {
    // The loader's wait growing with the step time is the same fact in another place: the box is
    // feeding the model slower than the model can eat, whatever the accelerator is doing.
    return { state: 'host-bound', sentence: 'host bound, the loader is the bottleneck' };
  }
  if (stepTrend > 0 && useTrend >= 0) {
    return {
      state: 'accelerator-bound',
      sentence: `${utilisation.label} holds while the step takes longer, so the work grew rather than the box starving`,
    };
  }
  return { state: 'quiet', sentence: `${stepTime.label} is not rising over the last ${FLOOR} samples` };
}

/** The lanes the row that explains itself is about: the ones the verdict read. */
export function judgedLanes(lanes: readonly Lane[]): readonly string[] {
  const ids = ['step_s', 'gpu_util', 'host_cpu', 'dataloader_wait'];
  return lanes.filter((lane) => ids.includes(lane.id)).map((lane) => lane.id);
}
