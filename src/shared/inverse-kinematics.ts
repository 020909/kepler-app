/**
 * Inverse kinematics: a pose for a tool target, damped least squares, on a forward path the caller
 * supplies rather than on a second copy of one.
 *
 * The rule this file is built around is that there is **one** kinematics in this build. The forward
 * path is the arm model the window draws and the sweep casts against (`stations/spatial/kinematics.ts`
 * over the published SO-101 URDF), and a solver that re-derived its own chain would be a second arm:
 * it would agree today, drift on the first joint table edit, and the failure would be a policy that
 * works in the pane and not in the sim. So `IkModel.forward` is the caller's own forward function,
 * and this file never touches an origin, an axis or a transform.
 *
 * Three ways this refuses instead of returning a number that looks like an answer:
 *
 * - **A target the arm cannot reach** is a refusal naming the closest any seed got, which is an
 *   *achieved* distance and so never claims more than the search proved.
 * - **A target at a singularity** is solved with damping — that is the point of the damped step —
 *   and flagged, because a pose the arm cannot push from is a pose a policy will rattle at.
 * - **A chain with a fixed joint in it** contributes that joint's transform and no degree of freedom;
 *   the pose still carries one angle per joint that moves, which is what the arm's own table means.
 *
 * The arithmetic is numeric rather than symbolic on purpose: the Jacobian is a central difference of
 * the same forward function the answer is checked against, so the derivative and the pose cannot
 * disagree about what the chain is.
 */

export type Vec3 = readonly [number, number, number];
/** A frame's three axes in the model's frame: x, y and z. */
export type Axes = readonly [Vec3, Vec3, Vec3];

/** One joint that moves. A fixed joint is structure and appears in the chain, not here. */
export interface IkJoint {
  readonly name: string;
  readonly limit: { readonly lower: number; readonly upper: number } | null;
}

/** Where the tool is, and which way it points, for one pose. */
export interface IkForward {
  readonly tool: Vec3;
  /** The tool frame's axes, when the chain can report them. A position-only solve does not need them. */
  readonly axes?: Axes;
}

/** The forward path, which is the arm model's own. Never a re-implementation of one. */
export type IkForwardFn = (pose: readonly number[]) => IkForward;

export interface IkModel {
  /** The joints that move, in chain order: a pose carries one angle per entry. */
  readonly joints: readonly IkJoint[];
  readonly forward: IkForwardFn;
  /**
   * The smallest singular value of the position Jacobian, metres per radian, under which a pose
   * counts as singular. Above zero because no real chain is exact and a solver that waited for
   * exact would flag nothing.
   */
  readonly singular?: number;
}

export interface IkTarget {
  readonly position: Vec3;
  /**
   * The tool frame's rotation to reach, row-major three by three, when the caller needs an
   * orientation and not only a point. Omitted means the solve is on position alone.
   */
  readonly rotation?: readonly number[];
}

export interface IkOptions {
  /** Starting poses. Three different ones is the honest minimum: a solver's answer is a search. */
  readonly seeds?: readonly (readonly number[])[];
  /** Metres the tool has to land the target within. */
  readonly tolerance?: number;
  /** Radians the tool frame has to land within, when the target carries an orientation. */
  readonly orientation?: number;
  /** Metres per radian: what a radian of tool rotation costs against a metre of position. */
  readonly orientationWeight?: number;
  /** Trial steps per seed, accepted or not. */
  readonly iterations?: number;
  /** The damping a solve starts at. It rises while a step makes things worse and falls while it helps. */
  readonly damping?: number;
}

export interface IkSolution {
  readonly pose: number[];
  /** Metres between the solution's tool point and the target. */
  readonly error: number;
  /** Radians between the solution's tool frame and the target's, when one was asked for. */
  readonly rotationError: number;
  readonly reached: boolean;
  /** The smallest singular value of the position Jacobian at the solution, metres per radian. */
  readonly manipulability: number;
  /** True when that value is under the model's threshold: the arm cannot move along one direction. */
  readonly singular: boolean;
  /** The largest damping any step of this solve used. A singular target is the one that needs it. */
  readonly damping: number;
  readonly iterations: number;
}

export interface IkReading {
  readonly solution: IkSolution | null;
  /** The sentence saying why there is no solution, or null. */
  readonly refusal: string | null;
  /** Metres from the target to the nearest pose any seed reached, or 0 when a solution was found. */
  readonly closest: number;
}

