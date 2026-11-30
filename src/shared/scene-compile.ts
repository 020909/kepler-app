/**
 * A scene plan, compiled to MJCF.
 *
 * The rule the research settles on is that a language model never writes XML: it writes a plan,
 * and deterministic code writes the file. This is that code. It is pure string building over
 * numbers, so the same plan compiles to the same bytes on any machine, and a plan that asks for
 * something impossible is refused before a file exists rather than producing one MuJoCo loads and
 * nobody reads.
 *
 * Three constructions here are not obvious and each has a test:
 *
 * - **A cup is not two coaxial cylinders.** A primitive cylinder in MJCF is a capped surface, so
 *   two of them nested make a plug with a lid. A vessel is a base disc plus a ring of wall
 *   segments: open at the mouth, hollow inside, and graspable from the side.
 * - **A drawer is a tray on a slide joint**, and its interior box is written into the file's
 *   metadata so the success predicate reads the joint's frame rather than guessing where the tray
 *   went.
 * - **A parented body's `at` is in the world.** The compiler subtracts the parent's position, so a
 *   plan never has to do relative arithmetic and two copies of one scene cannot drift.
 */
import type { SceneJoint, SceneObject, ScenePlan, Triple } from './scene.ts';
import { fitWarnings, orderedObjects, resolveAssumptions } from './scene.ts';

/** A box in a body's own frame: an interior a success predicate can read. */
export interface Aabb {
  readonly centre: Triple;
  readonly half: Triple;
}

export interface ResolvedGeom {
  readonly name: string;
  readonly type: 'box' | 'cylinder' | 'sphere' | 'capsule';
  /** A box's half extents (three), a cylinder's `[radius, halfHeight]` (two), a sphere's radius (one). */
  readonly size?: readonly number[];
  readonly pos?: Triple;
  readonly fromto?: readonly [Triple, Triple];
  readonly radius?: number;
  readonly axisangle?: { readonly axis: Triple; readonly angle: number };
  readonly mass: number;
  readonly rgba: readonly [number, number, number, number];
}

export interface ResolvedBody {
  readonly id: string;
  readonly pos: Triple;
  readonly parent: string | null;
  readonly joint: SceneJoint | null;
  readonly free: boolean;
  readonly mass: number;
  readonly geoms: readonly ResolvedGeom[];
  /** The open inside of a vessel, in this body's frame; null for a solid. */
  readonly interior: Aabb | null;
}

/** One joint of the arm, as the compiler needs it. Structurally the URDF reader's own type. */
export interface ArmJoint {
  readonly name: string;
  readonly parent: string;
  readonly child: string;
  readonly origin: { readonly xyz: Triple; readonly rpy: Triple };
  readonly axis: Triple;
  readonly limit: { readonly lower: number; readonly upper: number } | null;
}

/** One capsule of the arm, as the viewport's own proxy type. */
export interface ArmProxy {
  readonly link: string;
  readonly tip: Triple;
  readonly radius: number;
}

export interface ArmModel {
  readonly joints: readonly ArmJoint[];
  readonly proxies: readonly ArmProxy[];
  /** Where the arm's own base link sits, from the plan. */
  readonly base: Triple;
  readonly rgba?: readonly [number, number, number, number];
}

/** How many boxes a cup's wall is made of. An assumption, printed with the scene. */
export const CUP_WALL_SEGMENTS = 12;

/**
 * The finger's own shape, in its link's frame: 55 mm long, with 6 mm of it above the tool point.
 *
 * These live here rather than inside `jawGeometry` because the grasp width depends on them: the
 * jaws can only close on the part of an object that the faces actually span in height, so the band
 * is `[grasp - fingerDepth, grasp + fingerTop]` in the object's frame.
 */
export const FINGER_HALF_LENGTH_M = 0.0275;
export const FINGER_TOP_M = 0.006;
export const FINGER_DEPTH_M = FINGER_HALF_LENGTH_M - FINGER_TOP_M;

const ARM_RGBA: readonly [number, number, number, number] = [0.86, 0.72, 0.12, 1];

function halfOf(size: Triple): Triple {
  return [size[0] / 2, size[1] / 2, size[2] / 2];
}

function volumeOfBox(half: Triple): number {
  return half[0] * 2 * (half[1] * 2) * (half[2] * 2);
}

function cylinderVolume(radius: number, halfHeight: number): number {
  return Math.PI * radius * radius * halfHeight * 2;
}

/**
 * The cup's parts, in the cup's own frame.
 *
 * The base is a disc one wall thick and the wall is a ring of boxes whose top is left open. Volume
 * decides each part's share of the assumed mass, so the number in `assumed` is the mass of the
 * whole vessel rather than of one of its pieces.
 */
