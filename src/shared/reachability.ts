/**
 * The refusal that comes before training: can this arm do this task in this scene?
 *
 * The cheapest thing a person can learn about "pick up the red cup" is that the cup cannot be
 * picked up, and the frustrating thing is learning it after a demonstration, a dataset, a run and
 * an evaluation. So this file answers the question in the first second, from geometry alone — the
 * gripper's own opening, the arm's own reach, and the scene the task is written in — and every
 * answer is one line with the numbers in it and the object named:
 *
 *     impossible · the gripper opens 0.05 m and the red cup is 0.08 m across
 *
 * Four ways a task dies before anything is trained, each with its own sentence because each has its
 * own fix: an object wider than the jaws (a different gripper, or a different object), a reach past
 * the arm (move the base, or the object), a target only reachable at a singularity (a different
 * approach), and a drawer whose handle travels into the base it is bolted to (turn the drawer, or
 * move the base).
 *
 * What it is not: a collision check, a dynamics check, or a plan. It is the arithmetic that decides
 * whether the other three are worth doing. The forward path and the joint model are the arm's own —
 * `Arm` extends the solver's model — so a check that passes here is a check on the arm the window
 * draws and the sim poses, not on a description of one.
 */
import { solveIk, type IkModel, type Vec3 } from './inverse-kinematics.ts';

/** One thing in the scene, in the arm's own base frame: metres, +z up, base at the origin. */
export interface SceneObject {
  readonly id: string;
  /** What a person or a sentence calls it: `the red cup`. */
  readonly name: string;
  /**
   * The point the tool has to reach, which for a grasp is the object's own centre: the jaws take
   * the object's sides, so the tool point lands between them rather than on a rim.
   */
  readonly at: Vec3;
  /** Its widest extent across the jaw axis, metres: the number the gripper opening is compared to. */
  readonly across: number;
}

/** A drawer, which is a handle plus the direction it travels when it is pulled. */
export interface SceneDrawer {
  readonly id: string;
  readonly name: string;
  /** The handle's centre with the drawer shut, in the base frame. */
  readonly at: Vec3;
  /** The horizontal direction the handle travels when pulled, unit length. */
  readonly opens: readonly [number, number];
  /** How far it travels, metres. */
  readonly travel: number;
}

/** The scene in the arm's own frame, which is the frame the URDF and every pose already use. */
export interface Scene {
  readonly objects: readonly SceneObject[];
  readonly drawers: readonly SceneDrawer[];
}

/** What the person asked for, in the words they used. */
export type SceneAsk =
  | { readonly kind: 'pick'; readonly object: string }
  | { readonly kind: 'open'; readonly drawer: string };

export interface ReachabilityRequest {
  readonly scene: Scene;
  readonly ask: SceneAsk;
}

/** The arm the check is against: the solver's model plus the three numbers a scene is judged by. */
export interface Arm extends IkModel {
  /** Full open, metres between the jaw faces. */
  readonly opening: number;
  /** Room a grasp needs inside that opening, metres. */
  readonly clearance: number;
  /** The furthest the tool point gets from the base, metres. */
  readonly reach: number;
  /** The radius of the column the base stands in, metres: what a drawer must not travel through. */
  readonly column: number;
}

export type ReachabilityCode =
  | 'no-such-object'
  | 'too-wide'
  | 'out-of-reach'
  | 'no-pose'
  | 'singular'
  | 'graspable'
  | 'no-such-drawer'
  | 'drawer-into-base'
  | 'drawer-out-of-reach'
  | 'drawer-reachable';

export interface ReachabilityReading {
  /** The word the sentence leads with, and the only two answers there are. */
  readonly verdict: 'possible' | 'impossible';
  /** The check's own name for what decided it, for a surface that draws it rather than reads it. */
  readonly code: ReachabilityCode;
  /** The one line a person or the agent reads. Every number in it is one this file computed. */
  readonly sentence: string;
  /** The pose that reaches a pick target, or null when there is none. */
  readonly pose: readonly number[] | null;
  /** True when the only pose found is at a singularity: reachable, and not pushable. */
  readonly singular: boolean;
}