const DEFAULT_TOLERANCE = 0.001;
const DEFAULT_ORIENTATION = 0.02;
const DEFAULT_ORIENTATION_WEIGHT = 0.05;
const DEFAULT_ITERATIONS = 240;
const DEFAULT_DAMPING = 1e-3;
const DEFAULT_SINGULAR = 0.005;
const DAMPING_MIN = 1e-4;
const DAMPING_MAX = 1;
const MAX_STEP = 0.4;
const JACOBIAN_STEP = 1e-6;

const value = (list: readonly number[], index: number): number => {
  const found = list[index];
  return found === undefined || !Number.isFinite(found) ? 0 : found;
};

const distance = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/**
 * The rotation taking `from` onto `to`, as a vector: the axis of the turn times the sine of its
 * angle, which is the logarithm of the rotation to first order over the angles a solve meets.
 */
function rotationVector(from: Axes, to: Axes): Vec3 {
  const x = cross(from[0], to[0]);
  const y = cross(from[1], to[1]);
  const z = cross(from[2], to[2]);
  return [(x[0] + y[0] + z[0]) / 2, (x[1] + y[1] + z[1]) / 2, (x[2] + y[2] + z[2]) / 2];
}

/** Three axes from a row-major three by three, which is how a target's rotation is written. */
export function axesOf(rotation: readonly number[]): Axes {
  return [
    [value(rotation, 0), value(rotation, 3), value(rotation, 6)],
    [value(rotation, 1), value(rotation, 4), value(rotation, 7)],
    [value(rotation, 2), value(rotation, 5), value(rotation, 8)],
  ];
}

/** A row-major three by three from three axes, which is how a solution's rotation is reported. */
export function rotationOf(axes: Axes): number[] {
  return [
    axes[0][0], axes[1][0], axes[2][0],
    axes[0][1], axes[1][1], axes[2][1],
    axes[0][2], axes[1][2], axes[2][2],
  ];
}

/** A pose pulled into every joint's published travel, which is the only kind this arm can hold. */
export function clampToLimits(joints: readonly IkJoint[], pose: readonly number[]): number[] {
  return joints.map((joint, index) => {
    const angle = value(pose, index);
    if (joint.limit === null) return angle;
    return Math.min(joint.limit.upper, Math.max(joint.limit.lower, angle));
  });
}

/**
 * Deterministic starting poses spread over the travel the chain declares: the straight zero pose, a
 * low one, a high one and a folded one. Deterministic because a solver whose answer depends on a
 * random seed is a solver a test can only sometimes pin.
 */
function defaultSeeds(joints: readonly IkJoint[]): number[][] {
  const span = (joint: IkJoint): { lower: number; upper: number } =>
    joint.limit === null ? { lower: 0, upper: 0 } : { lower: joint.limit.lower, upper: joint.limit.upper };
  const at = (fraction: number, fold: number): number[] =>
    joints.map((joint, index) => {
      const { lower, upper } = span(joint);
      const turn = lower + (upper - lower) * (index % 2 === fold ? 1 - fraction : fraction);
      return turn;
    });
  return [joints.map(() => 0), at(0.35, 0), at(0.65, 0), at(0.2, 1)];
}

/** The residual a pose leaves, in metres: position rows first, then weighted rotation rows. */
function residual(target: IkTarget, forward: IkForward, weight: number): number[] {
  const error = [
    target.position[0] - forward.tool[0],
    target.position[1] - forward.tool[1],
    target.position[2] - forward.tool[2],
  ];
  if (target.rotation === undefined) return error;
  const wanted = axesOf(target.rotation);
  const current = forward.axes ?? wanted;
  const turn = rotationVector(current, wanted);
  return [error[0] as number, error[1] as number, error[2] as number, turn[0] * weight, turn[1] * weight, turn[2] * weight];
}

/**
 * The Jacobian of that residual, by central difference on the caller's own forward function.
 *
 * A joint's column is how the tool's point and frame move when only that joint turns, measured on
 * the chain rather than derived from it: the derivative and the pose then cannot disagree about
 * what the arm is, which is the whole reason this file has no geometry in it.
 */