export function cupParts(
  radius: number,
  height: number,
  wall: number,
  rgba: readonly [number, number, number, number],
  massKg: number,
): { geoms: ResolvedGeom[]; interior: Aabb } {
  const baseVolume = cylinderVolume(radius, wall / 2);
  const wallHalfHeight = (height - wall) / 2;
  const midRadius = radius - wall / 2;
  const chordHalf = midRadius * Math.sin(Math.PI / CUP_WALL_SEGMENTS) * 1.06;
  const segmentHalf: Triple = [chordHalf, wall / 2, wallHalfHeight];
  const segmentVolume = volumeOfBox(segmentHalf);
  const total = baseVolume + segmentVolume * CUP_WALL_SEGMENTS;
  const perSegmentMass = total > 0 ? (massKg * segmentVolume) / total : 0;
  const geoms: ResolvedGeom[] = [
    {
      name: 'cup_base',
      type: 'cylinder',
      size: [radius, wall / 2],
      pos: [0, 0, -height / 2 + wall / 2],
      mass: total > 0 ? (massKg * baseVolume) / total : massKg,
      rgba,
    },
  ];
  for (let segment = 0; segment < CUP_WALL_SEGMENTS; segment += 1) {
    const angle = ((segment + 0.5) * Math.PI * 2) / CUP_WALL_SEGMENTS;
    geoms.push({
      name: `cup_wall_${String(segment).padStart(2, '0')}`,
      type: 'box',
      size: segmentHalf,
      pos: [midRadius * Math.cos(angle), midRadius * Math.sin(angle), wall / 2],
      axisangle: { axis: [0, 0, 1], angle },
      mass: perSegmentMass,
      rgba,
    });
  }
  return {
    geoms,
    interior: { centre: [0, 0, wall / 2], half: [radius - wall, radius - wall, wallHalfHeight] },
  };
}

/**
 * A tray: a floor and four walls, with the inside stated rather than derived by the reader.
 *
 * The centre of the interior is at `z = wall / 2` in the body's frame, because the floor occupies
 * the bottom `wall` and the mouth is the top face.
 */
export function trayParts(
  size: Triple,
  wall: number,
  rgba: readonly [number, number, number, number],
  massKg: number | null,
): { geoms: ResolvedGeom[]; interior: Aabb } {
  const half = halfOf(size);
  const floor: ResolvedGeom = {
    name: 'floor',
    type: 'box',
    size: [half[0], half[1], wall / 2],
    pos: [0, 0, -half[2] + wall / 2],
    mass: 1,
    rgba,
  };
  const longWall: ResolvedGeom = {
    name: 'wall_y',
    type: 'box',
    size: [half[0], wall / 2, (size[2] - wall) / 2],
    pos: [0, half[1] - wall / 2, wall / 2],
    mass: 1,
    rgba,
  };
  const shortWall: ResolvedGeom = {
    name: 'wall_x',
    type: 'box',
    size: [wall / 2, half[1] - wall, (size[2] - wall) / 2],
    pos: [half[0] - wall / 2, 0, wall / 2],
    mass: 1,
    rgba,
  };
  const parts: ResolvedGeom[] = [
    floor,
    { ...longWall, name: 'wall_front', pos: [0, half[1] - wall / 2, wall / 2] },
    { ...longWall, name: 'wall_back', pos: [0, -half[1] + wall / 2, wall / 2] },
    { ...shortWall, name: 'wall_right', pos: [half[0] - wall / 2, 0, wall / 2] },
    { ...shortWall, name: 'wall_left', pos: [-half[0] + wall / 2, 0, wall / 2] },
  ];
  const volumes = parts.map((part) => volumesOf(part));
  const total = volumes.reduce((sum, value) => sum + value, 0);
  const mass = massKg ?? 1;
  const geoms = parts.map((part, index) => ({
    ...part,
    name: `tray_${part.name}`,
    mass: total > 0 ? (mass * (volumes[index] as number)) / total : mass / parts.length,
  }));
  return {
    geoms,
    interior: {
      centre: [0, 0, wall / 2],
      half: [half[0] - wall, half[1] - wall, (size[2] - wall) / 2],
    },
  };
}

function geomsFor(object: SceneObject): { geoms: ResolvedGeom[]; interior: Aabb | null } {
  const rgba = object.rgba ?? [0.55, 0.55, 0.58, 1];
  if (object.prim === 'cup' && object.radius !== undefined && object.height !== undefined && object.wall !== undefined) {
    return cupParts(object.radius, object.height, object.wall, rgba, object.massKg ?? 0.1);
  }
  if (object.prim === 'tray' && object.size !== undefined && object.wall !== undefined) {
    return trayParts(object.size, object.wall, rgba, object.massKg ?? null);
  }
  if (object.prim === 'box' && object.size !== undefined) {
    const half = halfOf(object.size);
    return {
      geoms: [
        {
          name: `${object.id}_box`,
          type: 'box',
          size: half,
          mass: object.massKg ?? Math.max(0.001, volumeOfBox(half) * 250),
          rgba,
        },
      ],
      interior: null,
    };
  }
  if (object.prim === 'sphere' && object.radius !== undefined) {
    return {
      geoms: [
        {
          name: `${object.id}_sphere`,
          type: 'sphere',
          size: [object.radius],
          mass: object.massKg ?? 0.05,
          rgba,
        },
      ],
      interior: null,
    };
  }
  if ((object.prim === 'cylinder' || object.prim === 'cup') && object.radius !== undefined && object.height !== undefined) {
    return {
      geoms: [
        {
          name: `${object.id}_cylinder`,
          type: 'cylinder',
          size: [object.radius, object.height / 2],
          mass: object.massKg ?? 0.1,
          rgba,
        },
      ],
      interior: null,
    };
  }
  throw new Error(`${object.id} is a ${object.prim} with no geometry; validatePlan should have refused it`);
}

