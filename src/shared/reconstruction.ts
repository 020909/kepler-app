/**
 * The reconstruction, and the sentence that keeps it from being read as playback.
 *
 * Playback draws what a recording holds: its frames, its arms, its numbers, exactly as they were
 * written. A reconstruction is a *model* of the same episode — the pose is driven by the commanded
 * stream rather than by the recorded joints, and the model's own geometry says where the two stop
 * agreeing. Both are useful and they are not the same claim, so the difference is printed on the
 * surface rather than left to a legend, and the line names itself kinematic because that is the
 * whole of what it is: no dynamics, no contact, no slip, nothing a simulator would add.
 *
 * The arithmetic lives here rather than in the main process because the chain it walks is the arm
 * the window draws, and two implementations of one chain are two arms: the caller supplies the
 * model's joints and a function from a pose to that model's link frames, and this file supplies the
 * measurement, the divergence and the sentence. A pose the geometry cannot place is a refusal, not a
 * zero.
 */

/** One episode's streams, already read from disk, in the order the recording wrote them. */
export interface ReconstructionStreams {
  readonly fps: number;
  readonly timestamps: readonly number[];
  readonly actions: readonly (readonly number[])[];
  readonly states: readonly (readonly number[])[];
}

/** A moving joint of the model, as the chain declares it. */
export interface ReconstructionJoint {
  readonly name: string;
  readonly limit: { readonly lower: number; readonly upper: number } | null;
}

/** Where one link of the model sits for a pose, in the model's own frame, metres. */
export interface LinkPoint {
  readonly link: string;
  readonly at: readonly [number, number, number];
}

/** The model's link frames for one pose. The renderer's own chain function is the implementation. */
export type PoseFrames = (pose: readonly number[]) => readonly LinkPoint[];

export interface ReconstructionOptions {
  /** The arm's moving joints, in the order the streams write them. */
  readonly joints: readonly ReconstructionJoint[];
  readonly frames: PoseFrames;
  /** The separation that counts as divergence, metres. */
  readonly tolerance?: number;
}

export interface ReconstructionTick {
  readonly frame: number;
  /** Seconds from the recording's own clock, not from a wall. */
  readonly t: number;
  /** The worst link-frame separation between the commanded pose and the recorded one, metres. */
  readonly separation: number;
  /** The link that separation happens at. */
  readonly link: string;
  /** Mean absolute joint difference over the arm, degrees. */
  readonly jointError: number;
  /** The joint that difference is worst at, so a reader can name it. */
  readonly worst: { readonly joint: string; readonly degrees: number };
}

export interface Reconstruction {
  readonly kind: 'kinematic';
  readonly fps: number;
  readonly frames: number;
  readonly ticks: readonly ReconstructionTick[];
  /** The separation counted as divergence, metres. */
  readonly tolerance: number;
  /** The first tick the commanded pose takes a link frame past the tolerance, or null. */
  readonly diverged: ReconstructionTick | null;
  /** Mean of every tick's mean absolute joint difference, degrees — the sentence's second number. */
  readonly jointErrorPerTick: number;
  /** The widest separation anywhere in the episode, metres, and the tick it happens on. */
  readonly widest: ReconstructionTick;
  /** Frames whose commanded pose leaves a joint's declared limit, where the geometry is held. */
  readonly beyondLimits: number;
  /** Frames whose worst link separation is past the tolerance, counted rather than summarised. */
  readonly pastTolerance: number;
  readonly sentence: string;
  readonly note: string;
}

export interface ReconstructionView {
  readonly reconstruction: Reconstruction | null;
  readonly refusal: string | null;
}

export const DIVERGENCE_TOLERANCE = 0.005;
const DEGREES = 180 / Math.PI;
/**
 * Past this much separation, on the median frame, the two streams are not measuring the same joints
 * in the same units. A controller that is failing still commands something near the arm it holds;
 * a stream in degrees against one in radians is fifty-seven times away, and reporting that as a
 * divergence would be reporting a unit as a fact about a robot.
 */
const UNIT_MISMATCH_DEGREES = 45;

const round = (value: number, places: number): number => Number(value.toFixed(places));