function jacobian(model: IkModel, pose: number[], rows: number, weight: number): number[][] {
  const columns = pose.map(() => [0, 0, 0, 0, 0, 0]);
  pose.forEach((_, index) => {
    const plus = [...pose];
    const minus = [...pose];
    plus[index] = (plus[index] as number) + JACOBIAN_STEP;
    minus[index] = (minus[index] as number) - JACOBIAN_STEP;
    const ahead = model.forward(plus);
    const behind = model.forward(minus);
    const span = 2 * JACOBIAN_STEP;
    const point: Vec3 = [
      (ahead.tool[0] - behind.tool[0]) / span,
      (ahead.tool[1] - behind.tool[1]) / span,
      (ahead.tool[2] - behind.tool[2]) / span,
    ];
    const column = columns[index] as number[];
    column[0] = point[0];
    column[1] = point[1];
    column[2] = point[2];
    if (rows > 3 && ahead.axes !== undefined && behind.axes !== undefined) {
      // Scaled by the same metres-per-radian the residual is scaled by, or the step asks for twenty
      // times the rotation the error calls for and every step overshoots itself into a rejection.
      const turn = rotationVector(behind.axes, ahead.axes);
      column[3] = (turn[0] * weight) / span;
      column[4] = (turn[1] * weight) / span;
      column[5] = (turn[2] * weight) / span;
    }
  });
  return columns;
}

/** A symmetric system solved by elimination with partial pivoting. Small by construction: six at most. */
function solveSystem(matrix: number[][], vector: number[]): number[] {
  const size = vector.length;
  const a = matrix.map((row, index) => [...row, vector[index] as number]);
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < size; row += 1) {
      if (Math.abs((a[row] as number[])[column] as number) > Math.abs((a[pivot] as number[])[column] as number)) {
        pivot = row;
      }
    }
    const held = a[column] as number[];
    a[column] = a[pivot] as number[];
    a[pivot] = held;
    const lead = (a[column] as number[])[column] as number;
    if (lead === 0) return new Array<number>(size).fill(0);
    for (let row = column + 1; row < size; row += 1) {
      const target = a[row] as number[];
      const factor = (target[column] as number) / lead;
      for (let k = column; k <= size; k += 1) {
        target[k] = (target[k] as number) - factor * ((a[column] as number[])[k] as number);
      }
    }
  }
  const answer = new Array<number>(size).fill(0);
  for (let row = size - 1; row >= 0; row -= 1) {
    let total = (a[row] as number[])[size] as number;
    for (let k = row + 1; k < size; k += 1) {
      total -= ((a[row] as number[])[k] as number) * (answer[k] as number);
    }
    const lead = (a[row] as number[])[row] as number;
    answer[row] = lead === 0 ? 0 : total / lead;
  }
  return answer;
}

/**
 * The smallest singular value of a matrix given by its columns, square-rooted from the eigenvalues of
 * its Gram matrix. It is the number a singularity is named by: the least the tool moves for a joint
 * turn, so a value near zero is a direction the arm cannot push along.
 */
export function smallestSingularValue(columns: readonly number[][], rows: number): number {
  if (columns.length === 0) return 0;
  const gram: number[][] = [];
  for (let a = 0; a < rows; a += 1) {
    gram.push([]);
    for (let b = 0; b < rows; b += 1) {
      let total = 0;
      for (const column of columns) total += (column[a] as number) * (column[b] as number);
      (gram[a] as number[]).push(total);
    }
  }
  const eigenvalues = symmetricEigenvalues(gram);
  const least = Math.min(...eigenvalues);
  return Math.sqrt(Math.max(0, least));
}