/**
 * The bodies a plan describes, with world positions resolved and every vessel's inside stated.
 *
 * A body that hangs off another is a child in the file, and its `pos` here is still world: the
 * compiler is the only place that converts, so a plan and a test read the same coordinates.
 */
export function resolvedBodies(plan: ScenePlan): readonly ResolvedBody[] {
  return orderedObjects(plan).map((object) => {
    const geometry = geomsFor(object);
    const mass = object.massKg ?? geometry.geoms.reduce((sum, geom) => sum + geom.mass, 0);
    return {
      id: object.id,
      pos: object.at,
      parent: object.parent ?? null,
      joint: object.joint ?? null,
      free: object.static !== true && (object.joint === null || object.joint === undefined),
      mass,
      geoms: geometry.geoms,
      interior: geometry.interior,
    };
  });
}

// --- XML -------------------------------------------------------------------------------------

function fmt(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(9).replace(/0+$/, '').replace(/\.$/, '');
}

function triple(values: Triple): string {
  return `${fmt(values[0])} ${fmt(values[1])} ${fmt(values[2])}`;
}

function volumesOf(part: ResolvedGeom): number {
  const half = part.size;
  if (half === undefined) return 1;
  if (part.type === 'box') return (half[0] ?? 0) * 2 * ((half[1] ?? 0) * 2) * ((half[2] ?? 0) * 2);
  return 1;
}

/** The URDF's fixed-axis roll-pitch-yaw, as a quaternion. */
export function quaternionFromRpy(rpy: Triple): readonly [number, number, number, number] {
  const [roll, pitch, yaw] = rpy.map((value) => value / 2) as [number, number, number];
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const w = cr * cp * cy + sr * sp * sy;
  const x = sr * cp * cy - cr * sp * sy;
  const y = cr * sp * cy + sr * cp * sy;
  const z = cr * cp * sy - sr * sp * cy;
  return [w, x, y, z];
}

function geomXml(geom: ResolvedGeom): string {
  const attributes = [`name="${geom.name}"`, `type="${geom.type}"`];
  if (geom.size !== undefined) attributes.push(`size="${geom.size.map(fmt).join(' ')}"`);
  if (geom.pos !== undefined) attributes.push(`pos="${triple(geom.pos)}"`);
  if (geom.fromto !== undefined) {
    attributes.push(`fromto="${triple(geom.fromto[0])} ${triple(geom.fromto[1])}"`);
  }
  if (geom.axisangle !== undefined) {
    attributes.push(`axisangle="${triple(geom.axisangle.axis)} ${fmt(geom.axisangle.angle)}"`);
  }
  attributes.push(`mass="${fmt(geom.mass)}"`);
  attributes.push(`rgba="${geom.rgba.map(fmt).join(' ')}"`);
  return `      <geom ${attributes.join(' ')}/>`;
}

function bodyXml(body: ResolvedBody, parents: ReadonlyMap<string, ResolvedBody>): string {
  const parent = body.parent === null ? undefined : parents.get(body.parent);
  const pos: Triple =
    parent === undefined
      ? body.pos
      : [body.pos[0] - parent.pos[0], body.pos[1] - parent.pos[1], body.pos[2] - parent.pos[2]];
  const lines: string[] = [`    <body name="${body.id}" pos="${triple(pos)}">`];
  if (body.free) {
    lines.push(`      <freejoint name="${body.id}_free"/>`);
  }
  if (body.joint !== null) {
    const range = `${fmt(body.joint.range[0])} ${fmt(body.joint.range[1])}`;
    lines.push(
      `      <joint name="${body.id}_slide" type="${body.joint.type === 'slide' ? 'slide' : 'hinge'}" axis="${triple(body.joint.axis)}" range="${range}"/>`,
    );
  }
  for (const geom of body.geoms) lines.push(geomXml(geom));
  lines.push('    </body>');
  return lines.join('\n');
}

/**
 * The jaw's own geometry, derived from the arm's chain rather than retyped.
 *
 * Two facts are read out of the published model and nothing is guessed:
 *
 * - **Where the tool point is.** The last proxy's tip, expressed in the wrist link's frame, is where
 *   the kinematic plan puts its grasp target; the fingers are hung around that point.
 * - **Which way is down.** From the jaw's own origin toward that tip. It is the direction the jaw
 *   length already points, so a jaw that hangs below its pivot gets fingers that hang below it.
 *
 * The finger *faces* are this build's own numbers, and they say so: the URDF carries the jaw as an
 * STL mesh and a mesh is not a gap, which is the same sentence `SO101_GRASP` already prints for the
 * declared opening. What is modelled here is a parallel jaw: one face fixed to the wrist, one on a
 * prismatic carriage, the gap driven linearly by the published jaw joint through an equality
 * constraint. The URDF's single hinge is a linkage, not a jaw, and pretending otherwise would put a
 * finger on the hinge axis where it can rotate and touch nothing.
 */
