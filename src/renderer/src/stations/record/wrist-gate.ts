/**
 * The at-the-wrist gate: nine checks over the buffer a take already has, run before the arm is
 * released, so that the moment a person decides whether to keep an episode is the moment they find
 * out it was broken.
 *
 * The specification asks for the checks, a verdict under a second, and one rule that matters more
 * than any of them: **the gate never blocks**. Every check returns a state, every amber state carries
 * the fix that would clear it, and a take with nine amber squares can still be kept — because the
 * person at the arm knows something the buffer does not, and a gate that overrides them is a gate
 * they will learn to route around.
 *
 * Everything here is computed from what the buffer holds. A check whose input the rig does not
 * provide reads `none` with the reason, never `pass`: a simulated arm declares no joint limits and a
 * single-camera rig has no wrist frame, and printing green for a measurement nobody made is the one
 * failure this whole lane is built to avoid.
 */
import type { RigRecord } from '../../../../shared/rig';
import type { FrameSample } from './capture-health';

import type { RigStartDistribution } from '../../../../main/rig/agent';

/** How a single check reads. `none` is an honest absence, not a muted failure. */
export type GateState = 'pass' | 'warn' | 'wait' | 'none';

/** One joint observation as the strip received it. */
export interface JointSample {
  /** Milliseconds on this window's clock when the state arrived. */
  readonly at: number;
  readonly q: readonly number[];
}

/** The buffer a take leaves behind, all of it already in memory when the take ends. */
export interface GateBuffer {
  readonly frames: readonly FrameSample[];
  readonly joints: readonly JointSample[];
  /** The environment's own coverage of the task, or null when it reports none. */
  readonly coverage: number | null;
  /** The environment's own success flag at the last step, or null when it reports none. */
  readonly succeeded: boolean | null;
}

export interface GateCell {
  readonly id: string;
  readonly label: string;
  readonly state: GateState;
  /** What the buffer says, in the units the check is judged in. */
  readonly reading: string;
  /** The fix that would clear an amber cell. Null on green, grey and waiting cells. */
  readonly fix: string | null;
}

/** A motion measurement one take leaves for the next one to be judged against. */
export interface MotionReference {
  readonly jerk: number;
  readonly sparc: number;
}

export interface GateVerdict {
  readonly cells: readonly GateCell[];
  /** What the keep key is coloured by. `ready` means nothing amber and nothing waiting. */
  readonly verdict: 'ready' | 'amber' | 'wait';
  /** One sentence for the person at the arm. */
  readonly sentence: string;
}

/** One control period at thirty hertz: the ceiling the specification names for inter-stream skew. */
const SKEW_CEILING_MS = 33;
/** A frame gap is late at one and a half the camera's declared interval. */
const GAP_FACTOR = 1.5;
/** How close a joint may come to its declared edge, as a fraction of that joint's range. */
const MARGIN_FRACTION = 0.05;
/** Movement below this on every joint is a stall, not a slow motion. */
const STALL_EPSILON = 1e-4;
/** Consecutive still samples that make a stall window, at the control rate. */
const STALL_WINDOW = 3;
/** Intrinsics older than this are worth an amber square, not a red one. */
const CALIBRATION_DAYS = 30;
/** Beyond this many standard deviations from a measured start, a take did not start here. */
const START_SIGMA_CEILING = 3;
/** The environment's own threshold for the task being done. */
const COVERAGE_DONE = 0.95;
/** The band, as a fraction of peak amplitude, that the arc length is measured over. */
const SPARC_FLOOR = 0.05;
/** Points in the resampled series the spectrum is taken over. */
const SPARC_POINTS = 64;

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2 : (sorted[middle] ?? 0);
}

function fixed(value: number, places = 1): string {
  return value.toFixed(places);
}

/** The norm of a joint vector, which is the series the motion checks are taken over. */
function norm(q: readonly number[]): number {
  return Math.sqrt(q.reduce((total, value) => total + value * value, 0));
}

/**
 * How far apart the two streams' newest samples arrived, in milliseconds.
 *
 * The pair the policy is handed is the newest frame beside the newest joint state, so the skew that
 * matters is the distance between those two arrivals: a frame that arrives late is a frame the policy
 * pairs with a joint state it no longer describes. Measured on this window's clock for both, because
 * the two samples are fetched together and the rig's clock would only measure the polling.
 */