/** The eigenvalues of a symmetric three by three, in closed form: the small matrix does not need an iteration. */
function symmetricEigenvalues(m: number[][]): number[] {
  const m00 = (m[0] as number[])[0] as number;
  const m01 = (m[0] as number[])[1] as number;
  const m02 = (m[0] as number[])[2] as number;
  const m11 = (m[1] as number[])[1] as number;
  const m12 = (m[1] as number[])[2] as number;
  const m22 = (m[2] as number[])[2] as number;
  const off = m01 * m01 + m02 * m02 + m12 * m12;
  if (off === 0) return [m00, m11, m22];
  const q = (m00 + m11 + m22) / 3;
  const spread = (m00 - q) * (m00 - q) + (m11 - q) * (m11 - q) + (m22 - q) * (m22 - q) + 2 * off;
  const scale = Math.sqrt(spread / 6);
  if (scale === 0) return [q, q, q];
  const shifted = [
    [(m00 - q) / scale, m01 / scale, m02 / scale],
    [m01 / scale, (m11 - q) / scale, m12 / scale],
    [m02 / scale, m12 / scale, (m22 - q) / scale],
  ];
  const determinant =
    (shifted[0] as number[])[0]! *
      ((shifted[1] as number[])[1]! * (shifted[2] as number[])[2]! - (shifted[1] as number[])[2]! * (shifted[2] as number[])[1]!) -
    (shifted[0] as number[])[1]! *
      ((shifted[1] as number[])[0]! * (shifted[2] as number[])[2]! - (shifted[1] as number[])[2]! * (shifted[2] as number[])[0]!) +
    (shifted[0] as number[])[2]! *
      ((shifted[1] as number[])[0]! * (shifted[2] as number[])[1]! - (shifted[1] as number[])[1]! * (shifted[2] as number[])[0]!);
  const half = Math.min(1, Math.max(-1, determinant / 2));
  const angle = Math.acos(half) / 3;
  const largest = q + 2 * scale * Math.cos(angle);
  const smallest = q + 2 * scale * Math.cos(angle + (2 * Math.PI) / 3);
  return [largest, 3 * q - largest - smallest, smallest];
}

/** The norm of a residual, which is what a step is accepted on. */
const length = (residuals: readonly number[]): number => Math.hypot(...residuals);

/** Metres the tool is from the target, which is the number a person reads. */
const positionError = (residuals: readonly number[]): number =>
  Math.hypot(residuals[0] ?? 0, residuals[1] ?? 0, residuals[2] ?? 0);

function readingOf(target: IkTarget, model: IkModel, options: IkOptions, pose: number[], damping: number, iterations: number): IkSolution {
  const forward = model.forward(pose);
  const error = distance(forward.tool, target.position);
  const rotationError =
    target.rotation === undefined || forward.axes === undefined
      ? 0
      : Math.hypot(...rotationVector(forward.axes, axesOf(target.rotation)));
  const columns = jacobian(model, pose, 3, 1);
  const manipulability = smallestSingularValue(columns, 3);
  return {
    pose,
    error,
    rotationError,
    reached:
      error <= (options.tolerance ?? DEFAULT_TOLERANCE) &&
      rotationError <= (options.orientation ?? DEFAULT_ORIENTATION),
    manipulability,
    singular: manipulability < (model.singular ?? DEFAULT_SINGULAR),
    damping,
    iterations,
  };
}

/** One seed's whole search. The best pose it found is returned whether or not it reached. */
function solveFrom(target: IkTarget, model: IkModel, options: IkOptions, seed: readonly number[], weight: number): IkSolution {
  const tolerance = options.tolerance ?? DEFAULT_TOLERANCE;
  const wantedRotation = options.orientation ?? DEFAULT_ORIENTATION;
  const iterations = options.iterations ?? DEFAULT_ITERATIONS;
  const rows = target.rotation === undefined ? 3 : 6;
  let pose = clampToLimits(model.joints, seed);
  let damping = options.damping ?? DEFAULT_DAMPING;
  let current = residual(target, model.forward(pose), weight);
  let best = { score: length(current), pose };
  let peak = damping;
  let tried = 0;

  for (let trial = 0; trial < iterations; trial += 1) {
    tried = trial + 1;
    const position = positionError(current);
    const turn = rows === 6 ? Math.hypot(current[3] ?? 0, current[4] ?? 0, current[5] ?? 0) / weight : 0;
    if (position <= tolerance && turn <= wantedRotation) break;

    const columns = jacobian(model, pose, rows, weight);
    peak = Math.max(peak, damping);
    const damped = damping * damping;
    const normal: number[][] = [];
    for (let a = 0; a < rows; a += 1) {
      const line: number[] = [];
      for (let b = 0; b < rows; b += 1) {
        let total = 0;
        for (const column of columns) total += (column[a] as number) * (column[b] as number);
        line.push(a === b ? total + damped : total);
      }
      normal.push(line);
    }
    const step = solveSystem(normal, current);
    const candidate = pose.slice();
    for (let joint = 0; joint < pose.length; joint += 1) {
      let turn = 0;
      for (let row = 0; row < rows; row += 1) {
        turn += ((columns[joint] as number[])[row] as number) * (step[row] as number);
      }
      const held = (candidate[joint] as number) + Math.max(-MAX_STEP, Math.min(MAX_STEP, turn));
      candidate[joint] = held;
    }
    const pulled = clampToLimits(model.joints, candidate);
    const moved = residual(target, model.forward(pulled), weight);
    if (length(moved) < length(current)) {
      pose = pulled;
      current = moved;
      if (length(current) < best.score) best = { score: length(current), pose: pose.slice() };
      damping = Math.max(DAMPING_MIN, damping * 0.6);
    } else {
      damping = Math.min(DAMPING_MAX, damping * 4);
      // At the ceiling the step is almost a gradient descent, and a step that still does not help
      // is this seed's answer: more trials at the same damping would report iterations it never used.
      if (damping >= DAMPING_MAX) break;
    }
  }
  const answer = readingOf(target, model, options, best.pose, peak, tried);
  return answer;
}

