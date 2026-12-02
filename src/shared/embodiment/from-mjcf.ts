/**
 * MJCF, read statically into the embodiment contract.
 *
 * MuJoCo's format is not URDF with different tag names. One body can carry several joints, a
 * free joint is spelled either as a joint or as a self-closing element, defaults and classes
 * change what an attribute means before the element is read, quaternions are written wxyz, and
 * angles obey a compiler-level unit. So this reader is its own pass over the XML rather than a
 * translation of the URDF reader, and it keeps a line for every fact it emits.
 *
 * It is deliberately static. It never loads a mesh, never expands a plugin and never calls
 * MuJoCo: a mesh's bounds are unknown here rather than guessed, and the features this contract
 * cannot represent land in `unsupported` with the line that said them. A body with no joint is
 * a welded link and gets a fixed joint, because a tree that silently drops a weld draws a robot
 * with a floating arm.
 */

import type {
  ActionChannel,
  ActionSpace,
  CapabilityEntry,
  Convention,
  Embodiment,
  Geometry,
  Inertial,
  JointLimits,
  JointSpec,
  LinkShape,
  LinkSpec,
  ObservationChannel,
  ObservationSpec,
  Provenance,
  Quaternion,
  SensorKind,
  SensorSpec,
  Transform,
  UnsupportedFeature,
  Vec3,
} from './types.ts';

/** One element of the parsed document, with the line it opened on. */
export interface XmlNode {
  readonly name: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: XmlNode[];
  readonly line: number;
}

/** A file to read, plus the include hook and the bounds the caller allows. */
export interface MjcfSource {
  readonly file: string;
  readonly text: string;
  /** Resolve an `<include file>` relative to this source, or null when it cannot be read. */
  readonly readInclude?: (file: string) => string | null;
  /** The machine kind the caller already knows, when it does. */
  readonly kind?: Embodiment['kind'];
  /** The largest file this parse will accept, in characters. Defaults to 4 MB. */
  readonly maxBytes?: number;
}

/** What the parser produced, and what it refused to represent. */
export interface MjcfParseResult {
  readonly embodiment: Embodiment;
  readonly unsupported: readonly UnsupportedFeature[];
}

const MAX_INCLUDES = 32;
const MAX_INCLUDE_BYTES = 2 * 1024 * 1024;

function lineIndex(text: string): number[] {
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') starts.push(index + 1);
  }
  return starts;
}

function lineAt(starts: readonly number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((starts[middle] ?? 0) <= offset) low = middle;
    else high = middle - 1;
  }
  return low + 1;
}

const ATTRIBUTE = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function attributes(source: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const match of source.matchAll(ATTRIBUTE)) {
    const name = match[1];
    if (name === undefined) continue;
    found[name] = match[2] ?? match[3] ?? '';
  }
  return found;
}

/**
 * Parse XML into a tree, keeping the line of each opening tag.
 *
 * A regex scanner rather than a full XML implementation: comments, declarations and CDATA are
 * skipped, self-closing tags are honoured, and an unclosed tag is an error with its line. MJCF
 * files in the wild are machine-written and well formed, and a reader that treated malformed
 * markup as a partial model would be guessing.
 */