export interface JawFingers {
  /** Metres between the faces, fully open. */
  readonly gapOpenM: number;
  /** Metres between the faces, fully closed. Below the object's width, so the close is a squeeze. */
  readonly gapClosedM: number;
  /** Half thickness of a face along the closing axis. */
  readonly halfThicknessM: number;
  /** Half width of a face across the object. */
  readonly halfWidthM: number;
  /** Half length of a face along the tool axis. */
  readonly halfLengthM: number;
  /** How far the top of a face sits above the tool point, along the tool axis. */
  readonly topM: number;
  /** Mass of a face, kilograms. */
  readonly faceMassKg: number;
}

/** Where the fingers sit, in the wrist link's frame: the tool point, the two axes, and the numbers. */
export interface JawGeometry {
  readonly tool: Triple;
  readonly down: Triple;
  readonly across: Triple;
  readonly fingers: JawFingers;
}

/**
 * How wide an object is across the narrowest horizontal direction, over the parts the jaws span.
 *
 * The jaw's closed gap has to be a number the object's own surface can meet, and a radius is not
 * that number. This cup's shell is a ring of boxes: their corners stand outside the circle they are
 * placed on, so a gap of twice the radius closes on air, and the jaw then carries the cup only when
 * the cup happens to be off-centre enough to be pinched. The width is read from the parts instead —
 * the support of each part's footprint in a direction, summed with the support in the opposite
 * direction — and only parts whose own height overlaps the finger's band can contribute, because a
 * part below the fingertips is a part the jaw cannot close on.
 */
export function lateralWidthM(parts: readonly ResolvedGeom[], bandBottom: number, bandTop: number): number | null {
  const reachable = parts.filter((part) => {
    const centre = part.pos ?? [0, 0, 0];
    const size = part.size ?? [];
    const lift = part.type === 'cylinder' || part.type === 'sphere' ? (size[1] ?? size[0] ?? 0) : part.type === 'box' ? (size[2] ?? 0) : 0;
    return centre[2] + lift >= bandBottom && centre[2] - lift <= bandTop;
  });
  if (reachable.length === 0) return null;
  let width = Number.POSITIVE_INFINITY;
  for (let step = 0; step < 180; step += 1) {
    const angle = (step * Math.PI) / 180;
    const u: Triple = [Math.cos(angle), Math.sin(angle), 0];
    // The object is the union of its parts, so a side is the farthest *part* on that side, never the
    // nearest: a small part that happens to sit on the axis does not make the vessel thin.
    const front = Math.max(...reachable.map((part) => supportOf(part, u)));
    const back = Math.max(...reachable.map((part) => supportOf(part, [-u[0], -u[1], 0])));
    if (front + back < width) width = front + back;
  }
  return Number.isFinite(width) ? width : null;
}

/** A part's farthest point along one horizontal direction, from its own footprint. */
function supportOf(part: ResolvedGeom, u: Triple): number {
  const centre = part.pos ?? [0, 0, 0];
  const size = part.size ?? [];
  const reach = centre[0] * u[0] + centre[1] * u[1];
  if (part.type === 'cylinder' || part.type === 'sphere') return reach + (size[0] ?? 0);
  if (part.type !== 'box') {
    // A capsule or an unhandled primitive: its bounding radius is wider than its outline, which
    // over-reports the width and can only make the gap tighter than it needs to be.
    return reach + Math.hypot(size[0] ?? 0, size[1] ?? 0);
  }
  const [halfX, halfY] = [size[0] ?? 0, size[1] ?? 0];
  const tilt = part.axisangle ?? null;
  if (tilt !== null && Math.abs(Math.abs(tilt.axis[2]) - 1) > 1e-6) return reach + Math.hypot(halfX, halfY);
  const angle = tilt?.axis[2] !== undefined && tilt.axis[2] < 0 ? -tilt.angle : (tilt?.angle ?? 0);
  // The box's local x, which is what `axisangle` rotates, and its local y a quarter turn on.
  const along: [number, number] = [Math.cos(angle), Math.sin(angle)];
  const across: [number, number] = [-Math.sin(angle), Math.cos(angle)];
  return reach + halfX * Math.abs(along[0] * u[0] + along[1] * u[1]) + halfY * Math.abs(across[0] * u[0] + across[1] * u[1]);
}

/**
 * What the jaws are asked to meet: the object's width where they close, and how far in they go.
 *
 * `widthM` is measured from the object's own parts (see `lateralWidthM`); the squeeze is how far
 * inside that width each face is driven, which is what turns the close into a press rather than a
 * slide past the shell; the clearance is how much room the open jaw leaves for the descent.
 */
export interface JawContact {
  readonly widthM: number;
  readonly squeezeM: number;
  readonly clearanceM: number;
}

/**
 * The finger geometry for one arm and one object.
 *
 * The closed gap is the object's own width across the direction the jaws close, less a squeeze on
 * each side, so the close presses on the shell rather than meeting air; the open gap clears it by
 * the declared clearance a side so the descent does not scrape. With no measured width — a scene
 * that has not been resolved, or a caller that only knows a radius — the radius-based estimate is
 * what there is, and it is stated as the estimate it is.
 */