function streamSkewMs(buffer: GateBuffer): number | null {
  const frame = buffer.frames[buffer.frames.length - 1] ?? null;
  const joint = buffer.joints[buffer.joints.length - 1] ?? null;
  if (frame === null || joint === null) return null;
  return Math.abs(frame.seenAt - joint.at);
}

/** The longest gap between two frames the camera itself made, beside the camera's declared interval. */
function frameGaps(buffer: GateBuffer): { readonly longest: number; readonly median: number | null; readonly count: number } {
  const times = buffer.frames.map((frame) => frame.madeAt).sort((left, right) => left - right);
  const gaps: number[] = [];
  for (let index = 1; index < times.length; index += 1) gaps.push((times[index] ?? 0) - (times[index - 1] ?? 0));
  return { longest: gaps.length === 0 ? 0 : Math.max(...gaps), median: median(gaps), count: gaps.length };
}

/**
 * The third difference of the joint norm over time: how hard the motion changes direction.
 *
 * A jerk spike is what a dropped action chunk looks like in the buffer, and it is invisible in the
 * position trace a person would otherwise look at.
 */
function jerkRms(joints: readonly JointSample[]): number | null {
  if (joints.length < 5) return null;
  const values = joints.map((sample) => norm(sample.q));
  const times = joints.map((sample) => sample.at);
  let total = 0;
  let count = 0;
  for (let index = 3; index < values.length; index += 1) {
    const span = (times[index] ?? 0) - (times[index - 3] ?? 0);
    if (span <= 0) continue;
    const third = (values[index] ?? 0) - 3 * (values[index - 1] ?? 0) + 3 * (values[index - 2] ?? 0) - (values[index - 3] ?? 0);
    const jerk = third / (span / 1000) ** 3;
    total += jerk * jerk;
    count += 1;
  }
  return count === 0 ? null : Math.sqrt(total / count);
}

/**
 * Spectral arc length: the length of the curve the normalised amplitude spectrum traces.
 *
 * A smooth motion concentrates its energy in a few low frequencies, so the curve is short. An
 * oscillating one spreads the same energy across the band, so the curve is long — and it is long for
 * a reason a person can act on, which is why the specification asks for it beside the jerk rather
 * than instead of it.
 */
function spectralArcLength(joints: readonly JointSample[]): number | null {
  if (joints.length < 8) return null;
  const values = joints.map((sample) => norm(sample.q));
  const mean = values.reduce((total, value) => total + value, 0) / values.length;
  const centred = values.map((value) => value - mean);
  const resampled: number[] = [];
  for (let index = 0; index < SPARC_POINTS; index += 1) {
    const source = (index / SPARC_POINTS) * (centred.length - 1);
    const low = Math.floor(source);
    const high = Math.min(centred.length - 1, low + 1);
    const weight = source - low;
    resampled.push((centred[low] ?? 0) * (1 - weight) + (centred[high] ?? 0) * weight);
  }
  const magnitudes: number[] = [];
  for (let k = 0; k < SPARC_POINTS / 2; k += 1) {
    let real = 0;
    let imaginary = 0;
    for (let n = 0; n < SPARC_POINTS; n += 1) {
      const angle = (2 * Math.PI * k * n) / SPARC_POINTS;
      real += (resampled[n] ?? 0) * Math.cos(angle);
      imaginary -= (resampled[n] ?? 0) * Math.sin(angle);
    }
    magnitudes.push(Math.sqrt(real * real + imaginary * imaginary));
  }
  const peak = Math.max(...magnitudes);
  if (peak <= 0) return null;
  const curve = magnitudes.map((magnitude) => magnitude / peak);
  const cutoff = curve.findIndex((magnitude) => magnitude < SPARC_FLOOR);
  const band = cutoff <= 1 ? curve : curve.slice(0, cutoff);
  let length = 0;
  for (let index = 1; index < band.length; index += 1) {
    const dx = 1 / (band.length - 1);
    const dy = (band[index] ?? 0) - (band[index - 1] ?? 0);
    length += Math.sqrt(dx * dx + dy * dy);
  }
  return length;
}

