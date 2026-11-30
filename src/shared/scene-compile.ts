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

/** The arm as a chain of bodies, one capsule per link, its joints exactly the published ones. */
function armXml(arm: ArmModel): string {
  const base = arm.base;
  const first = arm.joints[0];
  const proxies = new Map(arm.proxies.map((proxy) => [proxy.link, proxy]));
  const lines: string[] = [`    <body name="arm_base" pos="${triple(base)}">`];
  const baseProxy = first === undefined ? undefined : proxies.get(first.parent);
  if (baseProxy !== undefined) {
    lines.push(
      `      <geom name="arm_base_capsule" type="capsule" fromto="0 0 0 ${triple(baseProxy.tip)}" size="${fmt(baseProxy.radius)}" rgba="${ARM_RGBA.map(fmt).join(' ')}"/>`,
    );
  }
  for (const joint of arm.joints) {
    const [w, x, y, z] = quaternionFromRpy(joint.origin.rpy);
    const limit = joint.limit === null ? '' : ` range="${fmt(joint.limit.lower)} ${fmt(joint.limit.upper)}"`;
    lines.push(
      `      <body name="${joint.child}" pos="${triple(joint.origin.xyz)}" quat="${fmt(w)} ${fmt(x)} ${fmt(y)} ${fmt(z)}">`,
      `        <joint name="${joint.name}" type="hinge" axis="${triple(joint.axis)}"${limit} damping="0.6" armature="0.01"/>`,
    );
    const proxy = proxies.get(joint.child);
    if (proxy !== undefined) {
      lines.push(
        `        <geom name="${joint.child}_capsule" type="capsule" fromto="0 0 0 ${triple(proxy.tip)}" size="${fmt(proxy.radius)}" rgba="${ARM_RGBA.map(fmt).join(' ')}"/>`,
      );
    }
    lines.push('      </body>');
  }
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
export function compileScene(plan: ScenePlan, arm: ArmModel): CompiledScene {
  const assumed = resolveAssumptions(plan);
  const warnings = fitWarnings(plan).map((warning) => warning.sentence);
  const bodies = resolvedBodies(plan);
  const parents = new Map(bodies.map((body) => [body.id, body]));

  const header = [
    '<!--',
    `  ${plan.sentence}`,
    '',
    ...assumed.map((assumption) => `  assumed: ${assumptionLineForXml(assumption)}`),
    ...warnings.map((warning) => `  warning: ${warning}`),
    '-->',
  ].join('\n');

  const actuatorJoints = arm.joints.map((joint) => {
    const limit = joint.limit === null ? '' : ` ctrlrange="${fmt(joint.limit.lower)} ${fmt(joint.limit.upper)}"`;
    return `    <position name="${joint.name}_motor" joint="${joint.name}" kp="24"${limit}/>`;
  });

  const bodyXmls = bodies.map((body) => bodyXml(body, parents)).join('\n');

  const xml = [
    '<mujoco model="kepler-scene">',
    header,
    '  <compiler angle="radian" autolimits="true"/>',
    '  <option timestep="0.002" integrator="implicitfast"/>',
    '  <size njmax="400" nconmax="200"/>',
    '  <visual><global offwidth="640" offheight="480"/></visual>',
    '  <default>',
    '    <geom friction="1.0 0.005 0.0001" condim="3"/>',
    '  </default>',
    '  <worldbody>',
    '    <light name="key" pos="0.4 -0.6 2.2" dir="0 0 -1" diffuse="0.7 0.7 0.7" castshadow="false"/>',
    '    <geom name="floor" type="plane" size="2 2 0.05" pos="0 0 0" rgba="0.32 0.32 0.35 1"/>',
    bodyXmls,
    armXml(arm),
    '  </worldbody>',
    '  <actuator>',
    ...actuatorJoints,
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
