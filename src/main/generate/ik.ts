/**
 * Where the arm puts its hand, solved numerically over the chain this build already has.
 *
 * **This is the stand-in for the sibling thread's `spatial/ik.ts`, which is not landed yet.** The
 * contract is the one the plan needs — a world position and an approach axis, in the pose the arm
 * can actually hold — and when that module lands this file is replaced
 * by an import rather than grown. Nothing here is a second planner: it is damped least squares
 * over `linkFrames`, which is the same forward kinematics the viewport draws, so the arm in the
 * dataset and the arm on screen are one arm.
 *
 * All five arm joints are solved; the gripper is not, because opening a jaw is a decision rather
 * than a position. The objective is six numbers — where the tip is and which way the jaw points —
 * against five unknowns, so it is a least-squares problem and the residual it returns is the one
 * the caller refuses a sample over.
 */
import { clampPose, segmentsFor, toolPoint } from '../../renderer/src/stations/spatial/kinematics.ts';
import { SO101_JOINTS, type Pose } from '../../renderer/src/stations/spatial/so101.ts';
import type { Triple } from '../../shared/scene.ts';

/**
 * The five joints the solve moves: pan, lift, elbow, wrist pitch and wrist roll.
 *
 * The roll looks like it should be free — it is named after the tool's own axis — but the chain's
 * roll joint sits 61 mm off the jaw with a rotated frame, so turning it swings the jaw through an
 * arc. It is one of the unknowns for the same reason the others are: on this arm it moves the tool.
 */
export const SOLVED_JOINTS = 5;

/** How much a metre of position error is worth against a unit of axis error. */
const AXIS_WEIGHT = 0.25;
const DAMPING = 5e-2;
const MAX_STEP = 0.2;
const STEP = 1e-4;
const ITERATIONS = 60;

export interface ToolTarget {
  readonly position: Triple;
  /** The direction the tool's own axis should point, in the arm's base frame. */
  readonly axis: Triple;
}

export interface ToolSolution {
  readonly pose: readonly number[];
  readonly positionErrorM: number;
  readonly axisErrorRad: number;
}

function normalise(vector: Triple): Triple {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  return length === 0 ? [0, 0, 0] : [vector[0] / length, vector[1] / length, vector[2] / length];
}

/** The direction the last capsule of the arm points: the jaw's own axis. */
export function toolAxis(pose: Pose): Triple {
  const segments = segmentsFor(pose);
  const last = segments[segments.length - 1];
  if (last === undefined) return [0, 0, 0];
  return normalise([
    last.to[0] - last.from[0],
    last.to[1] - last.from[1],
    last.to[2] - last.from[2],
  ]);
}

/** Six residuals: where the tip is, and which way the jaw points. */
function residual(pose: Pose, target: ToolTarget): number[] {
  const tip = toolPoint(pose);
  const axis = toolAxis(pose);
  return [
    tip[0] - target.position[0],
    tip[1] - target.position[1],
    tip[2] - target.position[2],
    AXIS_WEIGHT * (axis[0] - target.axis[0]),
    AXIS_WEIGHT * (axis[1] - target.axis[1]),
    AXIS_WEIGHT * (axis[2] - target.axis[2]),
  ];
}

/**
 * The step of a damped least-squares iteration: solve `(JᵀJ + λ²I) δ = −Jᵀr` for the four joint
 * changes, by Gaussian elimination with partial pivoting. Four by four, so the cost is nothing and
 * a library would be a dependency for thirty lines.
 */
