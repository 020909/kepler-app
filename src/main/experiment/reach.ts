/**
 * The refusal, asked in the scene's own frame before a single demonstration exists.
 *
 * The check itself is `kepler:spatial:reachability` — the arm's published chain, the jaw's own
 * opening and the solve that decides whether a pose exists. What this file adds is the translation
 * between the two frames the build already has: a plan places objects in the world, where the floor
 * is z = 0 and the arm stands on the table, and the solver works in the arm's base frame, where the
 * base is the origin. One subtraction, done once, here.
 *
 * Two things are checked rather than one, because a pick-and-place has two targets: the object the
 * jaws have to close on, and — when the goal is a drawer — the path its handle travels. A run that
 * checked only the grasp would discover the drawer's problem after two hundred demonstrations, which
 * is the waste this step exists to prevent.
 */
import type { Scene, SceneDrawer, SceneObject, ReachabilityReading } from '../../shared/reachability.ts';
import type { ScenePlan, Triple } from '../../shared/scene.ts';
import { checkScene } from '../spatial/index.ts';

/** The object a pick-and-place grasps: the body the task moves. */
export function graspTarget(plan: ScenePlan): string | null {
  const task = plan.task;
  if (task === null) return null;
  return task.success.object;
}

/**
 * The object the sentence picks up.
 *
 * The task's success names the *container*, so the grasped body is the movable one that is not the
 * container, not the table and not part of the robot: the cup, the cube or the block the resolver
 * built. This is a search of the plan rather than a constant, because a scene with a cube in it
 * grasps the cube.
 */
export function pickedObject(plan: ScenePlan): string | null {
  const container = plan.task?.success.kind === 'inside' ? plan.task.success.object : null;
  const movables = plan.objects.filter((object) => object.id !== container && object.id !== 'table' && object.static !== true);
  const cup = movables.find((object) => object.prim === 'cup');
  if (cup !== undefined) return cup.id;
  /** A box small enough to hold is the object; a box the size of a table is scenery the filter above keeps. */
  const box = movables.find((object) => {
    const size = object.size ?? [0, 0, 0];
    return object.prim === 'box' && Math.max(size[0], size[1], size[2]) <= 0.3;
  });
  return box?.id ?? null;
}

function relative(base: Triple, point: Triple): Triple {
  return [point[0] - base[0], point[1] - base[1], point[2] - base[2]];
}

/** The scene in the arm's own frame: one subtraction per point, and the jaw axis is the y axis. */
export function sceneForArm(plan: ScenePlan): Scene {
  const base = plan.robot.base;
  const objects: SceneObject[] = [];
  for (const object of plan.objects) {
    if (object.id === 'table') continue;
    if (object.prim === 'cup' && typeof object.radius === 'number') {
      objects.push({ id: object.id, name: object.label, at: relative(base, object.at), across: object.radius * 2 });
    } else if (object.prim === 'box' && Array.isArray(object.size)) {
      objects.push({ id: object.id, name: object.label, at: relative(base, object.at), across: Math.max(object.size[0], object.size[1]) });
    }
  }
  const drawers: SceneDrawer[] = [];
  for (const object of plan.objects) {
    if (object.joint === null || object.joint === undefined) continue;
    const [ax, ay] = [object.joint.axis[0], object.joint.axis[1]];
    const length = Math.hypot(ax, ay);
    if (length === 0) continue;
    drawers.push({
      id: object.id,
      name: object.label,
      at: relative(base, object.at),
      opens: [ax / length, ay / length],
      travel: object.joint.range[1] - object.joint.range[0],
    });
  }
  return { objects, drawers };
}

export interface ReachStep {
  /** Every check the run made, in the order it made them. */
  readonly readings: readonly ReachabilityReading[];
  /** The first refusal, or null when the scene is possible. */
  readonly refused: ReachabilityReading | null;
  /** The sentence the step prints: the pick's own sentence, then the drawer's when there is one. */
  readonly sentence: string;
  /** The pose the grasp should use, when the check found one. */
  readonly pose: readonly number[] | null;
}

/**
 * The check.
 *
 * A drawer goal adds a second question — the handle's path past the base it is bolted to — and both
 * answers are kept, because a person fixing the scene needs to know which one failed.
 */
export function checkPlan(plan: ScenePlan): ReachStep {
  const scene = sceneForArm(plan);
  const pick = pickedObject(plan);
  const readings: ReachabilityReading[] = [];
  if (pick !== null) {
    readings.push(checkScene({ scene, ask: { kind: 'pick', object: pick } }));
  }
  const goal = plan.task?.success.object ?? null;
  if (goal !== null && scene.drawers.some((drawer) => drawer.id === goal)) {
    readings.push(checkScene({ scene, ask: { kind: 'open', drawer: goal } }));
  }
  const refused = readings.find((reading) => reading.verdict === 'impossible') ?? null;
  return {
    readings,
    refused,
    sentence: readings.length === 0 ? 'this scene holds nothing to pick up' : readings.map((reading) => reading.sentence).join(' · and '),
    pose: readings[0]?.pose ?? null,
  };
}