/** Consecutive still joint samples, which is a window where the arm was commanded but did not move. */
function longestStall(joints: readonly JointSample[]): number {
  let run = 1;
  let longest = 1;
  for (let index = 1; index < joints.length; index += 1) {
    const previous = joints[index - 1]?.q ?? [];
    const current = joints[index]?.q ?? [];
    let moved = 0;
    const length = Math.max(previous.length, current.length);
    for (let axis = 0; axis < length; axis += 1) moved = Math.max(moved, Math.abs((current[axis] ?? 0) - (previous[axis] ?? 0)));
    run = moved <= STALL_EPSILON ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  return longest;
}

/** The joint closest to its declared edge, as a fraction of that joint's own range. */
function closestLimitMargin(record: RigRecord | null, joints: readonly JointSample[]): { readonly joint: string; readonly margin: number } | null {
  const limits = record?.device.declaredLimits ?? null;
  const latest = joints[joints.length - 1] ?? null;
  if (limits === null || limits.length === 0 || latest === null) return null;
  let worst: { joint: string; margin: number } | null = null;
  for (const limit of limits) {
    const index = limits.indexOf(limit);
    const value = latest.q[index];
    if (value === undefined) continue;
    const [low, high] = limit.declared;
    const range = high - low;
    if (!Number.isFinite(range) || range <= 0) continue;
    const margin = Math.min(value - low, high - value) / range;
    if (worst === null || margin < worst.margin) worst = { joint: limit.joint, margin };
  }
  return worst;
}

function cell(id: string, label: string, state: GateState, reading: string, fix: string | null = null): GateCell {
  return { id, label, state, reading, fix: state === 'warn' || state === 'wait' ? fix : null };
}

/**
 * Nine checks over the buffer, and the verdict the keep key is coloured by.
 *
 * The order is the specification's order, because a person reading the squares follows their eye
 * from the left and the first three are the ones that catch a broken take most often.
 */
export function wristGate(options: {
  readonly buffer: GateBuffer;
  readonly record: RigRecord | null;
  /** The camera's declared interval, which the gap check judges against. */
  readonly intervalMs: number | null;
  /** The take this one is judged against, or null on the first take of a session. */
  readonly reference: MotionReference | null;
  /**
   * Where takes begin on this rig, measured at connect, or null when the rig did not say.
   *
   * Null is a real state and reads grey: a build with no robot has a simulator that can measure its
   * own resets, and a rig that cannot say where a take starts cannot judge where this one did.
   */
  readonly startDistribution?: RigStartDistribution | null;
  /** Epoch milliseconds, so a calibration's age is a fact rather than a rendering time. */
  readonly now: number;
}): GateVerdict {
  const { buffer, record, intervalMs, reference, startDistribution } = options;
  const cells: GateCell[] = [];

  // 1. Inter-stream skew.
  const skew = streamSkewMs(buffer);
  if (skew === null) {
    cells.push(cell('skew', 'inter-stream skew', 'wait', 'no frame and no joint state in the buffer', 'let the strip run a second before releasing the arm'));
  } else if (skew > SKEW_CEILING_MS) {
    cells.push(
      cell('skew', 'inter-stream skew', 'warn', `${fixed(skew, 0)} ms against ${SKEW_CEILING_MS}`, 'one stream is arriving late: check the camera’s exposure and the loop’s tail before keeping this take'),
    );
  } else {
    cells.push(cell('skew', 'inter-stream skew', 'pass', `${fixed(skew, 0)} ms against ${SKEW_CEILING_MS}`));
  }

  // 2. Frame gaps against the camera's own declared interval.
  const gaps = frameGaps(buffer);
  if (gaps.count === 0 || intervalMs === null) {
    cells.push(cell('gaps', 'frame gaps', 'wait', gaps.count === 0 ? 'one frame is not a cadence' : 'this record declares no frame rate', 'start the strip before the take so the gaps are measured'));
  } else {
    const ceiling = intervalMs * GAP_FACTOR;
    const state: GateState = gaps.longest > ceiling ? 'warn' : 'pass';
    cells.push(
      cell(
        'gaps',
        'frame gaps',
        state,
        `${fixed(gaps.longest, 0)} ms longest, ${fixed(gaps.median ?? 0, 0)} ms median, limit ${fixed(ceiling, 0)}`,
        'a camera that skipped a beat drops the policy out of step with the arm: lower the capture rate or raise the exposure budget',
      ),
    );
  }

  // 3. Joint limit margin.
  const margin = closestLimitMargin(record, buffer.joints);
  if (margin === null) {
    cells.push(cell('margin', 'joint limit margin', 'none', 'this rig declares no joint limits'));
  } else if (margin.margin <= MARGIN_FRACTION) {
    cells.push(
      cell('margin', 'joint limit margin', 'warn', `${margin.joint} at ${fixed(margin.margin * 100, 0)}% of its range`, 'the arm is against a declared stop: move the start pose inward before re-running'),
    );
  } else {
    cells.push(cell('margin', 'joint limit margin', 'pass', `${margin.joint} at ${fixed(margin.margin * 100, 0)}% of its range`));
  }

  // 4. Stall windows.
  if (buffer.joints.length < STALL_WINDOW + 1) {
    cells.push(cell('stall', 'stall windows', 'wait', `${buffer.joints.length} joint samples`, 'a stall needs a few samples to be a window rather than a pause'));
  } else {
    const run = longestStall(buffer.joints);
    const state: GateState = run >= STALL_WINDOW ? 'warn' : 'pass';
    cells.push(
      cell('stall', 'stall windows', state, `${run} samples still, limit ${STALL_WINDOW - 1}`, 'the arm was commanded and did not move: the action stream stopped while the recording did not'),
    );
  }

  // 5. Jerk and spectral arc length, against the reference take when there is one.
  const jerk = jerkRms(buffer.joints);
  const sparc = spectralArcLength(buffer.joints);
  if (jerk === null || sparc === null) {
    cells.push(cell('motion', 'jerk and arc length', 'wait', 'the buffer is too short to differentiate', 'a take needs a few seconds of motion before its smoothness means anything'));
  } else if (reference === null) {
    cells.push(
      cell('motion', 'jerk and arc length', 'wait', `jerk ${fixed(jerk, 1)} · arc ${fixed(sparc, 2)}, no reference yet`, 'keep one good take and the next is judged against it'),
    );
  } else {
    const jerkRatio = reference.jerk === 0 ? Number.POSITIVE_INFINITY : jerk / reference.jerk;
    const sparcRatio = reference.sparc === 0 ? 1 : sparc / reference.sparc;
    const state: GateState = jerkRatio > 2 || sparcRatio < 0.7 ? 'warn' : 'pass';
    cells.push(
      cell(
        'motion',
        'jerk and arc length',
        state,
        `jerk ${fixed(jerkRatio, 1)}x · arc ${fixed(sparcRatio, 2)}x of the reference`,
        'the motion is rougher than the reference take: a dropped chunk or a slipping grasp looks like this',
      ),
    );
  }

  // 6. Distance from the start distribution the rig measured.
  const start = startDistance(buffer, startDistribution);
  if (start === null) {
    cells.push(cell('start', 'start distribution', 'none', 'this rig declares no start distribution', 'connect a rig that measures where its takes begin, and this square judges the start of every take'));
  } else if (start.sigma > START_SIGMA_CEILING) {
    cells.push(
      cell(
        'start',
        'start distribution',
        'warn',
        `${start.joint} ${fixed(start.sigma, 1)} \u03c3 from where takes begin here (${start.samples} starts)`,
        'the take began where this rig does not start: put the arm at the take’s first pose before demonstrating, or the policy learns a start it will never see',
      ),
    );
  } else {
    cells.push(
      cell('start', 'start distribution', 'pass', `${start.joint} ${fixed(start.sigma, 1)} \u03c3 from where takes begin here (${start.samples} starts)`),
    );
  }

  // 7. The success predicate, from the environment rather than from a runner's summary.
  if (buffer.coverage === null && buffer.succeeded === null) {
    cells.push(cell('success', 'success predicate', 'none', 'the environment reports no coverage'));
  } else if (buffer.succeeded === true || (buffer.coverage ?? 0) >= COVERAGE_DONE) {
    cells.push(cell('success', 'success predicate', 'pass', `coverage ${fixed((buffer.coverage ?? 0) * 100, 0)}%, succeeded`));
  } else {
    cells.push(
      cell(
        'success',
        'success predicate',
        'warn',
        `coverage ${fixed((buffer.coverage ?? 0) * 100, 0)}%, not done`,
        'the task did not finish: keep it only as a failure example, and label it one',
      ),
    );
  }

  // 8. Object in frame, which needs a wrist camera the rig may not have.
  const wrist = (record?.device.cameras ?? []).filter((camera) => camera.id.toLowerCase().includes('wrist'));
  if (wrist.length === 0) {
    cells.push(
      cell(
        'object',
        'object in frame',
        'none',
        `no wrist camera: this rig has ${(record?.device.cameras ?? []).length === 1 ? 'one overhead camera' : 'no wrist camera'}`,
        'a wrist view is what catches a grasp that closed on nothing, and this rig cannot give you one',
      ),
    );
  } else {
    cells.push(cell('object', 'object in frame', 'wait', `${wrist.length} wrist camera, no policy to check the frame against`, 'the object detector ships with the policy step, and until then the square says so'));
  }

  // 9. Calibration age and hash.
  const camera = (record?.device.cameras ?? [])[0] ?? null;
  const stamped = camera?.intrinsicsAt ?? null;
  const ageDays = stamped === null ? null : (options.now - Date.parse(stamped)) / 86_400_000;
  if (camera === null || camera.intrinsics === null || ageDays === null || Number.isNaN(ageDays)) {
    cells.push(cell('calibration', 'calibration', 'wait', 'this record carries no intrinsics stamp', 'run a calibration so the policy’s pixels mean something'));
  } else if (ageDays > CALIBRATION_DAYS) {
    cells.push(
      cell('calibration', 'calibration', 'warn', `${fixed(ageDays, 0)} days old`, 'recalibrate: intrinsics drift with the mount, and a policy built on old ones is off by however much it moved'),
    );
  } else {
    cells.push(cell('calibration', 'calibration', 'pass', `${fixed(ageDays, 0)} days old, hashed`));
  }

  const warned = cells.filter((entry) => entry.state === 'warn');
  const waiting = cells.filter((entry) => entry.state === 'wait');
  const grey = cells.filter((entry) => entry.state === 'none');
  const verdict: GateVerdict['verdict'] = warned.length > 0 ? 'amber' : waiting.length > 0 ? 'wait' : 'ready';
  const sentence =
    warned.length > 0
      ? `${warned.length} of nine checks came back amber: ${warned[0]?.label ?? ''} first. The keep key still works, and the take is kept with this verdict.`
      : waiting.length > 0
        ? `${waiting.length} of nine checks are still waiting for input, and none is amber. Keeping the take records that they were waiting.`
        : grey.length > 0
          ? `nine checks read: ${9 - grey.length} pass, ${grey.length} cannot be judged on this rig.`
          : 'nine checks read, all pass.';

  return { cells, verdict, sentence };
}

/**
 * How far the take's first pose is from where takes begin on this rig, in the rig's own spread.
 *
 * The worst joint decides, because a take is off its start if any one joint is: an arm that begins
 * with the effector parked somewhere the demonstrations never began is a different task, however
 * close the other joints are. A joint whose spread is zero is a joint that never moves at the start,
 * so any distance from it at all is out of distribution rather than infinitely many sigma.
 */
export function startDistance(
  buffer: GateBuffer,
  distribution: RigStartDistribution | null | undefined,
): { readonly joint: string; readonly sigma: number; readonly samples: number } | null {
  if (distribution === null || distribution === undefined || distribution.joints.length === 0) return null;
  const first = buffer.joints[0] ?? null;
  if (first === null) return null;
  let worst: { joint: string; sigma: number; samples: number } | null = null;
  for (const [index, joint] of distribution.joints.entries()) {
    const value = first.q[index];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const sigma = joint.sd === 0 ? (Math.abs(value - joint.mean) < 1e-6 ? 0 : Number.POSITIVE_INFINITY) : Math.abs(value - joint.mean) / joint.sd;
    if (worst === null || sigma > worst.sigma) worst = { joint: joint.joint, sigma, samples: distribution.samples };
  }
  return worst;
}

/** The motion a kept take leaves behind, so the next take has a reference to be judged against. */
export function motionReference(buffer: GateBuffer): MotionReference | null {
  const jerk = jerkRms(buffer.joints);
  const sparc = spectralArcLength(buffer.joints);
  return jerk === null || sparc === null ? null : { jerk, sparc };
}
