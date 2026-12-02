/**
 * `SELF_COLLISION_AT_ZERO`: two links whose collision geometry overlaps with every joint at zero.
 *
 * The test needs three facts per shape and this file is only the arithmetic over them: where the
 * shape sits inside its link (`LinkShape.origin`), where the link sits in the world at the zero pose
 * (the product of the joint origins from the root out), and what volume the shape occupies (a
 * support function, one per primitive). Nothing here reads a file.
 *
 * What it deliberately does not do:
 *
 * - **It does not test meshes.** A mesh's vertices are not in the contract — the parsers never load
 *   an asset — so a mesh pair is skipped and counted rather than assumed clear. `checkSelfCollision`
 *   returns the skipped count so a caller can say how much of a model was actually looked at.
 * - **It does not test a link against itself, or against the link a joint pins it to.** Two links
 *   that share a joint meet at the frame they share by construction; calling that a collision would
 *   make every healthy model fail. The overlapping pairs worth refusing are the ones no joint
 *   explains.
 * - **It does not test a plane.** A ground plane intersects everything standing on it and is not a
 *   joint failure.
 *
 * The distance test is GJK over the shapes' support functions, which is exact for convex shapes and
 * needs no per-pair special case. "Overlaps" is measured on the shapes shrunk by the policy's
 * tolerance, so a 1 mm tolerance means "penetrates by more than 1 mm" rather than "touches", and one
 * millimetre of rounding at a joint frame cannot raise a refusal.
 */
import type { Embodiment, LinkShape, Quaternion, Transform } from '../embodiment/types.ts';

/** How far apart two shapes are, in metres, below which they are touching. */
export const DEFAULT_SELF_COLLISION_TOLERANCE = 0.001;

type Vec = readonly [number, number, number];

/** One collision shape placed in the world, as a convex volume with a support function. */
type Placed =
  | { readonly kind: 'sphere'; readonly center: Vec; readonly radius: number }
  | { readonly kind: 'capsule'; readonly a: Vec; readonly b: Vec; readonly radius: number }
  | { readonly kind: 'cylinder'; readonly center: Vec; readonly axis: Vec; readonly halfLength: number; readonly radius: number }
  | { readonly kind: 'box'; readonly center: Vec; readonly axes: readonly [Vec, Vec, Vec]; readonly half: Vec };

/** A pair of links whose collision geometry overlaps at the zero pose. */
export interface SelfCollisionPair {
  /** The first link. */
  readonly a: string;
  /** The second link. */
  readonly b: string;
  /** Where the first link's colliding shape was read from. */
  readonly evidence: { readonly file: string; readonly line: number } | null;
}

/** What a pass found, and how much of the model it could look at. */
export interface SelfCollisionResult {
  /** Every overlapping pair, one per pair of links rather than one per shape. */
  readonly pairs: readonly SelfCollisionPair[];
  /** Collision shapes whose convex test ran. */
  readonly tested: number;
  /** Collision shapes skipped because a mesh's vertices are not in the contract. */
  readonly meshesSkipped: number;
}

const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lengthOf = (a: Vec): number => Math.sqrt(dot(a, a));

function unit(a: Vec): Vec {
  const length = lengthOf(a);
  return length < 1e-12 ? [0, 0, 0] : scale(a, 1 / length);
}

function quaternionMultiply(left: Quaternion, right: Quaternion): Quaternion {
  return {
    x: left.w * right.x + left.x * right.w + left.y * right.z - left.z * right.y,
    y: left.w * right.y - left.x * right.z + left.y * right.w + left.z * right.x,
    z: left.w * right.z + left.x * right.y - left.y * right.x + left.z * right.w,
    w: left.w * right.w - left.x * right.x - left.y * right.y - left.z * right.z,
  };
}

function rotate(rotation: Quaternion, point: Vec): Vec {
  const { x, y, z, w } = rotation;
  // v + 2w(q x v) + 2(q x (q x v)), expanded so no temporary vector is built.
  const tx = 2 * (y * point[2] - z * point[1]);
  const ty = 2 * (z * point[0] - x * point[2]);
  const tz = 2 * (x * point[1] - y * point[0]);
  return [
    point[0] + w * tx + (y * tz - z * ty),
    point[1] + w * ty + (z * tx - x * tz),
    point[2] + w * tz + (x * ty - y * tx),
  ];
}

/** `parent` applied to `child`: the child's frame as the parent expresses it. */
function compose(parent: Transform, child: Transform): Transform {
  return {
    translation: add(parent.translation, rotate(parent.rotation, child.translation)),
    rotation: quaternionMultiply(parent.rotation, child.rotation),
  };
}

const IDENTITY: Transform = { translation: [0, 0, 0], rotation: { x: 0, y: 0, z: 0, w: 1 } };

