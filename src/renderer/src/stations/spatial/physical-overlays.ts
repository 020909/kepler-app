import * as THREE from 'three';
import { colorTokens } from '@renderer/design/tokens';
import type { Embodiment, Geometry, LinkSpec } from '../../../../shared/embodiment/types';

export interface PhysicalOverlayToggles {
  readonly inertia: boolean;
  readonly frames: boolean;
  readonly collisions: boolean;
  readonly contacts: boolean;
}

export interface PhysicalOverlaySelection {
  readonly file: string | null;
  readonly link: string | null;
  readonly contacts?: readonly { readonly position: readonly [number, number, number]; readonly depth: number }[];
}

function axesAt(name: string, position: THREE.Vector3): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  group.position.copy(position);
  const axes = new THREE.AxesHelper(0.08);
  axes.name = `${name}-axes`;
  group.add(axes);
  return group;
}

function primitive(geometry: Geometry): THREE.BufferGeometry | null {
  switch (geometry.kind) {
    case 'box': return new THREE.BoxGeometry(...geometry.size);
    case 'sphere': return new THREE.SphereGeometry(geometry.radius, 16, 12);
    case 'cylinder': return new THREE.CylinderGeometry(geometry.radius, geometry.radius, geometry.length, 16);
    case 'capsule': return new THREE.CapsuleGeometry(geometry.radius, geometry.length, 4, 12);
    case 'plane': return new THREE.PlaneGeometry(1, 1);
    case 'mesh': return null;
  }
}

function shapeMesh(link: LinkSpec, name: string, geometry: Geometry): THREE.Mesh | null {
  const shape = primitive(geometry);
  if (shape === null) return null;
  const mesh = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ color: colorTokens.info.value, wireframe: true }));
  mesh.name = `${link.name}:${name}`;
  return mesh;
}

function inertiaEllipsoid(link: LinkSpec): THREE.Mesh | null {
  if (link.inertial === null || !(link.inertial.mass > 0)) return null;
  const matrix = new THREE.Matrix3().set(
    link.inertial.inertia[0][0], link.inertial.inertia[0][1], link.inertial.inertia[0][2],
    link.inertial.inertia[1][0], link.inertial.inertia[1][1], link.inertial.inertia[1][2],
    link.inertial.inertia[2][0], link.inertial.inertia[2][1], link.inertial.inertia[2][2],
  );
  const { eigenvalues, eigenvectors } = eigenDecomposition(matrix);
  const moments = eigenvalues.map((value) => Math.max(value, 1e-8));
  const geometry = new THREE.SphereGeometry(1, 20, 16);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: colorTokens.warn.value, wireframe: true }));
  mesh.name = link.name;
  // Uniform density ellipsoid: Ixx = m/5 (b²+c²), so equal moments yield a sphere.
  mesh.scale.set(
    Math.sqrt(Math.max(0, 2.5 * (moments[1]! + moments[2]! - moments[0]!) / link.inertial.mass)),
    Math.sqrt(Math.max(0, 2.5 * (moments[0]! + moments[2]! - moments[1]!) / link.inertial.mass)),
    Math.sqrt(Math.max(0, 2.5 * (moments[0]! + moments[1]! - moments[2]!) / link.inertial.mass)),
  );
  mesh.position.set(...link.inertial.centerOfMass);
  mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().setFromMatrix3(eigenvectors));
  return mesh;
}