const FAILS = 'impossible';
const HOLDS = 'possible';
const SEPARATOR = ' \u00b7 ';

/**
 * Metres, three places with a trailing zero dropped but never below two: `0.05 m`, `0.318 m`.
 *
 * One formatter for every sentence, because two spellings of the same distance in one product read
 * as two different measurements, and the number is the whole point of this file.
 */
export function metres(value: number): string {
  const fixed = Math.abs(value).toFixed(3);
  const trimmed = fixed.endsWith('0') && !fixed.endsWith('.00') ? fixed.slice(0, -1) : fixed;
  return `${value < 0 ? '-' : ''}${trimmed} m`;
}

/** A name without the article a sentence would put in front of it: `the blue cup` is `blue cup`. */
function bare(text: string): string {
  const trimmed = text.trim();
  return trimmed.toLowerCase().startsWith('the ') ? trimmed.slice(4) : trimmed;
}

/** What a name is compared by: case, outer space and a leading article are not part of a name. */
function normalise(text: string): string {
  return bare(text).toLowerCase();
}

function findObject(scene: Scene, asked: string): SceneObject | undefined {
  const key = normalise(asked);
  return scene.objects.find((object) => normalise(object.id) === key || normalise(object.name) === key);
}

function findDrawer(scene: Scene, asked: string): SceneDrawer | undefined {
  const key = normalise(asked);
  return scene.drawers.find((drawer) => normalise(drawer.id) === key || normalise(drawer.name) === key);
}

/** How far the origin is from a horizontal segment, which is a drawer's path past the base. */
function distanceToSegment(from: readonly [number, number], to: readonly [number, number]): number {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = dx * dx + dy * dy;
  const along =
    length === 0
      ? 0
      : Math.max(0, Math.min(1, -(from[0] * dx + from[1] * dy) / length));
  return Math.hypot(from[0] + along * dx, from[1] + along * dy);
}

const span = (point: Vec3): number => Math.hypot(point[0], point[1], point[2]);

function reading(code: ReachabilityCode, sentence: string, extra: Partial<ReachabilityReading> = {}): ReachabilityReading {
  return {
    verdict: sentence.startsWith(FAILS) ? 'impossible' : 'possible',
    code,
    sentence,
    pose: extra.pose ?? null,
    singular: extra.singular ?? false,
  };
}

/**
 * Whether the arm can pick the object up, and if not, the sentence and the numbers that say so.
 *
 * The order is the order a fix is cheap in: the jaws before the reach, because a different gripper
 * is a purchase and a different table position is a nudge; the reach before the solve, because a
 * target past the reach needs no search; and the singularity last, because it is the only one that
 * is a warning rather than a refusal.
 */
function checkPick(scene: Scene, asked: string, arm: Arm): ReachabilityReading {
  const object = findObject(scene, asked);
  if (object === undefined) {
    const held = scene.objects.map((object) => object.name);
    return reading(
      'no-such-object',
      `${FAILS}${SEPARATOR}this scene holds no ${bare(asked)}, ${held.length === 0 ? 'and nothing to pick up' : `only ${held.join(', ')}`}`,
    );
  }
  const room = arm.opening - object.across;
  if (room < arm.clearance) {
    const sentence =
      room < 0
        ? `${FAILS}${SEPARATOR}the gripper opens ${metres(arm.opening)} and ${object.name} is ${metres(object.across)} across`
        : `${FAILS}${SEPARATOR}the gripper opens ${metres(arm.opening)} and ${object.name} is ${metres(object.across)} across, leaving ${metres(room)} where a grasp needs ${metres(arm.clearance)}`;
    return reading('too-wide', sentence);
  }
  const away = span(object.at);
  if (away > arm.reach) {
    // Nothing the arm can do reaches it, and the ball of radius `reach` is a superset of the poses
    // there are, so `away - reach` is a distance the arm cannot beat rather than an estimate.
    return reading(
      'out-of-reach',
      `${FAILS}${SEPARATOR}${object.name} is ${metres(away)} from the base and the arm reaches ${metres(arm.reach)}, so nothing it can do gets within ${metres(away - arm.reach)} of it`,
    );
  }
  const solved = solveIk({ position: object.at }, arm);
  const pose = solved.solution?.pose ?? null;
  if (solved.solution === null || !solved.solution.reached) {
    return reading(
      'no-pose',
      `${FAILS}${SEPARATOR}${object.name} is ${metres(away)} from the base, inside the ${metres(arm.reach)} reach, and the closest pose any seed found still leaves it ${metres(solved.closest)} short`,
      { pose },
    );
  }
  if (solved.solution.singular) {
    return reading(
      'singular',
      `${HOLDS}${SEPARATOR}only at a singularity: ${object.name} is ${metres(away)} from the base of a ${metres(arm.reach)} reach, and the weakest direction moves the tool ${metres(solved.solution.manipulability)} per radian`,
      { pose, singular: true },
    );
  }
  return reading(
    'graspable',
    `${HOLDS}${SEPARATOR}the gripper opens ${metres(arm.opening)} and ${object.name} is ${metres(object.across)} across, ${metres(away)} from the base of a ${metres(arm.reach)} reach`,
    { pose },
  );
}

