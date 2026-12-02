import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildPhysicalOverlayScene } from '../src/renderer/src/stations/spatial/physical-overlays.ts';
import type { Embodiment } from '../src/shared/embodiment/types.ts';

const provenance = { source: 'parsed' as const, file: 'robot.urdf', line: 1 };
const embodiment: Embodiment = {
  schema: 'kepler.embodiment.v1', id: 'arm', name: 'arm', kind: 'arm', rootFrame: 'base',
  links: [
    {
      name: 'base', role: 'dynamic',
      inertial: { mass: 1.2, centerOfMass: [0, 0, 0] as const, inertia: [[0.01, 0, 0] as const, [0, 0.01, 0] as const, [0, 0, 0.01] as const] },
      visuals: [{ name: 'base-visual', geometry: { kind: 'box', size: [0.2, 0.1, 0.08] }, origin: { translation: [0, 0, 0], rotation: { x: 0, y: 0, z: 0, w: 1 } }, provenance }],
      collisions: [{ name: 'base-collision', geometry: { kind: 'box', size: [0.2, 0.1, 0.08] }, origin: { translation: [0, 0, 0], rotation: { x: 0, y: 0, z: 0, w: 1 } }, provenance }],
      provenance,
    },
    { name: 'tool', role: 'fixed', inertial: null, visuals: [], collisions: [], provenance },
    { name: 'tip', role: 'fixed', inertial: null, visuals: [], collisions: [{ name: 'tip-collision', geometry: { kind: 'box', size: [0.05, 0.05, 0.05] }, origin: { translation: [0, 0, 0], rotation: { x: 0, y: 0, z: 0, w: 1 } }, provenance }], provenance },
  ],
  joints: [{
    name: 'mount', kind: 'fixed', parent: 'base', child: 'tool', axis: null,
    origin: { translation: [0, 0, 0.2], rotation: { x: 0, y: 0, z: 0, w: 1 } },
    limits: null, dynamics: null, mimic: null, passive: false, provenance,
  }, {
    name: 'tool-tip', kind: 'fixed', parent: 'tool', child: 'tip', axis: null,
    origin: { translation: [0, 0, 0.3], rotation: { x: 0, y: 0, z: 0, w: 1 } },
    limits: null, dynamics: null, mimic: null, passive: false, provenance,
  }],
  tools: [], sensors: [], actuators: [], observations: { channels: [], rateHz: null, provenance },
  actions: { channels: [], rateHz: null, provenance }, conventions: [], capabilities: [], unsupported: [], provenance,
};

describe('physical 3D overlays', () => {
  it('adds and removes only the selected overlay scene groups', () => {
    const empty = buildPhysicalOverlayScene(embodiment, { inertia: false, frames: false, collisions: false, contacts: false });
    expect(empty.children).toHaveLength(0);
    const selected = buildPhysicalOverlayScene(embodiment, { inertia: true, frames: true, collisions: true, contacts: true });
    expect(selected.children.map((child) => child.name)).toEqual(['inertia', 'frames', 'collisions', 'contacts']);
    expect(selected.getObjectByName('inertia')?.children).toHaveLength(1);
    expect(selected.getObjectByName('frames')?.getObjectByName('tool')).not.toBeNull();
    expect(selected.getObjectByName('frames')?.getObjectByName('tip')).not.toBeNull();
    expect(selected.getObjectByName('collisions')?.children).toHaveLength(2);
    expect(selected.getObjectByName('collisions')?.getObjectByName('base:base-collision')?.position.z).toBeCloseTo(0);
    expect(selected.getObjectByName('contacts')?.children).toHaveLength(0);
    expect(selected.getObjectByName('contacts')?.userData['available']).toBe(false);
  });

  it('draws contact points only from a supplied runtime contact trace', () => {
    const scene = buildPhysicalOverlayScene(embodiment, { inertia: false, frames: false, collisions: false, contacts: true }, {
      file: 'robot.urdf', link: null, contacts: [{ position: [0.1, 0.2, 0.3], depth: 0.004 }],
    });
    const contacts = scene.getObjectByName('contacts');
    expect(contacts?.children).toHaveLength(1);
    expect(contacts?.children[0]?.position.toArray()).toEqual([0.1, 0.2, 0.3]);
    expect(contacts?.children[0]?.userData['depth']).toBe(0.004);
    expect(contacts?.userData['available']).toBe(true);
  });

  it('preserves the whole frame tree and can scope overlays to the selected link', () => {
    const scene = buildPhysicalOverlayScene(embodiment, { inertia: false, frames: true, collisions: false, contacts: false }, { file: 'robot.urdf', link: 'tool' });
    const frames = scene.getObjectByName('frames');
    expect(frames?.getObjectByName('tool')).not.toBeNull();
    expect(frames?.getObjectByName('base')).not.toBeNull();
    const tip = frames?.getObjectByName('tip');
    expect(tip?.parent?.name).toBe('tool');
    tip?.updateWorldMatrix(true, true);
    const tipPosition = tip?.getWorldPosition(new THREE.Vector3());
    expect(tipPosition?.z).toBeCloseTo(0.5);
    const scopedCollision = buildPhysicalOverlayScene(embodiment, { inertia: false, frames: false, collisions: true, contacts: false }, { file: 'robot.urdf', link: 'tip' });
    expect(scopedCollision.getObjectByName('collisions')?.children).toHaveLength(1);
  });

  it('draws a sphere for equal principal moments and places the child frame at its joint origin', () => {
    const scene = buildPhysicalOverlayScene(embodiment, { inertia: true, frames: true, collisions: false, contacts: false });
    const ellipsoid = scene.getObjectByName('inertia')?.children[0];
    expect(ellipsoid?.scale.x).toBeCloseTo(ellipsoid?.scale.y ?? 0);
    expect(ellipsoid?.scale.y).toBeCloseTo(ellipsoid?.scale.z ?? 0);
    const toolAxis = scene.getObjectByName('frames')?.getObjectByName('tool');
    expect(toolAxis?.position.z).toBeCloseTo(0.2);
    expect(scene.getObjectByName('inertia')?.getObjectByName('base')?.scale.x).toBeGreaterThan(0);
  });
});