function eigenDecomposition(matrix: THREE.Matrix3): { eigenvalues: number[]; eigenvectors: THREE.Matrix3 } {
  // Jacobi rotations are sufficient for a symmetric 3x3 inertia tensor.
  const a = matrix.toArray();
  const rows = [
    [a[0]!, a[3]!, a[6]!],
    [a[1]!, a[4]!, a[7]!],
    [a[2]!, a[5]!, a[8]!],
  ];
  const vectors = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let pass = 0; pass < 24; pass += 1) {
    let p = 0; let q = 1;
    if (Math.abs(rows[0]![2]!) > Math.abs(rows[p]![q]!)) { p = 0; q = 2; }
    if (Math.abs(rows[1]![2]!) > Math.abs(rows[p]![q]!)) { p = 1; q = 2; }
    const off = rows[p]![q]!;
    if (Math.abs(off) < 1e-12) break;
    const tau = (rows[q]![q]! - rows[p]![p]!) / (2 * off);
    const t = Math.sign(tau || 1) / (Math.abs(tau) + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;
    const app = rows[p]![p]!;
    const aqq = rows[q]![q]!;
    rows[p]![p] = app - t * off;
    rows[q]![q] = aqq + t * off;
    rows[p]![q] = 0;
    rows[q]![p] = 0;
    for (let r = 0; r < 3; r += 1) {
      if (r !== p && r !== q) {
        const arp = rows[r]![p]!;
        const arq = rows[r]![q]!;
        rows[r]![p] = c * arp - s * arq;
        rows[p]![r] = rows[r]![p]!;
        rows[r]![q] = s * arp + c * arq;
        rows[q]![r] = rows[r]![q]!;
      }
      const vrp = vectors[r]![p]!;
      const vrq = vectors[r]![q]!;
      vectors[r]![p] = c * vrp - s * vrq;
      vectors[r]![q] = s * vrp + c * vrq;
    }
  }
  const order = [0, 1, 2].sort((left, right) => rows[left]![left]! - rows[right]![right]!);
  const sortedVectors = order.flatMap((column) => [vectors[0]![column]!, vectors[1]![column]!, vectors[2]![column]!]);
  return {
    eigenvalues: order.map((index) => rows[index]![index]!),
    eigenvectors: new THREE.Matrix3().set(
      sortedVectors[0]!, sortedVectors[3]!, sortedVectors[6]!,
      sortedVectors[1]!, sortedVectors[4]!, sortedVectors[7]!,
      sortedVectors[2]!, sortedVectors[5]!, sortedVectors[8]!,
    ),
  };
}

export function buildPhysicalOverlayScene(embodiment: Embodiment, toggles: PhysicalOverlayToggles, selected: PhysicalOverlaySelection = { file: null, link: null }): THREE.Group {
  const overlays = new THREE.Group();
  overlays.name = 'physical-overlays';
  const frames = new Map<string, THREE.Group>();
  frames.set(embodiment.rootFrame, new THREE.Group());
  frames.get(embodiment.rootFrame)!.name = embodiment.rootFrame;
  for (const joint of embodiment.joints) {
    const parent = frames.get(joint.parent);
    if (parent === undefined) continue;
    const child = axesAt(joint.child, new THREE.Vector3(...joint.origin.translation));
    child.quaternion.set(joint.origin.rotation.x, joint.origin.rotation.y, joint.origin.rotation.z, joint.origin.rotation.w);
    parent.add(child);
    frames.set(joint.child, child);
  }
  const rootFrame = frames.get(embodiment.rootFrame)!;
  rootFrame.updateMatrixWorld(true);
  const linkFrames = new Map(embodiment.links.map((link) => [link.name, frames.get(link.name) ?? rootFrame] as const));
  const addGroup = (name: string, enabled: boolean, build: (group: THREE.Group) => void): void => {
    if (!enabled) return;
    const group = new THREE.Group();
    group.name = name;
    build(group);
    overlays.add(group);
  };
  addGroup('inertia', toggles.inertia, (group) => {
    for (const link of embodiment.links.filter((item) => selected.link === null || item.name === selected.link)) {
      const ellipsoid = inertiaEllipsoid(link);
      if (ellipsoid !== null) {
        const frame = linkFrames.get(link.name)!;
        const worldPosition = frame.localToWorld(ellipsoid.position.clone());
        const worldQuaternion = frame.getWorldQuaternion(new THREE.Quaternion()).multiply(ellipsoid.quaternion);
        ellipsoid.position.copy(worldPosition);
        ellipsoid.quaternion.copy(worldQuaternion);
        group.add(ellipsoid);
      }
    }
  });
  addGroup('frames', toggles.frames, (group) => {
    group.add(rootFrame);
  });
  addGroup('collisions', toggles.collisions, (group) => {
    for (const link of embodiment.links.filter((item) => selected.link === null || item.name === selected.link)) for (const shape of link.collisions) {
      const mesh = shapeMesh(link, shape.name, shape.geometry);
      if (mesh !== null) {
        const frame = linkFrames.get(link.name)!;
        frame.updateMatrixWorld(true);
        const position = frame.getWorldPosition(new THREE.Vector3());
        const quaternion = frame.getWorldQuaternion(new THREE.Quaternion());
        mesh.position.copy(position);
        mesh.quaternion.copy(quaternion);
        group.add(mesh);
      }
    }
  });
  addGroup('contacts', toggles.contacts, (group) => {
    const contacts = selected.contacts ?? [];
    for (const [index, contact] of contacts.entries()) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), new THREE.MeshBasicMaterial({ color: colorTokens.fail.value }));
      dot.name = `contact-${index}`;
      dot.position.set(...contact.position);
      dot.userData.depth = contact.depth;
      group.add(dot);
    }
    group.userData.available = contacts.length > 0;
  });
  return overlays;
}
