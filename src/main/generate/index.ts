/**
 * Two hundred demonstrations of a task nobody has data for.
 *
 * The plan's central reframing is that the simulator's first job is not evaluation, it is data
 * generation: a scripted motion plan in a scene produces labelled demonstrations in minutes, with
 * no robot, no GPU and no budget. This is the scripted plan.
 *
 * What it produces, and what it says about itself:
 *
 * - **A sampled scene per episode.** The object and the goal are drawn from declared ranges by a
 *   Latin hypercube, so 200 episodes cover every tenth of every axis twenty times rather than
 *   clumping the way a uniform draw does. The ranges are declared in the report before the numbers
 *   that came out of them.
 * - **A joint-space spline through six poses the arm can actually hold.** Every pose is solved by
 *   `solveToolPose`, and a sample whose pose misses by more than five millimetres or twelve degrees
 *   is refused and drawn again — a demonstration of a reach the arm does not have is a
 *   demonstration of nothing.
 * - **A kinematic carry, stated as one.** The cup is attached to the tool from the grasp frame to
 *   the release frame. There is no contact, no slip and no dynamics in this generator; the dataset
 *   says so in its own provenance rather than leaving a reader to infer physics from a smooth
 *   curve. Dynamics is what MuJoCo is for, and it is the next step rather than this one.
 * - **The scene's own success predicate**, computed from the final cup pose and the drawer's joint,
 *   never from a threshold invented after looking at the labels.
 */
import { clampPose, toolPoint } from '../../renderer/src/stations/spatial/kinematics.ts';
import { SO101_EMBODIMENT } from '../../shared/embodiment/so101.ts';
import type { DatasetEpisodeRows } from '../../shared/lerobot.ts';
import type { ScenePlan, Triple } from '../../shared/scene.ts';
import { fitWarnings, resolveAssumptions } from '../../shared/scene.ts';
import { interiorInWorld, resolvedBodies, sceneSuccess } from '../../shared/scene-compile.ts';
import { solveToolPose, toolAxis, type ToolSolution } from './ik.ts';

/** The frame rate the generator writes at. A demonstration of a desk arm at 30 Hz is a real one. */
export const DEMO_FPS = 30;

/** How many frames one episode is. Four seconds: reach, grasp, lift, carry, place, release. */
export const DEMO_FRAMES = 120;

/** The jaw's fully open angle, read from the embodiment's action channel rather than the table. */
export const SO101_GRIPPER_OPEN =
  SO101_EMBODIMENT.actionSpace.channels.find((channel) => channel.joint === 'gripper')?.bounds?.high ?? 1.7;

/** The controller's name, written onto the record so a trajectory can be traced to its author. */
export const CONTROLLER = 'pick-place/1';

/** The generator's own identity, separate from the controller that produced the motion. */
export const GENERATOR = 'kepler/demonstrate';

/** How far a solved pose may miss before the sample is refused. */
export const REACH_POSITION_M = 0.005;
export const REACH_AXIS_RAD = 0.12;

/** The direction a top-down grasp points the jaw. */
const APPROACH: Triple = [0, 0, -1];

/** One declared axis of the demonstration distribution. */
export interface VariationAxis {
  readonly name: string;
  readonly unit: 'm' | 'rad' | 'stratum' | 'friction' | 'scale' | 'N m/rad';
  readonly low: number;
  readonly high: number;
}

/** Every axis the generator samples, declared before anything is drawn from it. */
export interface VariationDeclaration {
  readonly cupX: VariationAxis;
  readonly cupY: VariationAxis;
  readonly drawerOpen: VariationAxis;
  /** Five joint angles around a ready pose, each its own axis inside one box. */
  readonly start: readonly VariationAxis[];
  /** Where in the container the cup is released, in metres either side of the centre. */
  readonly placeOffsetM: number;
  /** How many tenths of each continuous axis the draw is stratified into. */
  readonly strata: number;
}