function delta(jacobian: readonly number[][], residuals: readonly number[], damping: number): number[] {
  const size = SOLVED_JOINTS;
  const normal: number[][] = [];
  const rhs: number[] = [];
  for (let row = 0; row < size; row += 1) {
    const line: number[] = [];
    for (let column = 0; column < size; column += 1) {
      let sum = 0;
      for (let k = 0; k < residuals.length; k += 1) {
        sum += (jacobian[k]?.[row] ?? 0) * (jacobian[k]?.[column] ?? 0);
      }
      line.push(sum + (row === column ? damping * damping : 0));
    }
    normal.push(line);
    let sum = 0;
    for (let k = 0; k < residuals.length; k += 1) {
      sum += (jacobian[k]?.[row] ?? 0) * (residuals[k] ?? 0);
    }
    rhs.push(-sum);
  }
  for (let pivot = 0; pivot < size; pivot += 1) {
    let best = pivot;
    for (let row = pivot + 1; row < size; row += 1) {
      if (Math.abs(normal[row]?.[pivot] ?? 0) > Math.abs(normal[best]?.[pivot] ?? 0)) best = row;
    }
    if (best !== pivot) {
      [normal[pivot], normal[best]] = [normal[best] as number[], normal[pivot] as number[]];
      [rhs[pivot], rhs[best]] = [rhs[best] as number, rhs[pivot] as number];
    }
    const diagonal = normal[pivot]?.[pivot] ?? 0;
    if (Math.abs(diagonal) < 1e-12) continue;
    for (let row = pivot + 1; row < size; row += 1) {
      const factor = (normal[row]?.[pivot] ?? 0) / diagonal;
      if (factor === 0) continue;
      for (let column = pivot; column < size; column += 1) {
        const line = normal[row] as number[];
        line[column] = (line[column] ?? 0) - factor * (normal[pivot]?.[column] ?? 0);
      }
      rhs[row] = (rhs[row] ?? 0) - factor * (rhs[pivot] ?? 0);
    }
  }
  const solution = new Array<number>(size).fill(0);
  for (let row = size - 1; row >= 0; row -= 1) {
    let sum = rhs[row] ?? 0;
    for (let column = row + 1; column < size; column += 1) {
      sum -= (normal[row]?.[column] ?? 0) * (solution[column] ?? 0);
    }
    const diagonal = normal[row]?.[row] ?? 0;
    solution[row] = Math.abs(diagonal) < 1e-12 ? 0 : sum / diagonal;
  }
  return solution;
}

/**
 * The pose that puts the tool closest to a target, from a seed.
 *
 * A seed matters: the chain has more than one pose that reaches a point, and seeding from the
 * previous frame's pose is what makes a trajectory continuous rather than a jump between branches.
 * Nothing is clamped silently — the solve is clamped to the published limits and the error it comes
 * back with is the error, which the caller refuses the sample over.
 */
export function solveToolPose(target: ToolTarget, seed?: Pose): ToolSolution {
  const pose = clampPose(seed ?? SO101_JOINTS.map(() => 0));
  for (let iteration = 0; iteration < ITERATIONS; iteration += 1) {
    const values = residual(pose, target);
    const tipError = Math.hypot(values[0] ?? 0, values[1] ?? 0, values[2] ?? 0);
    const axisError = Math.hypot(values[3] ?? 0, values[4] ?? 0, values[5] ?? 0) / AXIS_WEIGHT;
    if (tipError < 1e-4 && axisError < 0.01 && iteration > 2) break;
    const jacobian: number[][] = [];
    for (let row = 0; row < values.length; row += 1) jacobian.push([]);
    for (let joint = 0; joint < SOLVED_JOINTS; joint += 1) {
      const nudged = [...pose];
      nudged[joint] = (nudged[joint] ?? 0) + STEP;
      const moved = residual(nudged, target);
      for (let row = 0; row < values.length; row += 1) {
        (jacobian[row] as number[]).push(((moved[row] ?? 0) - (values[row] ?? 0)) / STEP);
      }
    }
    const change = delta(jacobian, values, DAMPING);
    let largest = 0;
    for (let joint = 0; joint < SOLVED_JOINTS; joint += 1) {
      largest = Math.max(largest, Math.abs(change[joint] ?? 0));
    }
    // A Gauss-Newton step from a far seed can be several radians; taking it would jump the arm
    // across the workspace and clamp into a corner, which is where a solve stops making progress.
    const scale = largest > MAX_STEP ? MAX_STEP / largest : 1;
    for (let joint = 0; joint < SOLVED_JOINTS; joint += 1) {
      pose[joint] = (pose[joint] ?? 0) + (change[joint] ?? 0) * scale;
    }
    const clamped = clampPose(pose);
    for (let joint = 0; joint < pose.length; joint += 1) pose[joint] = clamped[joint] ?? 0;
    if (largest < 1e-7) break;
  }
  const tip = toolPoint(pose);
  const axis = toolAxis(pose);
  const dot = Math.max(-1, Math.min(1, axis[0] * target.axis[0] + axis[1] * target.axis[1] + axis[2] * target.axis[2]));
  const positionErrorM = Math.hypot(tip[0] - target.position[0], tip[1] - target.position[1], tip[2] - target.position[2]);
  // A non-finite answer is a failure, not a number: a caller that compares it to a tolerance
  // would take `NaN > 0.005` for `reached`, so it is made unreachable here instead.
  return {
    pose,
    positionErrorM: Number.isFinite(positionErrorM) ? positionErrorM : Number.POSITIVE_INFINITY,
    axisErrorRad: Number.isFinite(dot) ? Math.acos(dot) : Number.POSITIVE_INFINITY,
  };
}