export function jawGeometry(arm: ArmModel, objectRadiusM: number, contact: JawContact | null = null): JawGeometry | null {
  const jaw = arm.joints.find((joint) => joint.name === 'gripper');
  const jawProxy = arm.proxies.find((proxy) => proxy.link === 'moving_jaw_so101_v1_link');
  if (jaw === undefined || jawProxy === undefined) return null;
  const [w, x, y, z] = quaternionFromRpy(jaw.origin.rpy);
  const tip = rotateByQuaternion([w, x, y, z], jawProxy.tip);
  const tool: Triple = [jaw.origin.xyz[0] + tip[0], jaw.origin.xyz[1] + tip[1], jaw.origin.xyz[2] + tip[2]];
  /**
   * The tool axis is the jaw's own length direction, not the line from the wrist to the tip.
   *
   * The jaw hangs off the wrist by two centimetres of offset, so the vector between the two origins
   * is diagonal and fingers hung along it would grip a tilted cup diagonally. The jaw's published
   * proxy points along its length; rotated into the wrist's frame that is the direction the fingers
   * hang in, and at a top grasp it is straight down.
   */
  const length = Math.hypot(tip[0], tip[1], tip[2]);
  if (length < 1e-6) return null;
  const down: Triple = [tip[0] / length, tip[1] / length, tip[2] / length];
  // The closing axis is the wrist's own x, orthogonalised against `down` so the two are a frame.
  const seed: Triple = Math.abs(down[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0];
  const across = normalise(cross(down, seed));
  const width = contact?.widthM ?? 2 * objectRadiusM * 1.25;
  const squeeze = contact?.squeezeM ?? 0.002;
  const clearance = contact?.clearanceM ?? 0.015;
  return {
    tool,
    down,
    across,
    fingers: {
      /**
       * The open gap is the object's width plus room to descend around it.
       *
       * A radius is not the object's width: this cup's shell is a ring of boxes whose corners stand
       * outside the circle they are placed on, so a gap derived from the radius alone is 6 mm too
       * narrow for the cup it is meant to clear, and the fingers then scrape it on the way in and
       * carry it out on the way up.
       */
      gapOpenM: width + 2 * clearance,
      /**
       * The closed gap is narrower than the shell by the squeeze on each side, and that is the
       * whole grasp: at `width + 1.35 mm` a side the faces meet nothing, the close is air, and the
       * cup is carried only when it happens to sit off-centre enough to be pinched (measured: 32 of
       * 200 episodes never lifted it). Closing inside the shell makes the servo stall against the
       * contact, and the force it stalls at is the grip.
       */
      gapClosedM: width - 2 * squeeze,
      halfThicknessM: 0.004,
      halfWidthM: 0.010,
      halfLengthM: FINGER_HALF_LENGTH_M,
      topM: FINGER_TOP_M,
      faceMassKg: 0.02,
    },
  };
}

function cross(a: Triple, b: Triple): Triple {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalise(v: Triple): Triple {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

function rotateByQuaternion(q: readonly [number, number, number, number], point: Triple): Triple {
  const [w, x, y, z] = q;
  const tx = 2 * (y * point[2] - z * point[1]);
  const ty = 2 * (z * point[0] - x * point[2]);
  const tz = 2 * (x * point[1] - y * point[0]);
  return [
    point[0] + w * tx + (y * tz - z * ty),
    point[1] + w * ty + (z * tx - x * tz),
    point[2] + w * tz + (x * ty - y * tx),
  ];
}

/** A point along the finger axes, in the wrist link's frame. */
function onFingers(geometry: JawGeometry, lateral: number, depth: number): Triple {
  const { tool, down, across } = geometry;
  return [
    tool[0] + across[0] * lateral + down[0] * depth,
    tool[1] + across[1] * lateral + down[1] * depth,
    tool[2] + across[2] * lateral + down[2] * depth,
  ];
}

/**
 * The finger assembly, as XML, inside the wrist link's body.
 *
 * The faces' boxes are written with their own axes, so a box's `size` is (thickness, length, width)
 * in an orientation whose x is the closing axis and whose y is the tool axis.
 */
function fingersXml(geometry: JawGeometry): string[] {
  const { fingers, down, across } = geometry;
  /**
   * Both faces move, half the gap change each, so the pinch stays centred on the tool axis at every
   * opening.
   *
   * One face fixed to the wrist cannot work: it has to sit where the *closed* pair puts it, which is
   * inside the object's own width, so the finger scrapes the object on the way down and the cup is
   * pushed off its pose before the close begins — measured, the tool stalled 50 mm short of the grasp
   * with `cup_wall_07 <-> jaw_fixed_face` in contact at the rim. With both faces on carriages driven
   * by the same joint value, the open jaw clears the object on both sides and the closed jaw presses
   * on both, and the object's own width decides the gap.
   */
  const half = (fingers.gapOpenM - fingers.gapClosedM) / 2;
  const depth = fingers.halfLengthM - fingers.topM;
  const closed = fingers.gapClosedM / 2 + fingers.halfThicknessM;
  const open = closed + half;
  const above = onFingers(geometry, open, depth);
  const below = onFingers(geometry, -open, depth);
  const width = normalise(cross(down, across));
  const frame = quaternionFromBasis(across, down, width);
  const face = `type="box" size="${fmt(fingers.halfThicknessM)} ${fmt(fingers.halfLengthM)} ${fmt(fingers.halfWidthM)}" mass="${fmt(fingers.faceMassKg)}" rgba="0.22 0.24 0.28 1" contype="2" conaffinity="1"`;
  /**
   * The slide axis is the jaw frame's own **z**, which is `across`.
   *
   * MuJoCo resolves a body joint's axis in the frame the body hangs in, not in the frame its own
   * `quat` gives it, and `across` is the jaw frame's z. Written as `1 0 0` the carriage travelled
   * sideways: the faces swept past the cup perpendicular to it, the close was a swipe, and the cup
   * was carried only when the sweep happened to catch it.
   */
  const carriage = (body: string, joint: string, axis: string, at: Triple, geom: string): string[] => [
    `          <body name="${body}" pos="${triple(at)}" quat="${quatTriple(frame)}">`,
    `            <joint name="${joint}" type="slide" axis="${axis}" range="0 ${fmt(half)}" damping="0.4"/>`,
    `            <inertial pos="0 0 0" mass="${fmt(fingers.faceMassKg)}" diaginertia="1e-5 1e-5 1e-5"/>`,
    `            <geom name="${geom}" ${face}/>`,
    '          </body>',
  ];
  return [
    '        <body name="jaw_frame" pos="0 0 0">',
    `          <inertial pos="0 0 0" mass="0.0001" diaginertia="1e-8 1e-8 1e-8"/>`,
    ...carriage('jaw_carriage_b', 'jaw_slide_b', '0 0 1', above, 'jaw_fixed_face'),
    ...carriage('jaw_carriage', 'jaw_slide', '0 0 -1', below, 'jaw_moving_face'),
    '        </body>',
  ];
}

/** A rotation matrix's quaternion, so a finger box's frame can be written as one attribute. */
function quaternionFromBasis(x: Triple, y: Triple, z: Triple): readonly [number, number, number, number] {
  const m = [
    [x[0], y[0], z[0]],
    [x[1], y[1], z[1]],
    [x[2], y[2], z[2]],
  ];
  const trace = m[0]![0]! + m[1]![1]! + m[2]![2]!;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    return [s / 4, (m[2]![1]! - m[1]![2]!) / s, (m[0]![2]! - m[2]![0]!) / s, (m[1]![0]! - m[0]![1]!) / s];
  }
  if (m[0]![0]! > m[1]![1]! && m[0]![0]! > m[2]![2]!) {
    const s = Math.sqrt(1 + m[0]![0]! - m[1]![1]! - m[2]![2]!) * 2;
    return [(m[2]![1]! - m[1]![2]!) / s, s / 4, (m[0]![1]! + m[1]![0]!) / s, (m[0]![2]! + m[2]![0]!) / s];
  }
  if (m[1]![1]! > m[2]![2]!) {
    const s = Math.sqrt(1 + m[1]![1]! - m[0]![0]! - m[2]![2]!) * 2;
    return [(m[0]![2]! - m[2]![0]!) / s, (m[0]![1]! + m[1]![0]!) / s, s / 4, (m[1]![2]! + m[2]![1]!) / s];
  }
  const s = Math.sqrt(1 + m[2]![2]! - m[0]![0]! - m[1]![1]!) * 2;
  return [(m[1]![0]! - m[0]![1]!) / s, (m[0]![2]! + m[2]![0]!) / s, (m[1]![2]! + m[2]![1]!) / s, s / 4];
}

function quatTriple(q: readonly [number, number, number, number]): string {
  return `${fmt(q[0])} ${fmt(q[1])} ${fmt(q[2])} ${fmt(q[3])}`;
}

/** The arm as a chain of bodies, one capsule per link, its joints exactly the published ones. */
function armXml(arm: ArmModel, jaw: JawGeometry | null): string {
  const base = arm.base;
  const first = arm.joints[0];
  const proxies = new Map(arm.proxies.map((proxy) => [proxy.link, proxy]));
  const lines: string[] = [`    <body name="arm_base" pos="${triple(base)}">`];
  const baseProxy = first === undefined ? undefined : proxies.get(first.parent);
  if (baseProxy !== undefined) {
    lines.push(
      `      <geom name="arm_base_capsule" type="capsule" fromto="0 0 0 ${triple(baseProxy.tip)}" size="${fmt(baseProxy.radius)}" rgba="${ARM_RGBA.map(fmt).join(' ')}"${jaw === null ? '' : ' contype="2" conaffinity="1"'}/>`,
    );
  }
  // Each link nests inside its parent, which is the whole point of a chain: a body closed in the
  // same iteration that opened it is a limb bolted to the base, and a joint on it rotates nothing
  // downstream. The indentation grows with depth so the file reads as the tree it is.
  for (const [index, joint] of arm.joints.entries()) {
    const [w, x, y, z] = quaternionFromRpy(joint.origin.rpy);
    const limit = joint.limit === null ? '' : ` range="${fmt(joint.limit.lower)} ${fmt(joint.limit.upper)}"`;
    const indent = '      ' + '  '.repeat(index);
    lines.push(
      `${indent}<body name="${joint.child}" pos="${triple(joint.origin.xyz)}" quat="${fmt(w)} ${fmt(x)} ${fmt(y)} ${fmt(z)}">`,
      `${indent}  <joint name="${joint.name}" type="hinge" axis="${triple(joint.axis)}"${limit} damping="0.6" armature="0.01"/>`,
    );
    const proxy = proxies.get(joint.child);
    // The modelled jaw carries no capsule of its own: its published proxy lies along the hinge axis,
    // so a capsule there rotates in place and touches nothing. The faces below replace it.
    const modelled = jaw !== null && joint.name === 'gripper';
    if (proxy !== undefined && !modelled) {
      lines.push(
        `${indent}  <geom name="${joint.child}_capsule" type="capsule" fromto="0 0 0 ${triple(proxy.tip)}" size="${fmt(proxy.radius)}" rgba="${ARM_RGBA.map(fmt).join(' ')}"${jaw === null ? '' : ' contype="2" conaffinity="1"'}/>`,
      );
    }
    if (modelled) lines.push(`${indent}  <inertial pos="0 0 0.02" mass="0.02" diaginertia="1e-5 1e-5 1e-5"/>`);
    // The fingers hang off the wrist link, which is the body the jaw is mounted on.
    if (jaw !== null && arm.joints[index + 1]?.name === 'gripper') lines.push(...fingersXml(jaw).map((line) => `${indent}  ${line.slice(6)}`));
  }
  for (let depth = arm.joints.length - 1; depth >= 0; depth -= 1) lines.push('      ' + '  '.repeat(depth) + '</body>');
  lines.push('    </body>');
  return lines.join('\n');
}

export interface CompiledScene {
  readonly xml: string;
  /** Every assumed number, in the order the plan lists them. */
  readonly assumed: ReturnType<typeof resolveAssumptions>;
  /** A cup the jaw cannot hold, named with both numbers. */
  readonly warnings: readonly string[];
  readonly bodies: readonly ResolvedBody[];
}

/**
 * The scene as an MJCF string.
 *
 * The file is written to be readable: the plan's own sentence is in the header, and every assumed
 * number appears as a comment beside the body it belongs to, so the file and the surface say the
 * same thing rather than one of them being the honest copy.
 */
export interface SceneCompileOptions {
  /** The modelled jaw, when this scene is going to be stepped rather than drawn. */
  readonly jaw?: JawGeometry | null;
  /**
   * The simulator's own numbers.
   *
   * They live in the file as well as in the report for the same reason the plan's assumed dimensions
   * do: a scene that is stepped at a different timestep is a different scene, and the file is what a
   * reader opens when they want to know which one produced a number.
   */
  readonly physics?: {
    readonly timestepS: number;
    readonly solverIterations: number;
    readonly surfaceFriction: number;
    readonly drawerHoldKp: number;
    /** The range the object's friction is drawn from, which is why one file steps every episode. */
    readonly frictionRange: { readonly low: number; readonly high: number };
  } | null;
}

export function compileScene(plan: ScenePlan, arm: ArmModel, options: SceneCompileOptions = {}): CompiledScene {
  const assumed = resolveAssumptions(plan);
  const warnings = fitWarnings(plan).map((warning) => warning.sentence);
  const bodies = resolvedBodies(plan);
  const parents = new Map(bodies.map((body) => [body.id, body]));

  const jaw = options.jaw ?? null;
  const physics = options.physics ?? null;
  const jawJoint = arm.joints.find((joint) => joint.name === 'gripper');
  const jawTravel = jawJoint?.limit === null || jawJoint === undefined ? 1.74533 : jawJoint.limit.upper - jawJoint.limit.lower;
  const physical = physics === null || jaw === null
    ? []
    : [
        `  stepped: dt ${physics.timestepS.toFixed(6)} s, ${physics.solverIterations} solver iterations`,
        `  assumed: table and drawer friction ${fmt(physics.surfaceFriction)}`,
        `  drawn: cup and jaw sliding friction ${fmt(physics.frictionRange.low)} to ${fmt(physics.frictionRange.high)}, per episode`,
        `  assumed: jaw gap ${fmt(jaw.fingers.gapOpenM)} m open, ${fmt(jaw.fingers.gapClosedM)} m closed, driven by the published jaw joint`,
        `  assumed: drawer rail held at its sampled opening by a ${fmt(physics.drawerHoldKp)} N m/rad servo`,
      ];
  const header = [
    '<!--',
    `  ${plan.sentence}`,
    '',
    ...assumed.map((assumption) => `  assumed: ${assumptionLineForXml(assumption)}`),
    ...warnings.map((warning) => `  warning: ${warning}`),
    ...physical,
    '-->',
  ].join('\n');

  const actuatorJoints = arm.joints.map((joint) => {
    const limit = joint.limit === null ? '' : ` ctrlrange="${fmt(joint.limit.lower)} ${fmt(joint.limit.upper)}"`;
    return `    <position name="${joint.name}_motor" joint="${joint.name}" kp="24"${limit}/>`;
  });

  const bodyXmls = bodies.map((body) => bodyXml(body, parents)).join('\n');
  const jointed = bodies.filter((body) => body.joint !== null);
  /**
   * The two sections a stepped scene needs and a drawn one does not.
   *
   * An equality joint drives the finger carriage from the published jaw angle, so the dataset's
   * gripper column stays one number in radians in both modes. A hold on each jointed body keeps a
   * drawer where the episode put it: unactuated, the first contact shoves the tray across the table
   * and the success predicate would be scoring an accident.
   */
  // Each carriage travels half the gap change, driven from the published jaw joint, so the pinch is
  // centred on the tool axis open and closed.
  const jawHalf = jaw === null ? 0 : (jaw.fingers.gapOpenM - jaw.fingers.gapClosedM) / 2;
  const jawPoly = `${fmt(jawHalf)} ${fmt(-jawHalf / jawTravel)} 0 0 0`;
  const equality = jaw === null
    ? null
    : `  <equality><joint joint1="jaw_slide" joint2="gripper" polycoef="${jawPoly}"/><joint joint1="jaw_slide_b" joint2="gripper" polycoef="${jawPoly}"/></equality>`;
  const holds = physics === null
    ? []
    : jointed.map(
        (body) => `    <position name="${body.id}_hold" joint="${body.id}_slide" kp="${fmt(physics.drawerHoldKp)}" ctrlrange="${fmt(body.joint?.range[0] ?? 0)} ${fmt(body.joint?.range[1] ?? 0)}"/>`,
      );
  const option = physics === null
    ? '  <option timestep="0.002" integrator="implicitfast"/>'
    : `  <option timestep="${fmt(physics.timestepS)}" integrator="implicitfast" solver="Newton" iterations="${physics.solverIterations}"/>`;
  const geomClass = jaw === null ? '' : ' contype="1" conaffinity="3"';
  const surfaceFriction = physics === null ? '' : ` friction="${fmt(physics.surfaceFriction)} 0.005 0.0001"`;

  const xml = [
    '<mujoco model="kepler-scene">',
    header,
    '  <compiler angle="radian" autolimits="true"/>',
    option,
    '  <size njmax="400" nconmax="200"/>',
    '  <visual><global offwidth="640" offheight="480"/></visual>',
    '  <default>',
    `    <geom friction="1.0 0.005 0.0001" condim="3"${geomClass}/>`,
    '  </default>',
    '  <worldbody>',
    '    <light name="key" pos="0.4 -0.6 2.2" dir="0 0 -1" diffuse="0.7 0.7 0.7" castshadow="false"/>',
    `    <geom name="floor" type="plane" size="2 2 0.05" pos="0 0 0" rgba="0.32 0.32 0.35 1"${surfaceFriction}/>`,
    bodyXmls,
    armXml(arm, jaw),
    '  </worldbody>',
    ...(equality === null ? [] : [equality]),
    '  <actuator>',
    ...actuatorJoints,
    ...holds,
    '  </actuator>',
    '</mujoco>',
    '',
  ].join('\n');

  return { xml, assumed, warnings, bodies };
}

/** `cup radius 0.022 m`, for the file's own header comment. */
function assumptionLineForXml(assumption: {
  readonly what: string;
  readonly value: number;
  readonly unit: string;
}): string {
  const value = Number.isInteger(assumption.value) ? String(assumption.value) : assumption.value.toFixed(4);
  return `${assumption.what} ${value} ${assumption.unit}`;
}

// --- the success predicate ---------------------------------------------------------------------

/** Where a vessel's open inside is, in the world, once its joint has moved. */
export function interiorInWorld(plan: ScenePlan, id: string, slide: number): Aabb | null {
  const body = resolvedBodies(plan).find((candidate) => candidate.id === id);
  if (body === undefined || body.interior === null) return null;
  const object = plan.objects.find((candidate) => candidate.id === id);
  const axis = object?.joint?.axis ?? [0, 0, 0];
  const centre: Triple = [
    body.pos[0] + axis[0] * slide + body.interior.centre[0],
    body.pos[1] + axis[1] * slide + body.interior.centre[1],
    body.pos[2] + axis[2] * slide + body.interior.centre[2],
  ];
  return { centre, half: body.interior.half };
}

export interface SceneState {
  /** The picked object's centroid, in the world. */
  readonly object: Triple;
  /** Every jointed body's slide value, by id. */
  readonly slides: Readonly<Record<string, number>>;
  readonly gripperOpen: boolean;
}

/**
 * The scene's own success predicate, the one stated before anything ran.
 *
 * It reads the joint for a container — `interiorInWorld` moves the inside with the slide — because
 * a body's pose and a joint's value are the same fact twice, and a predicate that reads the wrong
 * one congratulates a drawer that never opened. Null means the scene states no task, which is a
 * scene that can be built and cannot be scored.
 */
export function sceneSuccess(plan: ScenePlan, state: SceneState): boolean | null {
  const task = plan.task;
  if (task === null) return null;
  if (task.success.andGripperOpen && !state.gripperOpen) return false;
  if (task.success.kind === 'at') {
    const target = plan.objects.find((object) => object.id === task.success.object);
    if (target === undefined) return false;
    const distance = Math.hypot(
      state.object[0] - target.at[0],
      state.object[1] - target.at[1],
      state.object[2] - target.at[2],
    );
    return distance <= task.success.toleranceM;
  }
  const inside = interiorInWorld(plan, task.success.object, state.slides[task.success.object] ?? 0);
  if (inside === null) return false;
  return (
    Math.abs(state.object[0] - inside.centre[0]) <= inside.half[0] &&
    Math.abs(state.object[1] - inside.centre[1]) <= inside.half[1] &&
    Math.abs(state.object[2] - inside.centre[2]) <= inside.half[2]
  );
}