export const VARIATION: VariationDeclaration = {
  cupX: { name: 'cup x', unit: 'm', low: 0.19, high: 0.245 },
  cupY: { name: 'cup y', unit: 'm', low: -0.12, high: -0.06 },
  drawerOpen: { name: 'drawer slide', unit: 'm', low: 0.0, high: 0.08 },
  start: [
    { name: 'start shoulder pan', unit: 'rad', low: -1.1, high: -0.7 },
    { name: 'start shoulder lift', unit: 'rad', low: -0.9, high: -0.5 },
    { name: 'start elbow flex', unit: 'rad', low: 0.85, high: 1.15 },
    { name: 'start wrist flex', unit: 'rad', low: -0.6, high: -0.2 },
    { name: 'start wrist roll', unit: 'rad', low: -1.75, high: -1.3 },
  ],
  placeOffsetM: 0.02,
  strata: 10,
};

/** One episode, as it comes out of the generator and before it is a parquet row. */
export interface GeneratedEpisode {
  readonly index: number;
  readonly seed: number;
  readonly start: readonly number[];
  readonly cupStart: Triple;
  readonly drawerOpen: number;
  readonly frames: readonly {
    readonly timestamp: number;
    readonly state: readonly number[];
    readonly action: readonly number[];
    readonly cup: Triple;
    readonly drawer: number;
    readonly success: boolean;
  }[];
  readonly success: boolean;
  /** The worst target miss in this episode, so the report can print the margin it drew at. */
  readonly reach: { readonly worstPositionM: number; readonly worstAxisRad: number };
}

/** What the episodes covered, measured from the episodes rather than from the declaration. */
export interface Coverage {
  readonly axis: VariationAxis;
  readonly observedLow: number;
  readonly observedHigh: number;
  readonly strataHit: number;
  readonly strata: number;
}

export interface GenerationReport {
  readonly episodes: readonly GeneratedEpisode[];
  readonly seed: number;
  readonly coverage: readonly Coverage[];
  readonly refused: number;
  readonly assumed: ReturnType<typeof resolveAssumptions>;
  readonly warnings: readonly string[];
  readonly success: { readonly succeeded: number; readonly total: number };
  readonly reach: { readonly worstPositionM: number; readonly worstAxisRad: number };
}

/** A seeded generator with no dependency and no global state: the same seed is the same run. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** A Latin hypercube over `count` axes and `episodes` rows: every tenth hit `episodes / strata` times. */
function latinHypercube(random: () => number, axes: number, rows: number, strata: number): number[][] {
  const grid: number[][] = Array.from({ length: rows }, () => new Array<number>(axes).fill(0));
  for (let axis = 0; axis < axes; axis += 1) {
    const order = Array.from({ length: strata }, (_, index) => index);
    for (let block = 0; block < Math.ceil(rows / strata); block += 1) {
      for (let index = order.length - 1; index > 0; index -= 1) {
        const swap = Math.floor(random() * (index + 1));
        [order[index], order[swap]] = [order[swap] as number, order[index] as number];
      }
      for (let step = 0; step < strata; step += 1) {
        const row = block * strata + step;
        if (row >= rows) break;
        (grid[row] as number[])[axis] = ((order[step] as number) + random()) / strata;
      }
    }
  }
  return grid;
}

function mix(low: number, high: number, unit: number): number {
  return low + (high - low) * unit;
}