/**
 * A pose for a tool target, from any of several starting poses.
 *
 * The best of the seeds is returned, not the first that happened to converge: two seeds that both
 * reach can land on different elbows, and the one that lands closer to singular is the one a policy
 * will struggle with. `closest` is the nearest any seed got, which is a distance the search
 * *achieved* — so it is an upper bound on the true minimum and a refusal states it as such.
 */
export function solveIk(target: IkTarget, model: IkModel, options: IkOptions = {}): IkReading {
  const weight = options.orientationWeight ?? DEFAULT_ORIENTATION_WEIGHT;
  if (model.joints.length === 0) {
    return {
      solution: null,
      refusal: 'this model has no joint that moves, so there is no pose to solve for',
      closest: Number.POSITIVE_INFINITY,
    };
  }
  const seeds = options.seeds ?? defaultSeeds(model.joints);
  if (target.rotation !== undefined && model.forward(seeds[0] ?? []).axes === undefined) {
    return {
      solution: null,
      refusal: 'the target asks for an orientation and this forward path reports no tool frame, so the rotation would be a target nothing measures',
      closest: Number.POSITIVE_INFINITY,
    };
  }
  let best: IkSolution | null = null;
  let closest = Number.POSITIVE_INFINITY;
  for (const seed of seeds) {
    const answer = solveFrom(target, model, options, seed, weight);
    closest = Math.min(closest, answer.error);
    if (best === null) {
      best = answer;
      continue;
    }
    const better = answer.reached && !best.reached;
    const both = answer.reached === best.reached;
    const steadier =
      both &&
      (answer.error < best.error - 1e-9 ||
        (Math.abs(answer.error - best.error) <= 1e-9 && answer.manipulability > best.manipulability));
    if (better || steadier) best = answer;
  }
  const found = best as IkSolution;
  if (found.reached) {
    return { solution: found, refusal: null, closest: found.error };
  }
  const millimetres = (found.error * 1000).toFixed(1);
  return {
    solution: found,
    refusal: `no pose reached it from ${seeds.length} starting poses: the closest any of them got is ${millimetres} mm away`,
    closest: found.error,
  };
}

/**
 * The pose that puts the tool furthest from the base, and that distance.
 *
 * It is what "the arm reaches 0.318 m" means, and it is computed rather than declared: a reach
 * typed into a sentence is a reach that stops being true when the joint table is corrected, and
 * the sentence reading a stale reach is a refusal that refuses the wrong task. Coordinate ascent
 * from four starting poses, so the answer is deterministic and does not depend on a random draw.
 */
export function stretchedPose(model: IkModel): { pose: number[]; reach: number } {
  const norm = (pose: readonly number[]): number => {
    const tool = model.forward(pose).tool;
    return Math.hypot(tool[0], tool[1], tool[2]);
  };
  let best = { pose: model.joints.map(() => 0), reach: 0 };
  for (const seed of defaultSeeds(model.joints)) {
    let pose = clampToLimits(model.joints, seed);
    let reach = norm(pose);
    for (let round = 0; round < 3; round += 1) {
      model.joints.forEach((joint, index) => {
        if (joint.limit === null) return;
        const { lower, upper } = joint.limit;
        for (let step = 0; step <= 8; step += 1) {
          const candidate = pose.slice();
          candidate[index] = lower + ((upper - lower) * step) / 8;
          const measured = norm(candidate);
          if (measured > reach) {
            reach = measured;
            pose = candidate;
          }
        }
      });
    }
    if (reach > best.reach) best = { pose, reach };
  }
  return best;
}