function separationOf(commanded: readonly LinkPoint[], recorded: readonly LinkPoint[]): {
  separation: number;
  link: string;
} {
  let separation = 0;
  let link = '';
  const byLink = new Map(recorded.map((point) => [point.link, point.at]));
  for (const point of commanded) {
    const other = byLink.get(point.link);
    if (other === undefined) continue;
    const distance = Math.hypot(point.at[0] - other[0], point.at[1] - other[1], point.at[2] - other[2]);
    if (distance > separation) {
      separation = distance;
      link = point.link;
    }
  }
  return { separation, link };
}

function jointErrorOf(
  commanded: readonly number[],
  recorded: readonly number[],
  joints: readonly ReconstructionJoint[],
): { mean: number; worst: { joint: string; degrees: number } } {
  let total = 0;
  let counted = 0;
  let worst = { joint: joints[0]?.name ?? '', degrees: 0 };
  joints.forEach((joint, index) => {
    const a = commanded[index];
    const b = recorded[index];
    if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b)) return;
    const degrees = Math.abs(a - b) * DEGREES;
    total += degrees;
    counted += 1;
    if (degrees > worst.degrees) worst = { joint: joint.name, degrees };
  });
  return { mean: counted === 0 ? 0 : total / counted, worst };
}

function beyondLimitsAt(pose: readonly number[], joints: readonly ReconstructionJoint[]): boolean {
  return joints.some((joint, index) => {
    const value = pose[index];
    if (joint.limit === null || typeof value !== 'number' || !Number.isFinite(value)) return false;
    return value < joint.limit.lower - 1e-9 || value > joint.limit.upper + 1e-9;
  });
}

/** The median of a list of numbers, which is what a units check wants rather than a mean. */
function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2 : (sorted[middle] as number);
}

/** `0.8 degrees per tick`: one decimal, the same in every sentence, so two episodes compare. */
export function degreesPhrase(degrees: number): string {
  return `${degrees.toFixed(1)} degrees per tick`;
}

export function millimetres(metres: number): string {
  return `${(metres * 1000).toFixed(1)} mm`;
}

/**
 * The headline, magnitude first and the word kinematic in it.
 *
 * A divergence time on its own reads as alarming before anyone knows the separation was a lag of
 * degrees, and a reader who sees a time first assumes the model and the recording disagreed in kind.
 * So the widest separation leads, the frame it was first passed qualifies it, and `kinematic` is the
 * last thing on the line rather than only in the note below: a magnitude without that word is a
 * stronger claim than a replay of joint angles can support.
 */
export function reconstructionSentence(reconstruction: Reconstruction): string {
  const perTick = degreesPhrase(reconstruction.jointErrorPerTick);
  // A separation of zero has no link it happens at: the frames agree everywhere, so naming one of
  // them would say the model matched at that link and left the others unsaid.
  const widest =
    reconstruction.widest.link === ''
      ? `widest ${millimetres(reconstruction.widest.separation)}`
      : `widest ${millimetres(reconstruction.widest.separation)} at ${reconstruction.widest.link}`;
  const when =
    reconstruction.diverged === null
      ? `nothing past ${millimetres(reconstruction.tolerance)} in ${reconstruction.frames} frames`
      : `first past ${millimetres(reconstruction.tolerance)} at ${reconstruction.diverged.t.toFixed(2)}s`;
  return `${widest} \u00b7 ${when} \u00b7 ${perTick} \u00b7 kinematic reconstruction`;
}

function noteFor(reconstruction: Omit<Reconstruction, 'sentence' | 'note'>): string {
  const parts: string[] = [
    'the pose is the model\u2019s own joint tree driven by the commanded stream: kinematic only, no dynamics, no contact and no slip',
    `divergence is the first frame where a link frame of the model separates from the recorded arm by more than ${millimetres(reconstruction.tolerance)}`,
    'the per-tick number is the mean absolute difference between the commanded and the recorded joints, in degrees',
  ];
  parts.push(
    reconstruction.widest.link === ''
      ? `no frame separates at all: the commanded pose and the recorded pose place every link in the same spot`
      : `${reconstruction.pastTolerance} of the ${reconstruction.frames} frames sit past that separation, the widest at ${millimetres(reconstruction.widest.separation)} on ${reconstruction.widest.link}`,
  );
  if (reconstruction.beyondLimits > 0) {
    parts.push(
      `${reconstruction.beyondLimits} of those frames command a joint past the limit the model declares, where the geometry is held at the limit`,
    );
  }
  return parts.join('. ');
}

