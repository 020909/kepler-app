// @vitest-environment node
/**
 * The semantic diff before and after Xacro expansion.
 *
 * Frame changes are reported but structural; a limit, unit, collision, assumption or reading change
 * blocks unless a correction names its key. The tests use the SO-101 contract as the base so the
 * snapshot is the real shape, not a second model written for the test.
 */
import { describe, expect, it } from 'vitest';
import { SO101_EMBODIMENT } from '../src/shared/embodiment/so101.ts';
import type { Embodiment, Inertial, JointSpec, LinkShape, LinkSpec } from '../src/shared/embodiment/types.ts';
import { diffSemantics, loadGate, semanticSnapshot } from '../src/shared/embodiment/semantic-diff.ts';
import type { AssumedNumber } from '../src/shared/scene.ts';

const NO_ORIGIN = { translation: [0, 0, 0], rotation: { x: 0, y: 0, z: 0, w: 1 } };
const PROVENANCE = { source: 'parsed' as const, file: 'robot.urdf', line: 4 };
const ORIGIN = { translation: [0, 0, 0] as const, rotation: { x: 0, y: 0, z: 0, w: 1 } };

const inertial: Inertial = {
  mass: 1,
  centerOfMass: [0, 0, 0],
  inertia: [
    [0.02, 0, 0],
    [0, 0.02, 0],
    [0, 0, 0.02],
  ],
};

const collision: LinkShape = {
  name: 'arm-collision',
  geometry: { kind: 'mesh', file: 'arm.stl', scale: [1, 1, 1] },
  origin: NO_ORIGIN,
  provenance: PROVENANCE,
};

function link(name: string, role: LinkSpec['role'], body: Inertial | null, collisions: readonly LinkShape[] = []): LinkSpec {
  return { name, role, inertial: body, visuals: [], collisions, provenance: PROVENANCE };
}

function joint(lower = -1, upper = 1): JointSpec {
  return {
    name: 'shoulder',
    kind: 'revolute',
    parent: 'base',
    child: 'arm',
    axis: [0, 0, 1],
    origin: ORIGIN,
    limits: { lower, upper, effort: null, velocity: null },
    dynamics: null,
    mimic: null,
    passive: false,
    provenance: PROVENANCE,
  };
}

function model(overrides: Partial<Embodiment> = {}): Embodiment {
  return {
    ...SO101_EMBODIMENT,
    links: [link('base', 'fixed', null), link('arm', 'dynamic', inertial, [collision])],
    joints: [joint()],
    tools: [],
    sensors: [],
    ...overrides,
  };
}

const ASSUMPTION: AssumedNumber = {
  object: 'cup',
  field: 'radius',
  at: 'cup.radius',
  what: 'cup radius',
  because: 'the sentence did not measure it',
  value: 0.022,
  unit: 'm',
};

const READING = 'success is the cup inside the drawer, with the jaws open';

describe('the semantic diff', () => {
  it('snapshots units, frames, limits, collision provenance, assumptions and readings', () => {
    const snapshot = semanticSnapshot({ embodiment: model(), assumptions: [ASSUMPTION], readings: [READING] });
    expect(snapshot.units).toHaveLength(1);
    expect(snapshot.frames).toEqual(['arm', 'base']);
    expect(snapshot.limits['shoulder']).toContain('lower=-1');
    expect(snapshot.collisions['arm']).toContain('arm.stl');
    expect(snapshot.assumptions['cup.radius']).toBe('0.022 m');
    expect(snapshot.readings).toEqual([READING]);
  });

  it('has no changes and does not block an identical plan', () => {
    const before = semanticSnapshot({ embodiment: model(), assumptions: [ASSUMPTION], readings: [READING] });
    const after = semanticSnapshot({ embodiment: model(), assumptions: [ASSUMPTION], readings: [READING] });
    const diff = diffSemantics(before, after);
    expect(diff.changes).toEqual([]);
    expect(diff.blocked).toBe(false);
  });

  it('blocks a joint-limit change and clears it only with a correction at its key', () => {
    const before = semanticSnapshot({ embodiment: model() });
    const after = semanticSnapshot({ embodiment: model({ joints: [joint(-2, 2)] }) });
    const blocked = diffSemantics(before, after);
    expect(blocked.blocked).toBe(true);
    expect(blocked.blockedBy).toEqual(['limit:shoulder']);
    const cleared = diffSemantics(before, after, { 'limit:shoulder': 'the published URDF widened the range' });
    expect(cleared.blocked).toBe(false);
    expect(cleared.changes[0]?.correction).toBe('the published URDF widened the range');
    expect(loadGate(blocked)).toEqual({ ok: false, sentence: 'the expanded file changed limit:shoulder without a stated correction' });
    expect(loadGate(cleared).ok).toBe(true);
  });

  it('blocks a unit change and a collision-provenance change', () => {
    const before = semanticSnapshot({ embodiment: model() });
    const unit = semanticSnapshot({
      embodiment: model({ conventions: SO101_EMBODIMENT.conventions.map((one) => ({ ...one, angleUnit: 'deg' as const })) }),
    });
    expect(diffSemantics(before, unit).blockedBy.some((key) => key.startsWith('unit:'))).toBe(true);

    const moved = semanticSnapshot({
      embodiment: model({
        links: [
          link('base', 'fixed', null),
          link('arm', 'dynamic', inertial, [{ ...collision, provenance: { ...PROVENANCE, line: 9 } }]),
        ],
      }),
    });
    expect(diffSemantics(before, moved).blockedBy).toEqual(['collision:arm']);
  });

  it('blocks a changed assumption or reading and reports a frame change without blocking it', () => {
    const before = semanticSnapshot({ embodiment: model(), assumptions: [ASSUMPTION], readings: [READING] });
    const changed = semanticSnapshot({
      embodiment: model(),
      assumptions: [{ ...ASSUMPTION, value: 0.04 }],
      readings: ['success is the cup inside the drawer'],
    });
    const diff = diffSemantics(before, changed);
    expect(diff.blocked).toBe(true);
    expect(diff.blockedBy).toEqual(expect.arrayContaining(['assumption:cup.radius', 'reading:plan']));

    const framed = semanticSnapshot({
      embodiment: model({ links: [link('base', 'fixed', null), link('arm', 'dynamic', inertial, [collision]), link('wrist', 'frame', null)] }),
      assumptions: [ASSUMPTION],
      readings: [READING],
    });
    const frameOnly = diffSemantics(before, framed);
    expect(frameOnly.changes.map((one) => one.kind)).toEqual(['frame']);
    expect(frameOnly.blocked).toBe(false);
  });

  it('does not let one correction cover another face-value change', () => {
    const before = semanticSnapshot({ embodiment: model(), assumptions: [ASSUMPTION] });
    const after = semanticSnapshot({
      embodiment: model({ joints: [joint(-2, 2)] }),
      assumptions: [{ ...ASSUMPTION, value: 0.04 }],
    });
    const diff = diffSemantics(before, after, { 'limit:shoulder': 'the published range widened' });
    expect(diff.blocked).toBe(true);
    expect(diff.blockedBy).toEqual(['assumption:cup.radius']);
  });
});