/**
 * Each link's frame in the world with every joint at zero.
 *
 * The zero pose is the joint origins alone: a revolute joint at zero contributes no rotation and a
 * prismatic one no slide, so the chain is the product of `joint.origin`. A joint that cannot reach
 * the root — a model whose tree is broken — leaves its link out rather than placing it at the
 * origin, because a link placed at the world origin is a collision that never happened.
 *
 * Two joints that share a parent and a child share one edge: they carry the same body transform, so
 * composing both would square it. The first is taken and the second is the same edge.
 */
export function zeroPoseFrames(embodiment: Embodiment): Map<string, Transform> {
  const childrenOf = new Map<string, { readonly child: string; readonly origin: Transform }[]>();
  const childNames = new Set<string>();
  for (const joint of embodiment.joints) {
    const edges = childrenOf.get(joint.parent) ?? [];
    if (!edges.some((edge) => edge.child === joint.child)) {
      edges.push({ child: joint.child, origin: joint.origin });
      childrenOf.set(joint.parent, edges);
    }
    childNames.add(joint.child);
  }
  const rooted = embodiment.links.find((link) => link.name === embodiment.rootFrame);
  const root = rooted?.name ?? [...embodiment.links.map((link) => link.name)].find((name) => !childNames.has(name));
  const frames = new Map<string, Transform>();
  if (root === undefined) return frames;
  frames.set(root, IDENTITY);
  const queue = [root];
  while (queue.length > 0) {
    const parent = queue.shift() as string;
    const parentFrame = frames.get(parent);
    if (parentFrame === undefined) continue;
    for (const edge of childrenOf.get(parent) ?? []) {
      if (frames.has(edge.child)) continue;
      frames.set(edge.child, compose(parentFrame, edge.origin));
      queue.push(edge.child);
    }
  }
  return frames;
}

/** A shape's volume in the world, shrunk by `shrink` on every dimension. */
function place(shape: LinkShape, frame: Transform, tolerance: number): Placed | null {
  const pose = compose(frame, shape.origin);
  const { geometry } = shape;
  const position = (local: Vec): Vec => add(pose.translation, rotate(pose.rotation, local));
  const direction = (local: Vec): Vec => rotate(pose.rotation, local);
  switch (geometry.kind) {
    case 'sphere':
      return geometry.radius > tolerance
        ? { kind: 'sphere', center: pose.translation, radius: geometry.radius - tolerance }
        : null;
    case 'capsule': {
      const radius = geometry.radius - tolerance;
      if (radius <= 0) return null;
      const half = Math.max(0, geometry.length / 2 - tolerance);
      return { kind: 'capsule', a: position([0, 0, -half]), b: position([0, 0, half]), radius };
    }
    case 'cylinder': {
      const radius = geometry.radius - tolerance;
      const halfLength = Math.max(0, geometry.length / 2 - tolerance);
      if (radius <= 0) return null;
      return { kind: 'cylinder', center: pose.translation, axis: unit(direction([0, 0, 1])), halfLength, radius };
    }
    case 'box': {
      const half: Vec = [
        Math.max(0, geometry.size[0] / 2 - tolerance),
        Math.max(0, geometry.size[1] / 2 - tolerance),
        Math.max(0, geometry.size[2] / 2 - tolerance),
      ];
      return {
        kind: 'box',
        center: pose.translation,
        axes: [unit(direction([1, 0, 0])), unit(direction([0, 1, 0])), unit(direction([0, 0, 1]))],
        half,
      };
    }
    default:
      return null;
  }
}

function supportOf(shape: Placed, direction: Vec): Vec {
  switch (shape.kind) {
    case 'sphere':
      return add(shape.center, scale(unit(direction), shape.radius));
    case 'capsule':
      return add(dot(sub(shape.b, shape.a), direction) >= 0 ? shape.b : shape.a, scale(unit(direction), shape.radius));
    case 'cylinder': {
      const along = dot(direction, shape.axis);
      const perpendicular = sub(direction, scale(shape.axis, along));
      const rim = scale(unit(perpendicular), shape.radius);
      return add(add(shape.center, scale(shape.axis, along >= 0 ? shape.halfLength : -shape.halfLength)), rim);
    }
    case 'box': {
      let point = shape.center;
      for (let axis = 0; axis < 3; axis += 1) {
        const one = shape.axes[axis] as Vec;
        const reach = (shape.half[axis] as number) * (dot(direction, one) >= 0 ? 1 : -1);
        point = add(point, scale(one, reach));
      }
      return point;
    }
  }
}