/**
 * Replay the commanded stream through the model and hold it against the recorded joints.
 *
 * Every way this can fail is a refusal with a sentence rather than a reconstruction with a number
 * quietly missing: streams of different lengths, a width the arm does not have, a single frame, and
 * two streams that cannot be the same joints in the same units.
 */
export function reconstruct(
  streams: ReconstructionStreams,
  options: ReconstructionOptions,
): ReconstructionView {
  const { joints, frames } = options;
  const tolerance = options.tolerance ?? DIVERGENCE_TOLERANCE;
  if (joints.length === 0) {
    return { reconstruction: null, refusal: 'this build carries no arm model, so the commanded stream has no geometry to replay' };
  }
  const lengths = [streams.timestamps.length, streams.actions.length, streams.states.length];
  if (lengths[0] !== lengths[1] || lengths[1] !== lengths[2]) {
    return {
      reconstruction: null,
      refusal: `the episode reads ${lengths[0]} timestamps, ${lengths[1]} actions and ${lengths[2]} states, so the three are not one stream and nothing is replayed`,
    };
  }
  const count = lengths[0] as number;
  if (count < 2) {
    return {
      reconstruction: null,
      refusal: `the episode holds ${count} frame${count === 1 ? '' : 's'} of timestamps, actions and states together, and a divergence needs at least two`,
    };
  }
  const widths = new Set<number>();
  for (let index = 0; index < count; index += 1) {
    widths.add((streams.actions[index] ?? []).length);
    widths.add((streams.states[index] ?? []).length);
  }
  if (widths.size > 1 || !widths.has(joints.length)) {
    const recorded = [...widths].sort((a, b) => a - b).join(' and ');
    return {
      reconstruction: null,
      refusal: `the streams record ${recorded} joints a frame and this build\u2019s arm has ${joints.length}, so the reconstruction would be an arm it is not`,
    };
  }

  const ticks: ReconstructionTick[] = [];
  let beyondLimits = 0;
  for (let index = 0; index < count; index += 1) {
    const commanded = streams.actions[index] ?? [];
    const recorded = streams.states[index] ?? [];
    const commandedPoints = frames(commanded);
    const recordedPoints = frames(recorded);
    if (commandedPoints.length === 0 || recordedPoints.length === 0) {
      return { reconstruction: null, refusal: 'the arm model places no link for this pose, so there is no geometry to compare' };
    }
    if (beyondLimitsAt(commanded, joints)) beyondLimits += 1;
    const { separation, link } = separationOf(commandedPoints, recordedPoints);
    const error = jointErrorOf(commanded, recorded, joints);
    const stamp = streams.timestamps[index];
    ticks.push({
      frame: index,
      t: typeof stamp === 'number' && Number.isFinite(stamp) ? stamp : index / (streams.fps > 0 ? streams.fps : 1),
      separation: round(separation, 6),
      link,
      jointError: round(error.mean, 3),
      worst: { joint: error.worst.joint, degrees: round(error.worst.degrees, 3) },
    });
  }

  const unitMismatch = median(ticks.map((tick) => tick.jointError));
  if (unitMismatch > UNIT_MISMATCH_DEGREES) {
    return {
      reconstruction: null,
      refusal: `the action stream and the recorded joints sit a median of ${unitMismatch.toFixed(1)} degrees apart, so they are not one set of joints in one set of units and no divergence is claimed`,
    };
  }

  const diverged = ticks.find((tick) => tick.separation > tolerance) ?? null;
  const widest = ticks.reduce((worst, tick) => (tick.separation > worst.separation ? tick : worst), ticks[0] as ReconstructionTick);
  const jointErrorPerTick = ticks.reduce((total, tick) => total + tick.jointError, 0) / ticks.length;
  const body: Omit<Reconstruction, 'sentence' | 'note'> = {
    kind: 'kinematic',
    fps: streams.fps,
    frames: count,
    ticks,
    tolerance,
    diverged,
    jointErrorPerTick: round(jointErrorPerTick, 3),
    widest,
    beyondLimits,
    pastTolerance: ticks.filter((tick) => tick.separation > tolerance).length,
  };
  const reconstruction: Reconstruction = {
    ...body,
    sentence: reconstructionSentence({ ...body, sentence: '', note: '' }),
    note: noteFor(body),
  };
  return { reconstruction, refusal: null };
}
