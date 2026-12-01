import { SO101_JOINTS, SO101_PROXIES, type Pose } from './so101.ts';
import type { UrdfJoint } from './urdf.ts';

/**
 * Forward kinematics over the arm's own joint tree, in the URDF's convention:
 * a joint's origin is a translation and a fixed-axis roll-pitch-yaw in its
 * parent's frame, and the joint then turns about its own axis by the pose angle.
 *
 * Matrices are 4 by 4, column major, the layout both WebGL and three.js use, so
 * nothing has to be transposed on the way to the picture. The arithmetic lives in
 * the shared embodiment module because the sweep, the solver and the drawn arm
 * must be the same poses: two implementations of one chain is two arms. The
 * renderer's spatial station re-exports it, so the viewport keeps its import path.
 */
export type Matrix = Float64Array;

export interface Segment {
  readonly link: string;
  readonly from: readonly [number, number, number];
  readonly to: readonly [number, number, number];
  readonly radius: number;
}

export function identity(): Matrix {
  return Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}

export function multiply(a: Matrix, b: Matrix): Matrix {
  const out = new Float64Array(16);
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 4; row += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) {
        sum += (a[k * 4 + row] as number) * (b[column * 4 + k] as number);
      }
      out[column * 4 + row] = sum;
    }
  }
  return out;
}

/** A translation to `xyz`, then the URDF's fixed-axis roll-pitch-yaw. */
export function originTransform(
  xyz: readonly [number, number, number],
  rpy: readonly [number, number, number],
): Matrix {
  const [roll, pitch, yaw] = rpy;
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  // R = Rz(yaw) * Ry(pitch) * Rx(roll)
  const r00 = cy * cp;
  const r01 = cy * sp * sr - sy * cr;
  const r02 = cy * sp * cr + sy * sr;
  const r10 = sy * cp;
  const r11 = sy * sp * sr + cy * cr;
  const r12 = sy * sp * cr - cy * sr;
  const r20 = -sp;
  const r21 = cp * sr;
  const r22 = cp * cr;
  return Float64Array.from([
    r00, r10, r20, 0,
    r01, r11, r21, 0,
    r02, r12, r22, 0,
    xyz[0], xyz[1], xyz[2], 1,
  ]);
}

/** A rotation of `angle` about a unit `axis`, as a 4 by 4 with no translation. */
export function axisAngle(axis: readonly [number, number, number], angle: number): Matrix {
  const length = Math.hypot(axis[0], axis[1], axis[2]);
  if (length === 0) {
    return identity();
  }
  const x = axis[0] / length;
  const y = axis[1] / length;
  const z = axis[2] / length;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return Float64Array.from([
    t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0,
    t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0,
    t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0,
    0, 0, 0, 1,
  ]);
}

export function transformPoint(matrix: Matrix, point: readonly [number, number, number]): [number, number, number] {
  const x = point[0];
  const y = point[1];
  const z = point[2];
  return [
    (matrix[0] as number) * x + (matrix[4] as number) * y + (matrix[8] as number) * z + (matrix[12] as number),
    (matrix[1] as number) * x + (matrix[5] as number) * y + (matrix[9] as number) * z + (matrix[13] as number),
    (matrix[2] as number) * x + (matrix[6] as number) * y + (matrix[10] as number) * z + (matrix[14] as number),
  ];
}

/**
 * A pose in limits. The scripted track stays inside them, and clamping here means
 * a pose that arrives from anywhere else still describes an arm that exists.
 */
export function clampPose(pose: Pose): number[] {
  return SO101_JOINTS.map((joint, index) => {
    const value = pose[index];
    if (value === undefined || !Number.isFinite(value)) {
      return 0;
    }
    return clampTo(joint, value);
  });
}

/**
 * Each link's frame in the world, from the root out, over any chain this build can express.
 *
 * `pose` carries one angle per *movable* joint in chain order; a `fixed` joint contributes its
 * origin and no degree of freedom, which is why the chain is walked rather than indexed. The
 * parameter exists so a solver can pose a chain the arm's own table does not name — the URDF's
 * tool frame hangs off a fixed joint — without a second implementation of the arithmetic: a
 * solver that unrolled its own chain would be a second arm, and the two would drift.
 */
export function framesForChain(chain: readonly UrdfJoint[], pose: Pose): Map<string, Matrix> {
  const frames = new Map<string, Matrix>();
  frames.set(chain[0]?.parent ?? 'base_link', identity());
  let dof = 0;
  for (const joint of chain) {
    // From the parent's frame, not from whatever was walked last: a tree is not a list, and two
    // joints that share a parent — the jaw and the tool frame both hang off the gripper link —
    // would otherwise compose one onto the other and place the second where it is not.
    let frame = frames.get(joint.parent) ?? identity();
    frame = multiply(frame, originTransform(joint.origin.xyz, joint.origin.rpy));
    if (joint.type !== 'fixed') {
      const value = pose[dof];
      dof += 1;
      const angle = value === undefined || !Number.isFinite(value) ? 0 : clampTo(joint, value);
      frame = multiply(frame, axisAngle(joint.axis, angle));
    }
    frames.set(joint.child, frame);
  }
  return frames;
}

/** One angle held inside one joint's published travel, which is what a pose means here. */
function clampTo(joint: UrdfJoint, value: number): number {
  const limit = joint.limit;
  return limit === null ? value : Math.min(limit.upper, Math.max(limit.lower, value));
}

/** Each link's frame in the world, from the root out. */
export function linkFrames(pose: Pose): Map<string, Matrix> {
  return framesForChain(SO101_JOINTS, pose);
}

/** The arm's capsules in the world, which is what the picture and the sweep share. */
export function segmentsFor(pose: Pose): Segment[] {
  const frames = linkFrames(pose);
  const segments: Segment[] = [];
  for (const proxy of SO101_PROXIES) {
    const frame = frames.get(proxy.link);
    if (frame === undefined) {
      continue;
    }
    segments.push({
      link: proxy.link,
      from: transformPoint(frame, [0, 0, 0]),
      to: transformPoint(frame, proxy.tip),
      radius: proxy.radius,
    });
  }
  return segments;
}

/** Where the tool ends up, which is the one number a pose is usually read by. */
export function toolPoint(pose: Pose): [number, number, number] {
  const segments = segmentsFor(pose);
  const last = segments[segments.length - 1];
  return last === undefined ? [0, 0, 0] : [last.to[0], last.to[1], last.to[2]];
}
