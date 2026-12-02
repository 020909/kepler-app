// @vitest-environment node
/**
 * `SELF_COLLISION_AT_ZERO`, over two models that differ in exactly one number.
 *
 * `fixtures/lies/self-collision-zero/robot.xml` is a gripper whose jaws are stacked on each other
 * at the zero pose; `fixtures/lies/self-collision-clear/robot.xml` is the same gripper with them
 * where they belong. Both are parsed by the real MJCF reader, so the fixture proves the whole path:
 * the geom's `pos` reaches `LinkShape.origin`, the joint origins place each link, and the pair that
 * is refused is the pair whose geometry actually overlaps.
 *
 * The arithmetic under it is checked separately against closed-form distances, because a GJK that is
 * wrong in one barycentric region returns a plausible number rather than an error, and the whole
 * value of this check rests on it never refusing a healthy model.
 */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseMjcf } from '../src/shared/embodiment/from-mjcf.ts';
import type { Embodiment, Geometry, LinkShape, Quaternion } from '../src/shared/embodiment/types.ts';
import { checkInvariants, checkSelfCollision, selfCollisionsAtZero, zeroPoseFrames } from '../src/shared/invariants/index.ts';
import { DEFAULT_INVARIANT_POLICY } from '../src/shared/invariants/types.ts';
import { scanWorkspace } from '../src/main/discovery/scan.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (name: string): string => readFileSync(path.join(ROOT, 'fixtures', 'lies', name, 'robot.xml'), 'utf8');

const OVERLAPPING = parseMjcf({ file: 'fixtures/lies/self-collision-zero/robot.xml', text: read('self-collision-zero') }).embodiment;
const CLEAR = parseMjcf({ file: 'fixtures/lies/self-collision-clear/robot.xml', text: read('self-collision-clear') }).embodiment;

const PROVENANCE = { source: 'parsed' as const, file: 'robot.xml', line: 1 };
const NO_ROTATION: Quaternion = { x: 0, y: 0, z: 0, w: 1 };

function shape(name: string, geometry: Geometry, at: readonly [number, number, number] = [0, 0, 0]): LinkShape {
  return { name, geometry, origin: { translation: at, rotation: NO_ROTATION }, provenance: PROVENANCE };
}

/** A model of two sibling links hanging off one fixed base, so neither pair is joint-adjacent. */
function twoLink(a: LinkShape, b: LinkShape): Embodiment {
  const flat = (name: string): Embodiment['links'][number] => ({
    name,
    role: 'fixed',
    inertial: null,
    visuals: [],
    collisions: [],
    provenance: PROVENANCE,
  });
  return {
    ...CLEAR,
    rootFrame: 'world',
    links: [{ ...flat('world') }, { ...flat('left'), collisions: [a] }, { ...flat('right'), collisions: [b] }],
    joints: ['left', 'right'].map((child, index) => ({
      name: `weld_${child}`,
      kind: 'fixed' as const,
      parent: 'world',
      child,
      axis: null,
      origin: { translation: [0, 0, 0] as const, rotation: NO_ROTATION },
      limits: null,
      dynamics: null,
      mimic: null,
      passive: true,
      provenance: { ...PROVENANCE, line: index + 2 },
    })),
  };
}

const codes = (embodiment: Embodiment): string[] => checkInvariants({ embodiment }).findings.map((finding) => finding.code);