function centreOf(shape: Placed): Vec {
  switch (shape.kind) {
    case 'sphere':
    case 'cylinder':
    case 'box':
      return shape.center;
    case 'capsule':
      return scale(add(shape.a, shape.b), 0.5);
  }
}

/** The radius of a ball around `centreOf` that contains the whole shape. */
function boundRadius(shape: Placed): number {
  switch (shape.kind) {
    case 'sphere':
      return shape.radius;
    case 'capsule':
      return lengthOf(sub(shape.b, shape.a)) / 2 + shape.radius;
    case 'cylinder':
      return Math.hypot(shape.halfLength, shape.radius);
    case 'box':
      return Math.hypot(shape.half[0], shape.half[1], shape.half[2]);
  }
}

/** The closest point to the origin on a segment, and the segment reduced to that point. */
function closestOnSegment(a: Vec, b: Vec): { readonly point: Vec; readonly simplex: Vec[] } {
  const ab = sub(b, a);
  const denominator = dot(ab, ab);
  if (denominator < 1e-24) return { point: a, simplex: [a] };
  const t = Math.min(1, Math.max(0, -dot(a, ab) / denominator));
  if (t <= 0) return { point: a, simplex: [a] };
  if (t >= 1) return { point: b, simplex: [b] };
  return { point: add(a, scale(ab, t)), simplex: [a, b] };
}

/**
 * The closest point to the origin on a triangle, and the edges that survived.
 *
 * The barycentric regions are Ericson's `ClosestPtPointTriangle`, written out because a GJK simplex
 * is the one place where an off-by-one in a region test turns into a wrong distance rather than a
 * compile error.
 */
function closestOnTriangle(a: Vec, b: Vec, c: Vec): { readonly point: Vec; readonly simplex: Vec[] } {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = scale(a, -1);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return { point: a, simplex: [a] };

  const bp = scale(b, -1);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return { point: b, simplex: [b] };

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return { point: add(a, scale(ab, v)), simplex: [a, b] };
  }

  const cp = scale(c, -1);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return { point: c, simplex: [c] };

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return { point: add(a, scale(ac, w)), simplex: [a, c] };
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return { point: add(b, scale(sub(c, b), w)), simplex: [b, c] };
  }

  const denominator = va + vb + vc;
  if (Math.abs(denominator) < 1e-24) return { point: a, simplex: [a] };
  const v = vb / denominator;
  const w = vc / denominator;
  return { point: add(a, add(scale(ab, v), scale(ac, w))), simplex: [a, b, c] };
}

/** The closest point to the origin on a tetrahedron, and the face or edge or point that survived. */
function closestOnTetrahedron(a: Vec, b: Vec, c: Vec, d: Vec): { readonly point: Vec; readonly simplex: Vec[] } {
  // Four outward-facing planes, then the closest point among the faces the origin is outside of.
  const faces: readonly (readonly [Vec, Vec, Vec, Vec])[] = [
    [a, b, c, d],
    [a, c, d, b],
    [a, d, b, c],
    [b, d, c, a],
  ];
  let best: { point: Vec; simplex: Vec[] } | null = null;
  for (const [p, q, r, opposite] of faces) {
    const normal = cross(sub(q, p), sub(r, p));
    const outside = dot(normal, sub(opposite, p));
    // The origin is outside a face when it is on the opposite side from the fourth vertex.
    if (dot(normal, sub([0, 0, 0], p)) * Math.sign(outside) > 0) continue;
    const candidate = closestOnTriangle(p, q, r);
    if (best === null || dot(candidate.point, candidate.point) < dot(best.point, best.point)) best = candidate;
  }
  // The origin is inside: every face put it on the inner side.
  if (best === null) return { point: [0, 0, 0], simplex: [a, b, c, d] };
  return best;
}