function smoothstep(value: number): number {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

/**
 * One phase of the scripted motion: a **tool position**, not a joint pose.
 *
 * The plan used to interpolate joint angles between two solved poses, and that is not the same
 * motion. Two postures can put the tool on the same vertical line and still carry it between them
 * on an arc: measured on the descent onto the cup, the tool bowed 18 mm sideways and came down on
 * the cup's rim instead of around it, so the fingers pushed the cup off its pose before closing.
 * A phase is therefore two Cartesian waypoints and the two tool axes to hold between them, and the
 * arm is solved frame by frame along the line.
 */
interface Phase {
  readonly from: Triple;
  readonly to: Triple;
  readonly fromAxis: Triple;
  readonly toAxis: Triple;
  readonly startFrame: number;
  readonly endFrame: number;
  readonly fromGripper: number;
  readonly toGripper: number;
}

/** The joint-space segment the kinematic plan still interpolates, exactly as it always has. */
interface JointPhase {
  readonly from: readonly number[];
  readonly to: readonly number[];
  readonly startFrame: number;
  readonly endFrame: number;
  readonly fromGripper: number;
  readonly toGripper: number;
}

function poseAt(phase: JointPhase, frame: number): number[] {
  const span = Math.max(1, phase.endFrame - phase.startFrame);
  const t = smoothstep((frame - phase.startFrame) / span);
  const pose: number[] = [];
  for (let joint = 0; joint < phase.from.length; joint += 1) {
    const low = phase.from[joint] ?? 0;
    pose.push(low + ((phase.to[joint] ?? 0) - low) * t);
  }
  return clampPose(pose);
}

/** How many frames one inverse-kinematics key covers on the straight path. */
const CARTESIAN_STRIDE = 4;

/** A unit vector, or the zero vector when there is no direction in the input. */
function unit(v: Triple): Triple {
  const length = Math.hypot(v[0], v[1], v[2]);
  return length < 1e-9 ? [0, 0, 0] : [v[0] / length, v[1] / length, v[2] / length];
}

/** Where on the segment the frame is, and the way the tool points there. */
function segmentAt(phase: Phase, frame: number): { position: Triple; axis: Triple } {
  const span = Math.max(1, phase.endFrame - phase.startFrame);
  const t = smoothstep((frame - phase.startFrame) / span);
  const mix = (from: Triple, to: Triple): Triple => [
    from[0] + (to[0] - from[0]) * t,
    from[1] + (to[1] - from[1]) * t,
    from[2] + (to[2] - from[2]) * t,
  ];
  return { position: mix(phase.from, phase.to), axis: unit(mix(phase.fromAxis, phase.toAxis)) };
}

function gripperAt(
  phase: { readonly startFrame: number; readonly endFrame: number; readonly fromGripper: number; readonly toGripper: number },
  frame: number,
): number {
  const span = Math.max(1, phase.endFrame - phase.startFrame);
  const t = smoothstep((frame - phase.startFrame) / span);
  return phase.fromGripper + (phase.toGripper - phase.fromGripper) * t;
}

interface Targets {
  readonly aboveCup: Triple;
  readonly grasp: Triple;
  readonly lift: Triple;
  readonly abovePlace: Triple;
  readonly place: Triple;
  readonly retreat: Triple;
  readonly interiorCentre: Triple;
  readonly interiorHalf: Triple;
}

/**
 * The six poses the scripted plan goes through, solved from one seed so the arm takes one path.
 *
 * The plan is the research's own: reach, approach, grasp, lift, transport, place. The first solve
 * starts from the episode's own ready pose, and every later one starts from the previous solution,
 * which is what keeps the arm in one branch of its own kinematics instead of teleporting between
 * two poses that reach the same point.
 */
type SixPoses = readonly [number[], number[], number[], number[], number[], number[]];

function solveTargets(
  targets: Targets,
  start: readonly number[],
): { poses: SixPoses; worst: { worstPositionM: number; worstAxisRad: number } } | null {
  const order: Triple[] = [targets.aboveCup, targets.grasp, targets.lift, targets.abovePlace, targets.place, targets.retreat];
  const poses: number[][] = [];
  let seed: readonly number[] = start;
  let worstPositionM = 0;
  let worstAxisRad = 0;
  for (const target of order) {
    const solution: ToolSolution = solveToolPose({ position: target, axis: APPROACH }, seed);
    if (solution.positionErrorM > REACH_POSITION_M || solution.axisErrorRad > REACH_AXIS_RAD) {
      return null;
    }
    worstPositionM = Math.max(worstPositionM, solution.positionErrorM);
    worstAxisRad = Math.max(worstAxisRad, solution.axisErrorRad);
    const pose = [...solution.pose];
    poses.push(pose);
    seed = pose;
  }
  if (poses.length !== 6) return null;
  return { poses: poses as unknown as SixPoses, worst: { worstPositionM, worstAxisRad } };
}

/** Where the drawer's open inside will be once its slide is at `open`, in the world. */
function interior(plan: ScenePlan, open: number): { centre: Triple; half: Triple } | null {
  const task = plan.task;
  if (task === null || task.success.kind !== 'inside') return null;
  const inside = interiorInWorld(plan, task.success.object, open);
  if (inside === null) return null;
  return { centre: inside.centre, half: inside.half };
}

export interface GenerateOptions {
  readonly plan: ScenePlan;
  readonly episodes: number;
  readonly seed: number;
  /**
   * How far above the plan's own grasp point the jaws actually close, in metres.
   *
   * A kinematic plan can put its tool point at an object's centroid because nothing collides with
   * anything. A physical one cannot: at the centroid of a 60 mm cup this arm's wrist sits level with
   * the rim, so the hand would arrive inside the cup. Physics mode raises the three cup-side targets
   * by this much and leaves the place targets where the container is, so the grasp is one a real arm
   * can reach and the release still happens inside the drawer.
   */
  readonly graspLiftM?: number;
  /** How far above the cup's own resting height the place pose is aimed, in metres. Defaults to the plan's own. */
  readonly placeLiftM?: number;
}

/**
 * The episodes.
 *
 * Every draw is stratified, every pose is checked against the arm's own limits, and the label on
 * each episode is `sceneSuccess`'s answer at the final frame rather than a number chosen here.
 */
export function generateDemonstrations(options: GenerateOptions): GenerationReport {
  const { plan, seed } = options;
  if (options.episodes < 1) {
    throw new Error('a demonstration run with no episodes is not a run');
  }
  const task = plan.task;
  if (task === null || task.success.kind !== 'inside') {
    throw new Error('this scene names no container to put anything in, so there is nothing to demonstrate');
  }
  const random = mulberry32(seed);
  const axes = [VARIATION.cupX, VARIATION.cupY, VARIATION.drawerOpen, ...VARIATION.start];
  const grid = latinHypercube(random, axes.length, options.episodes, VARIATION.strata);

  const episodes: GeneratedEpisode[] = [];
  let refused = 0;
  for (let index = 0; index < options.episodes; index += 1) {
    const row = grid[index] as number[];
    let drawn = 0;
    let built: GeneratedEpisode | null = null;
    while (built === null && drawn < 12) {
      const unit = drawn === 0 ? (row[0] as number) : random();
      const cupX = mix(VARIATION.cupX.low, VARIATION.cupX.high, unit);
      const cupY = mix(VARIATION.cupY.low, VARIATION.cupY.high, row[1] as number);
      const drawerOpen = mix(VARIATION.drawerOpen.low, VARIATION.drawerOpen.high, row[2] as number);
      const start = VARIATION.start.map((axis, axisIndex) => mix(axis.low, axis.high, row[3 + axisIndex] as number));
      drawn += 1;
      const cupHeight = plan.objects.find((object) => object.id === 'cup')?.height ?? 0.06;
      const table = plan.objects.find((object) => object.id === 'table');
      const tableTop = table === undefined ? 0.77 : table.at[2] + (table.size?.[2] ?? 0.04) / 2;
      const cupStart: Triple = [cupX, cupY, tableTop + cupHeight / 2];
      const offsetX = (random() * 2 - 1) * VARIATION.placeOffsetM;
      const offsetY = (random() * 2 - 1) * VARIATION.placeOffsetM;
      built = planEpisode({
        plan,
        index,
        seed,
        cupStart,
        drawerOpen,
        start,
        placeOffset: [offsetX, offsetY],
        ...(options.graspLiftM === undefined ? {} : { graspLiftM: options.graspLiftM }),
        ...(options.placeLiftM === undefined ? {} : { placeLiftM: options.placeLiftM }),
      });
      if (built === null) refused += 1;
    }
    if (built === null) {
      throw new Error(`episode ${index} could not be built: twelve draws in a row were outside the arm's reach`);
    }
    episodes.push(built);
  }

  const coverage: Coverage[] = axes.map((axis, axisIndex) => {
    const values = episodes.map((episode) => (axisIndex < 3 ? [episode.cupStart[0], episode.cupStart[1], episode.drawerOpen][axisIndex] as number : (episode.start[Math.max(0, axisIndex - 3)] as number)));
    const low = Math.min(...values);
    const high = Math.max(...values);
    const seen = new Set<number>();
    for (const value of values) {
      const unit = (value - axis.low) / (axis.high - axis.low);
      seen.add(Math.max(0, Math.min(VARIATION.strata - 1, Math.floor(unit * VARIATION.strata))));
    }
    return { axis, observedLow: low, observedHigh: high, strataHit: seen.size, strata: VARIATION.strata };
  });

  const worstPositionM = Math.max(...episodes.map((episode) => episode.reach.worstPositionM));
  const worstAxisRad = Math.max(...episodes.map((episode) => episode.reach.worstAxisRad));
  const succeeded = episodes.filter((episode) => episode.success).length;

  return {
    episodes,
    seed,
    coverage,
    refused,
    assumed: resolveAssumptions(plan),
    warnings: fitWarnings(plan).map((warning) => warning.sentence),
    success: { succeeded, total: episodes.length },
    reach: { worstPositionM, worstAxisRad },
  };
}

/**
 * One episode's plan, from a scene someone else chose.
 *
 * This is the generator's own body, lifted out for one reason: the physics evaluation drives *the
 * same scripted controller* on the scenes the design sealed, and a second implementation of the six
 * poses would be a second arm. Given an object position, an opening and a ready pose it solves the
 * same spline the demonstration draw solves, and the caller decides where those three came from — a
 * Latin hypercube in the generator, a sealed held-out draw in the evaluation.
 */
export function planEpisode(options: {
  readonly plan: ScenePlan;
  readonly index: number;
  readonly seed: number;
  readonly cupStart: Triple;
  readonly drawerOpen: number;
  readonly start: readonly number[];
  /** Where inside the container the cup is released, metres either side of its centre. */
  readonly placeOffset: readonly [number, number];
  /** How far above the plan's own grasp point the jaws close, in metres. */
  readonly graspLiftM?: number;
  /** How far above the cup's own resting height the place pose is aimed, in metres. */
  readonly placeLiftM?: number;
}): GeneratedEpisode | null {
  const { plan, index, seed, cupStart, drawerOpen, start, placeOffset } = options;
  const task = plan.task;
  if (task === null || task.success.kind !== 'inside') {
    throw new Error('this scene names no container to put anything in, so there is nothing to demonstrate');
  }
  const openGripper = SO101_GRIPPER_OPEN;
  const closedGripper = 0.0;
  const cupHeight = plan.objects.find((object) => object.id === 'cup')?.height ?? 0.06;
  const inside = interior(plan, drawerOpen);
  if (inside === null) {
    throw new Error(`the scene's task names "${task.success.object}", which has no inside to put anything in`);
  }
  const [offsetX, offsetY] = placeOffset;
  const liftBy = options.graspLiftM ?? 0;
  const releaseBy = options.placeLiftM ?? 0;
  // The cup stands on the container's floor rather than floating at the middle of its inside,
  // so the release pose is the floor plus half the cup's height — the pose a placed cup has — plus
  // the lift the hand holds it by: the cup hangs `liftBy` below the tool, so a tool at the cup's own
  // height would drive the cup `liftBy` into the floor. That is what the release was doing: 30 mm
  // of grasp offset against a 25 mm release height put the cup five millimetres through the tray.
  const place: Triple = [
  inside.centre[0] + offsetX,
  inside.centre[1] + offsetY,
  inside.centre[2] - inside.half[2] + cupHeight / 2,
  ];
  // The arm's forward kinematics is in its own base frame, so every target crosses into it
  // here, once. A target left in world coordinates solves to a pose half a metre away.
  const base = plan.robot.base;
  const relative = (world: Triple): Triple => [world[0] - base[0], world[1] - base[1], world[2] - base[2]];
  const targets: Targets = {
  aboveCup: relative([cupStart[0], cupStart[1], cupStart[2] + 0.12 + liftBy]),
  grasp: relative([cupStart[0], cupStart[1], cupStart[2] + liftBy]),
  lift: relative([cupStart[0], cupStart[1], cupStart[2] + 0.14 + liftBy]),
  abovePlace: relative([place[0], place[1], place[2] + 0.14 + releaseBy]),
  place: relative([place[0], place[1], place[2] + releaseBy]),
  retreat: relative([place[0], place[1], place[2] + 0.12 + releaseBy]),
  interiorCentre: relative(inside.centre),
  interiorHalf: inside.half,
  };
  const solved = solveTargets(targets, [...start, openGripper]);
  if (solved === null) return null;
  const startPose = [...start, openGripper];
  /**
   * The path, as tool positions when the hand is carrying something and as joint poses when it is not.
   *
   * A kinematic carry does not care how the tool gets from one waypoint to the next: the cup rides
   * at the tip either way. A grasp does care, because the fingers descend around an object that
   * cannot move out of their way, and joint-space interpolation between two poses that both put the
   * tool over the cup still bows 18 mm sideways on the way down. So the physics path holds the tool
   * on the line and solves the arm along it; the kinematic path stays exactly what it was, so the
   * mode that cannot fail still answers with the plan it always answered with.
   */
  const segments: Phase[] = [
    { from: toolPoint(startPose), to: targets.aboveCup, fromAxis: unit(toolAxis(startPose)), toAxis: APPROACH, startFrame: 0, endFrame: 14, fromGripper: openGripper, toGripper: openGripper },
    { from: targets.aboveCup, to: targets.grasp, fromAxis: APPROACH, toAxis: APPROACH, startFrame: 14, endFrame: 30, fromGripper: openGripper, toGripper: openGripper },
    { from: targets.grasp, to: targets.grasp, fromAxis: APPROACH, toAxis: APPROACH, startFrame: 30, endFrame: 42, fromGripper: openGripper, toGripper: closedGripper },
    { from: targets.grasp, to: targets.lift, fromAxis: APPROACH, toAxis: APPROACH, startFrame: 42, endFrame: 58, fromGripper: closedGripper, toGripper: closedGripper },
    { from: targets.lift, to: targets.abovePlace, fromAxis: APPROACH, toAxis: APPROACH, startFrame: 58, endFrame: 86, fromGripper: closedGripper, toGripper: closedGripper },
    { from: targets.abovePlace, to: targets.place, fromAxis: APPROACH, toAxis: APPROACH, startFrame: 86, endFrame: 100, fromGripper: closedGripper, toGripper: closedGripper },
    { from: targets.place, to: targets.place, fromAxis: APPROACH, toAxis: APPROACH, startFrame: 100, endFrame: 110, fromGripper: closedGripper, toGripper: openGripper },
    { from: targets.place, to: targets.retreat, fromAxis: APPROACH, toAxis: APPROACH, startFrame: 110, endFrame: DEMO_FRAMES, fromGripper: openGripper, toGripper: openGripper },
  ];
  const poses: number[][] = [];
  let worstPositionM = 0;
  let worstAxisRad = 0;
  if (liftBy > 0) {
    const segmentsOf = (frame: number): Phase =>
      segments.find((candidate) => frame >= candidate.startFrame && frame < candidate.endFrame) ?? (segments[segments.length - 1] as Phase);
    const keys = new Map<number, number[]>();
    let prior: readonly number[] = [...clampPose(startPose)];
    keys.set(0, [...prior]);
    const keysAt: number[] = [];
    for (let frame = CARTESIAN_STRIDE; frame < DEMO_FRAMES; frame += CARTESIAN_STRIDE) keysAt.push(frame);
    // The last frame gets its own solve: without it the tail interpolates onto the last key and the
    // arm holds still for the final frames, which is a stall in the record rather than a motion.
    keysAt.push(DEMO_FRAMES - 1);
    for (const frame of keysAt) {
      const segment = segmentAt(segmentsOf(frame), frame);
      const solution = solveToolPose({ position: segment.position, axis: segment.axis }, prior);
      worstPositionM = Math.max(worstPositionM, solution.positionErrorM);
      worstAxisRad = Math.max(worstAxisRad, solution.axisErrorRad);
      // A key the arm cannot reach holds the pose it had rather than teleporting; the miss is in the
      // reach the report prints.
      prior = solution.positionErrorM > REACH_POSITION_M || solution.axisErrorRad > REACH_AXIS_RAD ? [...prior] : clampPose(solution.pose);
      keys.set(frame, [...prior]);
    }
    const ordered = [...keys.entries()].sort((left, right) => left[0] - right[0]) as [number, number[]][];
    for (let frame = 0; frame < DEMO_FRAMES; frame += 1) {
      let low = ordered[0] as [number, number[]];
      let high = ordered[ordered.length - 1] as [number, number[]];
      for (const entry of ordered) {
        if (entry[0] <= frame) low = entry;
        if (entry[0] >= frame) { high = entry; break; }
      }
      const span = Math.max(1, high[0] - low[0]);
      const t = (frame - low[0]) / span;
      const pose = clampPose(low[1].map((value, joint) => value + ((high[1][joint] ?? value) - value) * t));
      pose[5] = gripperAt(segmentsOf(frame), frame);
      poses.push(pose);
    }
  } else {
    const [aboveCupPose, graspPose, liftPose, abovePlacePose, placeJointPose, retreatPose] = solved.poses;
    const jointPhases: JointPhase[] = [
      { from: startPose, to: aboveCupPose, startFrame: 0, endFrame: 14, fromGripper: openGripper, toGripper: openGripper },
      { from: aboveCupPose, to: graspPose, startFrame: 14, endFrame: 30, fromGripper: openGripper, toGripper: openGripper },
      { from: graspPose, to: graspPose, startFrame: 30, endFrame: 42, fromGripper: openGripper, toGripper: closedGripper },
      { from: graspPose, to: liftPose, startFrame: 42, endFrame: 58, fromGripper: closedGripper, toGripper: closedGripper },
      { from: liftPose, to: abovePlacePose, startFrame: 58, endFrame: 86, fromGripper: closedGripper, toGripper: closedGripper },
      { from: abovePlacePose, to: placeJointPose, startFrame: 86, endFrame: 100, fromGripper: closedGripper, toGripper: closedGripper },
      { from: placeJointPose, to: placeJointPose, startFrame: 100, endFrame: 110, fromGripper: closedGripper, toGripper: openGripper },
      { from: placeJointPose, to: retreatPose, startFrame: 110, endFrame: DEMO_FRAMES, fromGripper: openGripper, toGripper: openGripper },
    ];
    worstPositionM = solved.worst.worstPositionM;
    worstAxisRad = solved.worst.worstAxisRad;
    for (let frame = 0; frame < DEMO_FRAMES; frame += 1) {
      const phase = jointPhases.find((candidate) => frame >= candidate.startFrame && frame < candidate.endFrame) ?? (jointPhases[jointPhases.length - 1] as JointPhase);
      const pose = poseAt(phase, frame);
      pose[5] = gripperAt(phase, frame);
      poses.push(pose);
    }
  }
  // The cup rides at the tool, so its world pose is the solved tip plus the offset between the
  // tool and the cup at the moment of the grasp. The offset is in the world; the tip is not.
  const graspTip = toolPoint(poses[30] as number[]);
  const carryOffset: Triple = [
  targets.grasp[0] - graspTip[0],
  targets.grasp[1] - graspTip[1],
  targets.grasp[2] - graspTip[2],
  ];
  const frames: {
  timestamp: number;
  state: number[];
  action: number[];
  cup: Triple;
  drawer: number;
  success: boolean;
  }[] = [];
  let cup: Triple = [cupStart[0], cupStart[1], cupStart[2]];
  for (const [frame, pose] of poses.entries()) {
  const carried = frame >= 42 && frame <= 100;
  if (carried) {
    const tip = toolPoint(pose);
    cup = [
      tip[0] + plan.robot.base[0] + carryOffset[0],
      tip[1] + plan.robot.base[1] + carryOffset[1],
      tip[2] + plan.robot.base[2] + carryOffset[2],
    ];
  }
  frames.push({
    timestamp: frame / DEMO_FPS,
    state: [...pose],
    action: [...pose],
    cup: [cup[0], cup[1], cup[2]],
    drawer: drawerOpen,
    success: false,
  });
}
/**
 * The action at a frame is the pose the controller **commands next**, not the pose it is
 * already in.
 *
 * They were written from the same solve, and that made every demonstration a fixed point: a
 * policy fitted on `(state = pose_t) -> (action = pose_t)` has one right answer for every frame,
 * which is *be this pose*, so it learns the identity map and a closed-loop rollout of it stands
 * still holding the cup in mid-air. The command that produced the next frame is the thing a
 * controller does, and it is what a behavioural clone has to be fitted on. The last frame has no
 * next frame and keeps its own pose, which is the release the plan already holds.
 */
for (let frame = 0; frame < frames.length - 1; frame += 1) {
  const next = frames[frame + 1];
  const row = frames[frame];
  if (next === undefined || row === undefined) continue;
  row.action = [...next.state];
}
// The label is the predicate's answer at the last frame, not a threshold chosen here.
const last = frames[frames.length - 1] as (typeof frames)[number];
const success = sceneSuccess(plan, {
  object: last.cup,
  slides: { [task.success.object]: drawerOpen },
  gripperOpen: (last.state[5] ?? 0) > openGripper * 0.5,
});
const labelled = frames.map((frame) => ({ ...frame, success: success === true }));
return {
  index,
  seed: seed + index,
  start,
  cupStart,
  drawerOpen,
  frames: labelled,
  success: success === true,
  reach: { worstPositionM, worstAxisRad },
};
}

/** An episode as the writer's rows: the same shape a recorder would hand it. */
export function rowsOf(episode: GeneratedEpisode): DatasetEpisodeRows {
  return {
    index: episode.index,
    timestamps: episode.frames.map((frame) => frame.timestamp),
    states: episode.frames.map((frame) => frame.state),
    actions: episode.frames.map((frame) => frame.action),
    cup: episode.frames.map((frame) => frame.cup),
    drawer: episode.frames.map((frame) => frame.drawer),
    success: episode.frames.map((frame) => frame.success),
  };
}

/** Every body's slide value at rest, which is what the success predicate reads for a container. */
export function restingSlides(plan: ScenePlan): Readonly<Record<string, number>> {
  const slides: Record<string, number> = {};
  for (const body of resolvedBodies(plan)) {
    if (body.joint !== null) slides[body.id] = body.joint.range[0];
  }
  return slides;
}