describe('SELF_COLLISION_AT_ZERO', () => {
  it('refuses a model whose jaws are inside each other at the zero pose, naming both links', () => {
    const findings = checkInvariants({ embodiment: OVERLAPPING }).findings.filter((finding) => finding.code === 'SELF_COLLISION_AT_ZERO');
    expect(findings).toHaveLength(1);
    const [finding] = findings;
    expect(finding?.severity).toBe('error');
    // The two links a person has to look at, by the names their own file gives them.
    expect(finding?.sentence).toContain('left_finger');
    expect(finding?.sentence).toContain('right_finger');
    expect(finding?.subject).toBe('left_finger/right_finger');
    expect(finding?.evidence).toEqual({ file: 'fixtures/lies/self-collision-zero/robot.xml', line: expect.any(Number) });
    expect(finding?.threshold).toBe(DEFAULT_INVARIANT_POLICY.selfCollisionShrinkM);
  });

  it('stays quiet on the same model with the jaws where they belong', () => {
    expect(checkInvariants({ embodiment: CLEAR }).findings.filter((finding) => finding.severity === 'error')).toEqual([]);
    expect(selfCollisionsAtZero(CLEAR).pairs).toEqual([]);
  });

  it('reads the geom pose it needs out of the file rather than assuming the link origin', () => {
    // If the parser dropped the geom's `pos` these two pads would sit on their links' origins and
    // the pair would still overlap, so the model is checked by numbers that only the pose explains:
    // the pads are 0.01 m apart on paper because `left_finger` is at x=-0.005 and `right_finger` at
    // x=+0.005, and each pad is 0.02 m wide with no `pos` of its own.
    const left = OVERLAPPING.links.find((link) => link.name === 'left_finger');
    expect(left?.collisions[0]?.origin.translation).toEqual([0, 0, 0]);
    const frames = zeroPoseFrames(OVERLAPPING);
    expect(frames.get('left_finger')?.translation[0]).toBeCloseTo(-0.005, 9);
    expect(frames.get('right_finger')?.translation[0]).toBeCloseTo(0.005, 9);
    expect(frames.get('left_finger')?.translation[2]).toBeCloseTo(0.25, 9);
  });

  it('does not refuse the two links a joint pins together, which meet at the frame they share', () => {
    // `arm` is `left_finger`'s parent and their boxes are inside one another at zero, on purpose:
    // a joint's own two links are excluded, and the same model with the fingers pulled apart must
    // therefore find nothing at all — no arm-to-finger pair, and no arm-to-arm one.
    const pulled = {
      ...OVERLAPPING,
      links: OVERLAPPING.links.map((link) =>
        link.name === 'left_finger' || link.name === 'right_finger' ? { ...link, collisions: [] } : link,
      ),
    };
    expect(codes(pulled)).not.toContain('SELF_COLLISION_AT_ZERO');
  });

  it('places a shape by its own origin, so a pad moved out of the way clears', () => {
    const overlapping = twoLink(
      shape('a', { kind: 'box', size: [0.02, 0.02, 0.02] }),
      shape('b', { kind: 'box', size: [0.02, 0.02, 0.02] }),
    );
    expect(checkSelfCollision(overlapping, DEFAULT_INVARIANT_POLICY)).toHaveLength(1);
    const apart = twoLink(
      shape('a', { kind: 'box', size: [0.02, 0.02, 0.02] }),
      shape('b', { kind: 'box', size: [0.02, 0.02, 0.02] }, [0.2, 0, 0]),
    );
    expect(checkSelfCollision(apart, DEFAULT_INVARIANT_POLICY)).toEqual([]);
  });

  it('ignores a touch that the shrink tolerance explains and refuses a real penetration', () => {
    // Two 0.02 m boxes sharing one face touch at 0 penetration: the shrunk pair is 2 mm apart.
    const touching = twoLink(
      shape('a', { kind: 'box', size: [0.02, 0.02, 0.02] }),
      shape('b', { kind: 'box', size: [0.02, 0.02, 0.02] }, [0.02, 0, 0]),
    );
    expect(checkSelfCollision(touching, DEFAULT_INVARIANT_POLICY)).toEqual([]);
    // A millimetre of genuine interpenetration on each side is still under the tolerance.
    const almost = twoLink(
      shape('a', { kind: 'box', size: [0.02, 0.02, 0.02] }),
      shape('b', { kind: 'box', size: [0.02, 0.02, 0.02] }, [0.019, 0, 0]),
    );
    expect(checkSelfCollision(almost, DEFAULT_INVARIANT_POLICY)).toEqual([]);
    // A centimetre of overlap is not a rounding error.
    const deep = twoLink(
      shape('a', { kind: 'box', size: [0.02, 0.02, 0.02] }),
      shape('b', { kind: 'box', size: [0.02, 0.02, 0.02] }, [0.01, 0, 0]),
    );
    expect(checkSelfCollision(deep, DEFAULT_INVARIANT_POLICY)).toHaveLength(1);
  });

  it('says nothing about a pair it cannot measure, which is every mesh', () => {
    const meshes = twoLink(
      shape('a', { kind: 'mesh', file: 'a.stl', scale: [1, 1, 1] }),
      shape('b', { kind: 'mesh', file: 'b.stl', scale: [1, 1, 1] }),
    );
    const result = selfCollisionsAtZero(meshes);
    expect(result.pairs).toEqual([]);
    expect(result.tested).toBe(0);
    expect(result.meshesSkipped).toBe(2);
  });

  it('finds the overlap between primitives whose distance has a closed form', () => {
    // Spheres 0.06 m apart with radii 0.04 and 0.03 are 0.01 m clear of each other.
    expect(selfCollisionsAtZero(twoLink(
      shape('a', { kind: 'sphere', radius: 0.04 }),
      shape('b', { kind: 'sphere', radius: 0.03 }, [0.06, 0, 0]),
    )).pairs).toHaveLength(1);
    // The same two spheres one centimetre further out are not.
    expect(selfCollisionsAtZero(twoLink(
      shape('a', { kind: 'sphere', radius: 0.04 }),
      shape('b', { kind: 'sphere', radius: 0.03 }, [0.08, 0, 0]),
    )).pairs).toEqual([]);
    // A capsule lying across a sphere it misses by 4 mm, and one it does not.
    expect(selfCollisionsAtZero(twoLink(
      shape('a', { kind: 'capsule', radius: 0.01, length: 0.2 }),
      shape('b', { kind: 'sphere', radius: 0.02 }, [0, 0.04, 0]),
    )).pairs).toEqual([]);
    expect(selfCollisionsAtZero(twoLink(
      shape('a', { kind: 'capsule', radius: 0.01, length: 0.2 }),
      shape('b', { kind: 'sphere', radius: 0.02 }, [0, 0.02, 0]),
    )).pairs).toHaveLength(1);
    // Two cylinders on parallel axes 0.05 m apart with radii 0.03 each.
    expect(selfCollisionsAtZero(twoLink(
      shape('a', { kind: 'cylinder', radius: 0.03, length: 0.2 }),
      shape('b', { kind: 'cylinder', radius: 0.03, length: 0.2 }, [0.05, 0, 0]),
    )).pairs).toHaveLength(1);
    expect(selfCollisionsAtZero(twoLink(
      shape('a', { kind: 'cylinder', radius: 0.03, length: 0.2 }),
      shape('b', { kind: 'cylinder', radius: 0.03, length: 0.2 }, [0.08, 0, 0]),
    )).pairs).toEqual([]);
    // Two cylinders end to end, 1 mm of gap, then 5 mm of overlap along their shared axis.
    expect(selfCollisionsAtZero(twoLink(
      shape('a', { kind: 'cylinder', radius: 0.03, length: 0.2 }),
      shape('b', { kind: 'cylinder', radius: 0.03, length: 0.2 }, [0, 0, 0.201]),
    )).pairs).toEqual([]);
    expect(selfCollisionsAtZero(twoLink(
      shape('a', { kind: 'cylinder', radius: 0.03, length: 0.2 }),
      shape('b', { kind: 'cylinder', radius: 0.03, length: 0.2 }, [0, 0, 0.195]),
    )).pairs).toHaveLength(1);
  });

  it('reaches the person as a workspace diagnostic, not only as a finding', async () => {
    // The panel a person reads is built from the scan, so the check has to arrive there with its
    // sentence and the file it came from. A finding that only exists in a unit test reaches nobody.
    const directory = await mkdtemp(path.join(os.tmpdir(), 'kepler-self-collision-'));
    try {
      await mkdir(path.join(directory, 'project'), { recursive: true });
      await writeFile(path.join(directory, 'project', 'robot.xml'), read('self-collision-zero'));
      const scan = await scanWorkspace(directory);
      const diagnostic = scan.report.diagnostics.find((entry) => entry.code === 'SELF_COLLISION_AT_ZERO');
      expect(diagnostic).toBeDefined();
      expect(diagnostic?.severity).toBe('error');
      expect(diagnostic?.message).toContain('left_finger');
      expect(diagnostic?.message).toContain('right_finger');
      expect(diagnostic?.evidence).toEqual([{ file: 'project/robot.xml', line: expect.any(Number) }]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('rotates a shape by its own pose, so a turned box reaches somewhere else', () => {
    // A 0.2 m bar lying along x reaches a target 0.09 m out along x. Turned 90 degrees about z it
    // lies along y instead and that same target is 0.08 m clear of it: the pose decides where the
    // shape is, and reading the geometry without it would report the bar in both places.
    const probe = shape('a', { kind: 'sphere', radius: 0.01 }, [0.09, 0, 0]);
    const bar = { kind: 'box' as const, size: [0.2, 0.02, 0.02] as const };
    const straight: LinkShape = { name: 'b', geometry: bar, origin: { translation: [0, 0, 0], rotation: NO_ROTATION }, provenance: PROVENANCE };
    const turned: LinkShape = {
      name: 'b',
      geometry: bar,
      origin: { translation: [0, 0, 0], rotation: { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 } },
      provenance: PROVENANCE,
    };
    expect(selfCollisionsAtZero(twoLink(probe, straight)).pairs).toHaveLength(1);
    expect(selfCollisionsAtZero(twoLink(probe, turned)).pairs).toEqual([]);
  });
});