export function parseXml(text: string, file = '<inline>'): XmlNode {
  const starts = lineIndex(text);
  const root: XmlNode = { name: '#document', attrs: {}, children: [], line: 1 };
  const stack: XmlNode[] = [root];
  const token = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<\/?([A-Za-z_][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  for (const match of text.matchAll(token)) {
    const raw = match[0];
    if (raw.startsWith('<!') || raw.startsWith('<?')) continue;
    const name = match[1];
    if (name === undefined) continue;
    const closing = raw.startsWith('</');
    const selfClosing = match[3] === '/';
    const parent = stack[stack.length - 1];
    if (parent === undefined) throw new Error(`${file}:${lineAt(starts, match.index ?? 0)}: an element outside any root`);
    if (closing) {
      if (parent.name !== name) {
        throw new Error(`${file}:${lineAt(starts, match.index ?? 0)}: </${name}> closes <${parent.name}>`);
      }
      stack.pop();
      continue;
    }
    const node: XmlNode = {
      name,
      attrs: attributes(match[2] ?? ''),
      children: [],
      line: lineAt(starts, match.index ?? 0),
    };
    parent.children.push(node);
    if (!selfClosing) stack.push(node);
  }
  if (stack.length !== 1) {
    const open = stack[stack.length - 1];
    throw new Error(`${file}:${open?.line ?? 0}: <${open?.name ?? '?'}> is never closed`);
  }
  return root;
}

function child(node: XmlNode, name: string): XmlNode | null {
  return node.children.find((candidate) => candidate.name === name) ?? null;
}

function children(node: XmlNode, name: string): XmlNode[] {
  return node.children.filter((candidate) => candidate.name === name);
}

function attr(node: XmlNode, name: string): string | undefined {
  return node.attrs[name];
}

function number(value: string | undefined): number | null {
  if (value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function numbers(value: string | undefined): number[] {
  if (value === undefined) return [];
  return value.trim().split(/\s+/).map(Number);
}

function vec3(value: string | undefined, fallback: Vec3): Vec3 {
  const parts = numbers(value);
  if (parts.length < 3 || parts.slice(0, 3).some((part) => !Number.isFinite(part))) return fallback;
  return [parts[0] as number, parts[1] as number, parts[2] as number];
}

function parsed(file: string, line: number): Provenance {
  return { source: 'parsed', file, line };
}

function unsupported(feature: string, reason: string, file: string, line: number): UnsupportedFeature {
  return { feature, reason, provenance: parsed(file, line) };
}

const IDENTITY: Transform = { translation: [0, 0, 0], rotation: { x: 0, y: 0, z: 0, w: 1 } };

function quaternionFromWxyz(w: number, x: number, y: number, z: number): Quaternion {
  const length = Math.hypot(w, x, y, z);
  if (length === 0) return { x: 0, y: 0, z: 0, w: 1 };
  return { x: x / length, y: y / length, z: z / length, w: w / length };
}

function quaternionFromAxisAngle(axis: Vec3, angle: number): Quaternion {
  const length = Math.hypot(axis[0], axis[1], axis[2]);
  if (length === 0) return { x: 0, y: 0, z: 0, w: 1 };
  const half = angle / 2;
  const scale = Math.sin(half) / length;
  return { x: axis[0] * scale, y: axis[1] * scale, z: axis[2] * scale, w: Math.cos(half) };
}

function multiply(left: Quaternion, right: Quaternion): Quaternion {
  return {
    x: left.w * right.x + left.x * right.w + left.y * right.z - left.z * right.y,
    y: left.w * right.y - left.x * right.z + left.y * right.w + left.z * right.x,
    z: left.w * right.z + left.x * right.y - left.y * right.x + left.z * right.w,
    w: left.w * right.w - left.x * right.x - left.y * right.y - left.z * right.z,
  };
}

/** Euler in the compiler's sequence, intrinsic, in radians. Only xyz is implemented. */
function quaternionFromEuler(sequence: string, angles: Vec3): Quaternion | null {
  if (sequence !== 'xyz') return null;
  const [rx, ry, rz] = angles;
  const qx = quaternionFromAxisAngle([1, 0, 0], rx);
  const qy = quaternionFromAxisAngle([0, 1, 0], ry);
  const qz = quaternionFromAxisAngle([0, 0, 1], rz);
  return multiply(multiply(qx, qy), qz);
}


/**
 * The pose an element declares relative to its parent: `pos` plus whichever rotation it wrote.
 *
 * MJCF writes a rotation as `quat` (wxyz), `euler` in the compiler's sequence, or `axisangle`.
 * A shape that writes none of them sits at its parent's origin, which is the identity here rather
 * than an absence, because every shape has a pose and one this contract cannot place is a lie.
 */
function poseTransform(node: XmlNode, angleScale: number, notes: UnsupportedFeature[], file: string, what: string): Transform {
  const ends = geometryEndpoints(node);
  if (ends !== null) {
    // `fromto` supersedes `pos` and the rotation for the shapes MuJoCo places end to end.
    const kind = attr(node, 'type') ?? 'sphere';
    if (what === 'geom' && (kind === 'capsule' || kind === 'cylinder')) {
      return {
        translation: [(ends.a[0] + ends.b[0]) / 2, (ends.a[1] + ends.b[1]) / 2, (ends.a[2] + ends.b[2]) / 2],
        rotation: quaternionFromZTo([ends.b[0] - ends.a[0], ends.b[1] - ends.a[1], ends.b[2] - ends.a[2]]),
      };
    }
  }
  const translation = vec3(attr(node, 'pos'), [0, 0, 0]);
  const quat = numbers(attr(node, 'quat'));
  if (quat.length === 4) {
    return { translation, rotation: quaternionFromWxyz(quat[0] as number, quat[1] as number, quat[2] as number, quat[3] as number) };
  }
  const euler = numbers(attr(node, 'euler'));
  if (euler.length === 3) {
    const rotation = quaternionFromEuler(attr(node, 'eulerseq') ?? 'xyz', [
      (euler[0] as number) * angleScale,
      (euler[1] as number) * angleScale,
      (euler[2] as number) * angleScale,
    ]);
    if (rotation !== null) return { translation, rotation };
    notes.push(unsupported('euler sequence', `only the xyz sequence is converted; this ${what} keeps its translation and an identity rotation`, file, node.line));
    return { translation, rotation: IDENTITY.rotation };
  }
  const axisAngle = numbers(attr(node, 'axisangle'));
  if (axisAngle.length === 4) {
    return {
      translation,
      rotation: quaternionFromAxisAngle([axisAngle[0] as number, axisAngle[1] as number, axisAngle[2] as number], (axisAngle[3] as number) * angleScale),
    };
  }
  return { translation, rotation: IDENTITY.rotation };
}

type Defaults = Map<string, Map<string, Record<string, string>>>;

/** Collect `<default>` and nested default classes, inheriting the parent's entries. */
function collectDefaults(root: XmlNode, inherited: Map<string, Record<string, string>> = new Map(), out: Defaults = new Map()): Defaults {
  for (const node of children(root, 'default')) {
    const name = attr(node, 'class') ?? 'main';
    const merged = new Map(inherited);
    for (const entry of node.children) {
      if (entry.name === 'default') continue;
      const held = merged.get(entry.name) ?? {};
      merged.set(entry.name, { ...held, ...entry.attrs });
    }
    out.set(name, merged);
    collectDefaults(node, merged, out);
  }
  return out;
}

function resolved(node: XmlNode, defaults: Defaults, inheritedClass: string | null, element: string): Record<string, string> {
  const name = attr(node, 'class') ?? inheritedClass ?? 'main';
  const held = defaults.get(name);
  return { ...(held?.get(element) ?? {}), ...node.attrs };
}

/**
 * The two points an MJCF `fromto` names, or null when the geom wrote none.
 *
 * MuJoCo uses `fromto` to place a capsule, cylinder, box or ellipsoid by its ends instead of by
 * `pos` and a rotation: the shape's z axis runs from the first point to the second and its centre
 * sits halfway. A reader that ignored it would put the shape at its link's origin pointing the
 * wrong way, which is a placement error and not a missing fact.
 */
function geometryEndpoints(node: XmlNode): { readonly a: Vec3; readonly b: Vec3 } | null {
  const parts = numbers(attr(node, 'fromto'));
  if (parts.length !== 6 || parts.some((part) => !Number.isFinite(part))) return null;
  return {
    a: [parts[0] as number, parts[1] as number, parts[2] as number],
    b: [parts[3] as number, parts[4] as number, parts[5] as number],
  };
}

/** An endpoint-placed shape's full length along its own axis. */
function endpointLength(node: XmlNode): number {
  const ends = geometryEndpoints(node);
  if (ends === null) return 0;
  return Math.hypot(ends.b[0] - ends.a[0], ends.b[1] - ends.a[1], ends.b[2] - ends.a[2]);
}

/** The rotation taking +z onto `direction`, or the identity when the direction has no length. */
function quaternionFromZTo(direction: Vec3): Quaternion {
  const length = Math.hypot(direction[0], direction[1], direction[2]);
  if (length < 1e-12) return { x: 0, y: 0, z: 0, w: 1 };
  const x = direction[0] / length;
  const y = direction[1] / length;
  const z = direction[2] / length;
  // Halfway between +z and the target: (z_hat + dir) normalised, with the antiparallel case handled.
  if (z > -1 + 1e-9) {
    const q = quaternionFromWxyz(1 + z, -y, x, 0);
    return { x: q.x, y: q.y, z: q.z, w: q.w };
  }
  return { x: 0, y: 1, z: 0, w: 0 };
}

function geometryOf(node: XmlNode, meshDir: string, file: string, notes: UnsupportedFeature[]): Geometry | null {
  const kind = attr(node, 'type') ?? 'sphere';
  const size = numbers(attr(node, 'size'));
  if (kind === 'mesh') {
    const mesh = attr(node, 'file') ?? attr(node, 'mesh');
    if (mesh === undefined) {
      notes.push(unsupported('mesh geom', 'a mesh geom with neither file nor mesh, so its geometry is unknown', file, node.line));
      return null;
    }
    const scale = vec3(attr(node, 'scale'), [1, 1, 1]);
    const joined = meshDir.length > 0 ? `${meshDir.replace(/\/$/, '')}/${mesh}` : mesh;
    return { kind: 'mesh', file: joined, scale };
  }
  if (kind === 'box') {
    // MJCF size is half-extents; the contract's box is full extents, so a 0.05 0.1 0.15 geom is 0.1 x 0.2 x 0.3 m.
    const half = vec3(attr(node, 'size'), [0.05, 0.05, 0.05]);
    return { kind: 'box', size: [half[0] * 2, half[1] * 2, half[2] * 2] };
  }
  if (kind === 'sphere') return { kind: 'sphere', radius: size[0] ?? 0 };
  if (kind === 'cylinder') return { kind: 'cylinder', radius: size[0] ?? 0, length: geometryEndpoints(node) === null ? (size[1] ?? 0) * 2 : endpointLength(node) };
  if (kind === 'capsule') return { kind: 'capsule', radius: size[0] ?? 0, length: geometryEndpoints(node) === null ? (size[1] ?? 0) * 2 : endpointLength(node) };
  if (kind === 'plane') return { kind: 'plane', normal: [0, 0, 1], offset: 0 };
  notes.push(unsupported(`geom type ${kind}`, 'this contract has no shape for it, so the geom is reported rather than dropped', file, node.line));
  return null;
}

function shapeName(node: XmlNode, fallback: string): string {
  return attr(node, 'name') ?? fallback;
}

function isVisual(node: XmlNode, defaults: Defaults, inheritedClass: string | null): boolean {
  const merged = resolved(node, defaults, inheritedClass, 'geom');
  const contype = Number(merged['contype'] ?? '1');
  const conaffinity = Number(merged['conaffinity'] ?? '1');
  const className = merged['class'] ?? '';
  return (contype === 0 && conaffinity === 0) || /visual/i.test(className);
}

function inertialOf(node: XmlNode, file: string, notes: UnsupportedFeature[]): Inertial | null {
  const inertial = child(node, 'inertial');
  if (inertial === null) return null;
  const mass = number(attr(inertial, 'mass')) ?? 0;
  const centerOfMass = vec3(attr(inertial, 'pos'), [0, 0, 0]);
  const diagonal = numbers(attr(inertial, 'diaginertia'));
  const full = numbers(attr(inertial, 'fullinertia'));
  let inertia: readonly [Vec3, Vec3, Vec3];
  if (full.length === 6) {
    const [xx, yy, zz, xy, xz, yz] = full as [number, number, number, number, number, number];
    inertia = [[xx, xy, xz], [xy, yy, yz], [xz, yz, zz]];
  } else if (diagonal.length === 3) {
    inertia = [[diagonal[0] as number, 0, 0], [0, diagonal[1] as number, 0], [0, 0, diagonal[2] as number]];
  } else {
    notes.push(unsupported('inertial', 'an inertial element with neither diaginertia nor fullinertia, so the tensor is unknown', file, inertial.line));
    return { mass, centerOfMass, inertia: [[0, 0, 0], [0, 0, 0], [0, 0, 0]] };
  }
  if (attr(inertial, 'quat') !== undefined) {
    notes.push(unsupported('inertial rotation', 'the contract stores the tensor in the link frame and has no inertial-frame rotation, so the values are kept as written', file, inertial.line));
  }
  return { mass, centerOfMass, inertia };
}

const SENSOR_KINDS: Record<string, SensorKind> = {
  camera: 'rgb',
  gyro: 'imu',
  accelerometer: 'imu',
  framepos: 'other',
  framequat: 'other',
  framelinvel: 'other',
  frameangvel: 'other',
  rangefinder: 'lidar',
  force: 'force-torque',
  torque: 'force-torque',
  touch: 'tactile',
};

export function geometryBounds(geometry: Geometry): { min: Vec3; max: Vec3 } | null {
  if (geometry.kind === 'mesh') return null;
  if (geometry.kind === 'box') {
    const [x, y, z] = geometry.size;
    return { min: [-x / 2, -y / 2, -z / 2], max: [x / 2, y / 2, z / 2] };
  }
  if (geometry.kind === 'sphere') {
    const r = geometry.radius;
    return { min: [-r, -r, -r], max: [r, r, r] };
  }
  if (geometry.kind === 'cylinder' || geometry.kind === 'capsule') {
    const r = geometry.radius;
    const h = geometry.length / 2;
    return { min: [-r, -r, -h], max: [r, r, h] };
  }
  return null;
}

/** The union of a link's shape bounds, or null when every shape is a mesh whose bounds are unknown. */
export function linkBounds(link: LinkSpec): { min: Vec3; max: Vec3 } | null {
  const boxes = [...link.visuals, ...link.collisions]
    .map((shape) => geometryBounds(shape.geometry))
    .filter((box): box is { min: Vec3; max: Vec3 } => box !== null);
  if (boxes.length === 0) return null;
  return {
    min: [Math.min(...boxes.map((box) => box.min[0])), Math.min(...boxes.map((box) => box.min[1])), Math.min(...boxes.map((box) => box.min[2]))],
    max: [Math.max(...boxes.map((box) => box.max[0])), Math.max(...boxes.map((box) => box.max[1])), Math.max(...boxes.map((box) => box.max[2]))],
  };
}
export function parseMjcf(source: MjcfSource): MjcfParseResult {
  const file = source.file;
  const notes: UnsupportedFeature[] = [];
  const maxBytes = source.maxBytes ?? 4 * 1024 * 1024;
  if (source.text.length > maxBytes) {
    throw new Error(`${file}: ${source.text.length} characters is over the ${maxBytes} bound this parse accepts (MODEL_TOO_LARGE)`);
  }
  const root = parseXml(source.text, file);
  const mujoco = root.children.find((node) => node.name === 'mujoco') ?? null;
  if (mujoco === null) throw new Error(`${file}: no <mujoco> element, so this is not an MJCF model`);

  // Includes are expanded before anything reads an attribute, bounded in count and bytes so a
  // model cannot turn a static parse into an unbounded read.
  const included = { count: 0, bytes: source.text.length };
  const expand = (node: XmlNode): void => {
    for (let index = node.children.length - 1; index >= 0; index -= 1) {
      const entry = node.children[index];
      if (entry === undefined) continue;
      if (entry.name === 'include') {
        const includeFile = attr(entry, 'file');
        if (includeFile === undefined || source.readInclude === undefined) {
          notes.push(unsupported('include', 'an include with no file or no reader supplied, so its contents are unknown', file, entry.line));
          continue;
        }
        included.count += 1;
        if (included.count > MAX_INCLUDES) throw new Error(`${file}:${entry.line}: more than ${MAX_INCLUDES} includes`);
        const text = source.readInclude(includeFile);
        if (text === null) {
          notes.push(unsupported('include', `the include ${includeFile} could not be read`, file, entry.line));
          continue;
        }
        included.bytes += text.length;
        if (included.bytes > MAX_INCLUDE_BYTES) throw new Error(`${file}:${entry.line}: includes exceed ${MAX_INCLUDE_BYTES} bytes`);
        const inner = parseXml(text, includeFile).children.find((candidate) => candidate.name === 'mujoco');
        if (inner === undefined) {
          notes.push(unsupported('include', `${includeFile} has no <mujoco> element`, file, entry.line));
          continue;
        }
        expand(inner);
        // An include inside a worldbody or body names a whole model whose bodies belong here; an
        // include at the top level names a model whose worldbody belongs beside its siblings. Putting
        // a second worldbody inside the first is the mistake this branch exists to avoid.
        const replacement = node.name === 'worldbody' || node.name === 'body' ? (child(inner, 'worldbody')?.children ?? inner.children) : inner.children;
        node.children.splice(index, 1, ...replacement);
      } else {
        expand(entry);
      }
    }
  };
  expand(mujoco);

  const defaults = collectDefaults(mujoco);
  const compiler = child(mujoco, 'compiler');
  const angleUnit = attr(compiler ?? mujoco, 'angle') === 'degree' ? 'deg' : 'rad';
  const angleScale = angleUnit === 'deg' ? Math.PI / 180 : 1;
  const meshDir = attr(compiler ?? mujoco, 'meshdir') ?? '';
  const modelName = attr(mujoco, 'model') ?? file.replace(/^.*\//, '').replace(/\.xml$/i, '');

  const convention: Convention = {
    scope: 'source',
    stream: null,
    upAxis: 'z',
    handedness: 'right',
    // MJCF writes quaternions wxyz; transforms below are canonical xyzw, so the source says which it was.
    quaternionOrder: 'wxyz',
    angleUnit,
    lengthUnit: 'm',
    timeUnit: 's',
    cameraFrame: null,
    provenance: parsed(file, compiler?.line ?? mujoco.line),
  };

  const links: LinkSpec[] = [{
    name: 'world',
    role: 'frame',
    inertial: null,
    visuals: [],
    collisions: [],
    provenance: parsed(file, mujoco.line),
  }];
  const joints: JointSpec[] = [];
  const sensorSpecs: SensorSpec[] = [];
  let generated = 0;

  const walk = (node: XmlNode, parent: string, inheritedClass: string | null): void => {
    const attrs = resolved(node, defaults, inheritedClass, 'body');
    const name = attrs['name'] ?? `${parent}_body_${generated += 1}`;
    const cls = attrs['class'] ?? inheritedClass;
    const childClass = attrs['childclass'] ?? cls;
    if (links.some((link) => link.name === name)) {
      notes.push(unsupported('body', `a second body named ${name}, which the contract cannot hold twice`, file, node.line));
      return;
    }
    const visuals: LinkShape[] = [];
    const collisions: LinkShape[] = [];
    let index = 0;
    for (const geom of children(node, 'geom')) {
      // A default class can carry the geom's type, size and pose, so every geom is read through
      // its class before any of those is believed.
      const resolvedGeom: XmlNode = { ...geom, attrs: resolved(geom, defaults, childClass, 'geom') };
      const geometry = geometryOf(resolvedGeom, meshDir, file, notes);
      if (geometry === null) continue;
      index += 1;
      const shape: LinkShape = {
        name: shapeName(geom, `${name}_geom_${index}`),
        geometry,
        origin: poseTransform(resolvedGeom, angleScale, notes, file, 'geom'),
        provenance: parsed(file, geom.line),
      };
      if (isVisual(geom, defaults, childClass)) visuals.push(shape);
      else collisions.push(shape);
    }
    const inertial = inertialOf(node, file, notes);
    const jointNodes = children(node, 'joint');
    const freeJoint = child(node, 'freejoint') !== null || jointNodes.some((joint) => attr(joint, 'type') === 'free');
    const role: LinkSpec['role'] = inertial === null && visuals.length === 0 && collisions.length === 0 ? 'frame' : freeJoint ? 'dynamic' : jointNodes.length > 0 || child(node, 'freejoint') !== null ? 'dynamic' : 'fixed';
    links.push({ name, role, inertial, visuals, collisions, provenance: parsed(file, node.line) });

    const transform = poseTransform(node, angleScale, notes, file, 'body');
    if (freeJoint) {
      joints.push({
        name: `${name}_free`,
        kind: 'floating',
        parent,
        child: name,
        axis: null,
        origin: transform,
        limits: null,
        dynamics: null,
        mimic: null,
        passive: true,
        provenance: parsed(file, node.line),
      });
    } else if (jointNodes.length === 0) {
      joints.push({
        name: `${name}_fixed`,
        kind: 'fixed',
        parent,
        child: name,
        axis: null,
        origin: transform,
        limits: null,
        dynamics: null,
        mimic: null,
        passive: true,
        provenance: parsed(file, node.line),
      });
    } else {
      for (const joint of jointNodes) {
        const jointAttrs = resolved(joint, defaults, childClass, 'joint');
        const jointName = jointAttrs['name'] ?? `${name}_joint_${joints.length}`;
        const type = jointAttrs['type'] ?? 'hinge';
        const axis = vec3(jointAttrs['axis'], [0, 0, 1]);
        const range = numbers(jointAttrs['range']);
        const limited = jointAttrs['limited'] !== 'false' && range.length >= 2;
        const limits: JointLimits | null = limited && range.length >= 2
          ? { lower: (range[0] as number) * (type === 'slide' ? 1 : angleScale), upper: (range[1] as number) * (type === 'slide' ? 1 : angleScale), effort: null, velocity: null }
          : null;
        const dynamics = {
          damping: number(jointAttrs['damping']) ?? 0,
          friction: number(jointAttrs['frictionloss']) ?? 0,
          armature: number(jointAttrs['armature']),
        };
        if (type === 'ball') {
          notes.push(unsupported('ball joint', 'the contract has no quaternion joint, so this joint is reported and its link keeps no joint here', file, joint.line));
          continue;
        }
        if (type !== 'hinge' && type !== 'slide' && type !== 'free') {
          notes.push(unsupported(`joint type ${type}`, 'this reader converts hinge, slide and free joints only', file, joint.line));
          continue;
        }
        joints.push({
          name: jointName,
          kind: type === 'hinge' ? 'revolute' : type === 'slide' ? 'prismatic' : 'floating',
          parent,
          child: name,
          axis: type === 'free' ? null : axis,
          origin: transform,
          limits: type === 'free' ? null : limits,
          dynamics,
          mimic: null,
          passive: true,
          provenance: parsed(file, joint.line),
        });
      }
    }

    for (const sensor of children(node, 'camera')) {
      const sensorName = attr(sensor, 'name') ?? `${name}_camera`;
      sensorSpecs.push({
        name: sensorName,
        kind: 'rgb',
        frame: name,
        rateHz: null,
        convention,
        calibration: { intrinsics: null, extrinsics: null, measuredAt: null },
        provenance: parsed(file, sensor.line),
      });
    }
    for (const nested of children(node, 'body')) walk(nested, name, childClass);
  };

  const worldbody = child(mujoco, 'worldbody');
  if (worldbody === null) throw new Error(`${file}: no <worldbody>, so this model has no tree`);
  for (const body of children(worldbody, 'body')) walk(body, 'world', null);

  const actuator = child(mujoco, 'actuator');
  const channels: ActionChannel[] = [];
  if (actuator !== null) {
    for (const entry of actuator.children) {
      const jointName = attr(entry, 'joint');
      if (jointName === undefined) {
        const site = attr(entry, 'site');
        const tendon = attr(entry, 'tendon');
        if (site !== undefined || tendon !== undefined) {
          // A prop motor or a tendon gripper is still a channel a policy drives. The contract has no
          // tendon or thrust joint, so the channel is 'other' with no joint and its range kept; a
          // reader that dropped it would leave the drone with no action at all.
          const ctrl = numbers(attr(entry, 'ctrlrange'));
          channels.push({
            name: attr(entry, 'name') ?? `${tendon ?? site}_${entry.name}`,
            kind: 'other',
            index: channels.length,
            joint: null,
            unit: 'unitless',
            bounds: ctrl.length >= 2 ? { low: ctrl[0] as number, high: ctrl[1] as number } : null,
          });
          if (tendon !== undefined) {
            notes.push(unsupported('tendon actuator', `the actuator drives tendon ${tendon}; its channel is kept but the tendon coupling is not modelled as a joint`, file, entry.line));
          }
          continue;
        }
        notes.push(unsupported(`actuator ${entry.name}`, 'an actuator with no joint, site or tendon is reported, not converted', file, entry.line));
        continue;
      }
      const joint = joints.find((candidate) => candidate.name === jointName);
      if (joint === undefined) {
        notes.push(unsupported(`actuator ${entry.name}`, `it names joint ${jointName}, which no body in this model declares`, file, entry.line));
        continue;
      }
      const ctrl = numbers(attr(entry, 'ctrlrange'));
      const bounds = ctrl.length >= 2 ? { low: ctrl[0] as number, high: ctrl[1] as number } : null;
      const kind = entry.name === 'motor' ? 'joint-torque' : entry.name === 'position' ? 'joint-position' : entry.name === 'velocity' ? 'joint-velocity' : 'other';
      const unit = joint.kind === 'prismatic' ? 'm' : 'rad';
      channels.push({
        name: attr(entry, 'name') ?? `${jointName}_${entry.name}`,
        kind,
        index: channels.length,
        joint: jointName,
        unit: kind === 'joint-torque' ? (joint.kind === 'prismatic' ? 'N' : 'N*m') : unit,
        bounds,
      });
      const held = joints.findIndex((candidate) => candidate.name === jointName);
      const current = joints[held];
      if (current !== undefined) joints[held] = { ...current, passive: false };
    }
  }

  const sensorRoot = child(mujoco, 'sensor');
  if (sensorRoot !== null) {
    for (const entry of sensorRoot.children) {
      const kind = SENSOR_KINDS[entry.name] ?? 'other';
      const frame = attr(entry, 'site') ?? attr(entry, 'objname') ?? 'world';
      sensorSpecs.push({
        name: attr(entry, 'name') ?? `${kind}_${sensorSpecs.length}`,
        kind,
        frame,
        rateHz: null,
        convention,
        calibration: { intrinsics: null, extrinsics: null, measuredAt: null },
        provenance: parsed(file, entry.line),
      });
    }
  }

  for (const section of ['tendon', 'equality', 'plugin', 'composite', 'flex', 'deformable']) {
    for (const entry of children(mujoco, section)) {
      notes.push(unsupported(section, `the contract has no representation for <${section}>, so its contents are not modelled`, file, entry.line));
    }
  }

  const actionKind = channels[0]?.kind ?? 'other';
  const actionSpace: ActionSpace = {
    kind: actionKind,
    channels,
    controlHz: null,
    frame: 'world',
    convention,
    provenance: parsed(file, actuator?.line ?? mujoco.line),
  };
  const observationChannels: ObservationChannel[] = [
    ...channels.map((channel) => ({
      key: `observation.state.${channel.name}`,
      kind: 'joint-position' as const,
      shape: [channels.length],
      dtype: 'float32' as const,
      unit: channel.unit === 'N*m' || channel.unit === 'N' ? ('unitless' as const) : (channel.unit as 'rad' | 'm'),
      frame: 'world' as const,
      rateHz: null,
      convention,
    })),
    ...sensorSpecs.map((sensor) => ({
      key: `observation.${sensor.kind}.${sensor.name}`,
      kind: sensor.kind === 'imu' ? ('imu' as const) : sensor.kind === 'lidar' ? ('lidar' as const) : ('other' as const),
      shape: sensor.kind === 'imu' ? [3] : [1],
      dtype: 'float32' as const,
      unit: 'unitless' as const,
      frame: sensor.frame,
      rateHz: sensor.rateHz,
      convention,
    })),
  ];
  const observation: ObservationSpec = {
    channels: observationChannels,
    rateHz: null,
    provenance: parsed(file, mujoco.line),
  };

  const capabilities: CapabilityEntry[] = [
    { operation: 'open', capability: { state: 'supported', note: 'static parse of the MJCF file' } },
    { operation: 'view', capability: { state: 'supported', note: 'links, joints and shapes are typed' } },
    { operation: 'check', capability: { state: 'supported', note: 'the invariant checker reads this contract' } },
    { operation: 'simulate', capability: { state: 'needs', requirement: 'a MuJoCo backend attached to this embodiment' } },
    { operation: 'record', capability: { state: 'unsupported', reason: 'no recording surface is attached to this embodiment' } },
    { operation: 'train', capability: { state: 'unsupported', reason: 'training needs a dataset and a compute target first' } },
    { operation: 'evaluate', capability: { state: 'unsupported', reason: 'evaluation needs a sealed suite and a policy first' } },
    { operation: 'deploy', capability: { state: 'unsupported', reason: 'deployment is simulated only in this beta' } },
  ];

  const embodiment: Embodiment = {
    schema: 'kepler.embodiment.v1',
    id: `mjcf-${modelName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name: modelName,
    kind: source.kind ?? 'other',
    rootFrame: 'world',
    links,
    joints,
    tools: [],
    sensors: sensorSpecs,
    actionSpace,
    observation,
    conventions: [convention],
    capabilities,
    unsupported: notes,
    provenance: parsed(file, mujoco.line),
  };
  return { embodiment, unsupported: notes };
}