/**
 * Whether the arm can open the drawer, and the sentence when it cannot.
 *
 * A drawer is judged by the path its handle takes rather than by where it starts, because a drawer
 * that opens into the column its own base stands in is not a reach problem at all: no pose helps,
 * and the sentence names the gap it passes through rather than a distance to a point.
 */
function checkDrawer(scene: Scene, asked: string, arm: Arm): ReachabilityReading {
  const drawer = findDrawer(scene, asked);
  if (drawer === undefined) {
    const held = scene.drawers.map((drawer) => drawer.name);
    return reading(
      'no-such-drawer',
      `${FAILS}${SEPARATOR}this scene holds no ${bare(asked)}, ${held.length === 0 ? 'and nothing to open' : `only ${held.join(', ')}`}`,
    );
  }
  const start: [number, number] = [drawer.at[0], drawer.at[1]];
  const end: [number, number] = [
    drawer.at[0] + drawer.opens[0] * drawer.travel,
    drawer.at[1] + drawer.opens[1] * drawer.travel,
  ];
  const toward = Math.hypot(end[0], end[1]) < Math.hypot(start[0], start[1]) ? 'toward' : 'away from';
  const past = distanceToSegment(start, end);
  if (past < arm.column) {
    return reading(
      'drawer-into-base',
      `${FAILS}${SEPARATOR}${drawer.name} pulls ${metres(drawer.travel)} ${toward} the base, and its handle passes ${metres(past)} from the base's column, which is ${metres(2 * arm.column)} wide`,
    );
  }
  const opened = Math.hypot(end[0], end[1]);
  const shut = Math.hypot(start[0], start[1]);
  if (shut > arm.reach) {
    return reading(
      'drawer-out-of-reach',
      `${FAILS}${SEPARATOR}${drawer.name} is shut ${metres(shut)} from the base and the arm reaches ${metres(arm.reach)}, so the handle cannot be taken`,
    );
  }
  if (opened > arm.reach) {
    return reading(
      'drawer-out-of-reach',
      `${FAILS}${SEPARATOR}${drawer.name} pulls ${metres(drawer.travel)} ${toward} the base and its handle ends ${metres(opened)} from it, past the ${metres(arm.reach)} reach`,
    );
  }
  return reading(
    'drawer-reachable',
    `${HOLDS}${SEPARATOR}${drawer.name} pulls ${metres(drawer.travel)} ${toward} the base and its handle ends ${metres(opened)} from it, inside the ${metres(arm.reach)} reach`,
  );
}

/**
 * The answer, in one line, before anything is trained.
 *
 * A pick and an open are different questions and get different sentences; both are decided from
 * the scene alone, so a caller needs no dataset, no checkpoint and no run to ask.
 */
export function checkReachability(request: ReachabilityRequest, arm: Arm): ReachabilityReading {
  return request.ask.kind === 'pick'
    ? checkPick(request.scene, request.ask.object, arm)
    : checkDrawer(request.scene, request.ask.drawer, arm);
}