function cross(a: Vec, b: Vec): Vec {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** The closest point on the current simplex to the origin, with the simplex reduced to it. */
function reduce(simplex: readonly Vec[]): { readonly point: Vec; readonly simplex: Vec[] } {
  if (simplex.length >= 4) return closestOnTetrahedron(simplex[0] as Vec, simplex[1] as Vec, simplex[2] as Vec, simplex[3] as Vec);
  if (simplex.length === 3) return closestOnTriangle(simplex[0] as Vec, simplex[1] as Vec, simplex[2] as Vec);
  if (simplex.length === 2) return closestOnSegment(simplex[0] as Vec, simplex[1] as Vec);
  return { point: simplex[0] as Vec, simplex: [...simplex] };
}

/**
 * The distance between two convex shapes, zero when they overlap.
 *
 * GJK: walk a simplex inside the Minkowski difference toward the origin. Each step asks the pair for
 * their combined support point in the direction of the closest point found so far; when that point
 * buys no progress the closest point is the distance. The returned number is an upper bound on the
 * true distance that is tight to floating point, so a caller comparing it against a tolerance can
 * only ever refuse a pair that really is that close.
 */
export function convexDistance(a: Placed, b: Placed, iterations = 48): number {
  const support = (direction: Vec): Vec => sub(supportOf(a, direction), supportOf(b, scale(direction, -1)));
  let direction = sub(centreOf(b), centreOf(a));
  if (dot(direction, direction) < 1e-18) direction = [1, 0, 0];

  let simplex: Vec[] = [support(direction)];
  let closest = reduce(simplex);
  simplex = closest.simplex;

  for (let step = 0; step < iterations; step += 1) {
    const squared = dot(closest.point, closest.point);
    if (squared < 1e-20) return 0;
    const next = support(scale(closest.point, -1));
    // No progress: the support point in the direction of the closest point found so far sits no
    // further from the origin than that point does, so the walk has converged on the distance.
    // (A bound-comparison here instead accepts any point whose support is *behind* it, which is
    // exactly the state the first iteration of an overlapping pair is in.)
    if (squared - dot(next, closest.point) <= 1e-10 * squared) return Math.sqrt(squared);
    if (simplex.some((point) => dot(sub(point, next), sub(point, next)) < 1e-24)) return Math.sqrt(squared);
    simplex = [...simplex, next];
    const reduced = reduce(simplex);
    // A simplex that did not shrink and did not improve is a cycle, not a convergence.
    if (reduced.simplex.length === simplex.length && dot(reduced.point, reduced.point) >= squared) {
      return Math.sqrt(squared);
    }
    simplex = reduced.simplex;
    closest = reduced;
  }
  return Math.sqrt(dot(closest.point, closest.point));
}

/** Every link a joint pins directly to `link`, in either direction. */
function neighbours(embodiment: Embodiment): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  const link = (name: string): Set<string> => {
    const held = map.get(name) ?? new Set<string>();
    map.set(name, held);
    return held;
  };
  for (const joint of embodiment.joints) {
    link(joint.parent).add(joint.child);
    link(joint.child).add(joint.parent);
  }
  return map;
}

/**
 * Every pair of links whose collision geometry overlaps with the model at zero.
 *
 * A pair is reported once, named by its two links: a person reads which two parts of the robot are
 * inside each other, not which two geoms.
 */
export function selfCollisionsAtZero(
  embodiment: Embodiment | null | undefined,
  tolerance = DEFAULT_SELF_COLLISION_TOLERANCE,
): SelfCollisionResult {
  if (embodiment === null || embodiment === undefined) return { pairs: [], tested: 0, meshesSkipped: 0 };
  const frames = zeroPoseFrames(embodiment);
  const joined = neighbours(embodiment);

  const placed: { readonly link: string; readonly shape: LinkShape; readonly volume: Placed; readonly centre: Vec; readonly radius: number }[] = [];
  let meshesSkipped = 0;
  for (const link of embodiment.links) {
    const frame = frames.get(link.name);
    if (frame === undefined) continue;
    for (const shape of link.collisions) {
      if (shape.geometry.kind === 'mesh' || shape.geometry.kind === 'plane') {
        meshesSkipped += shape.geometry.kind === 'mesh' ? 1 : 0;
        continue;
      }
      const volume = place(shape, frame, tolerance);
      if (volume === null) continue;
      placed.push({ link: link.name, shape, volume, centre: centreOf(volume), radius: boundRadius(volume) });
    }
  }

  const pairs = new Map<string, SelfCollisionPair>();
  for (let i = 0; i < placed.length; i += 1) {
    for (let j = i + 1; j < placed.length; j += 1) {
      const left = placed[i] as (typeof placed)[number];
      const right = placed[j] as (typeof placed)[number];
      if (left.link === right.link) continue;
      if (joined.get(left.link)?.has(right.link) === true) continue;
      const key = left.link < right.link ? `${left.link}\u0000${right.link}` : `${right.link}\u0000${left.link}`;
      if (pairs.has(key)) continue;
      // Balls around the two shapes, which is the whole broad phase: two shapes further apart than
      // their bounds cannot meet, and this is what keeps a large model's pair count cheap.
      const separation = lengthOf(sub(right.centre, left.centre));
      if (separation > left.radius + right.radius + tolerance) continue;
      if (convexDistance(left.volume, right.volume) > 0) continue;
      const provenance = left.shape.provenance;
      pairs.set(key, {
        a: left.link,
        b: right.link,
        evidence: 'file' in provenance && provenance.file !== null ? { file: provenance.file, line: typeof provenance.line === 'number' ? provenance.line : 1 } : null,
      });
    }
  }

  return { pairs: [...pairs.values()], tested: placed.length, meshesSkipped };
}
