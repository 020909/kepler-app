// @vitest-environment node
/** Each physical invariant fires on a bad fixture and stays quiet on the matching good one. */
import { describe, expect, it } from 'vitest';
import { SO101_EMBODIMENT } from '../src/shared/embodiment/so101.ts';
import type { Embodiment, Inertial, JointSpec, LinkShape, LinkSpec } from '../src/shared/embodiment/types.ts';
import {
  checkCollisions,
  checkFrames,
  checkInertia,
  checkJointLimits,
  checkMass,
  checkQuaternions,
  checkSkew,
  checkTimestamps,
  checkTrials,
  checkUnits,
  checkInvariants,
} from '../src/shared/invariants/index.ts';
import { DEFAULT_INVARIANT_POLICY } from '../src/shared/invariants/types.ts';

const PROVENANCE = { source: 'parsed' as const, file: 'robot.urdf', line: 4 };
const ORIGIN = { translation: [0, 0, 0] as const, rotation: { x: 0, y: 0, z: 0, w: 1 } };

const inertial = (moments: readonly [number, number, number]): Inertial => ({
  mass: 1,
  centerOfMass: [0, 0, 0],
  inertia: [
    [moments[0], 0, 0],
    [0, moments[1], 0],
    [0, 0, moments[2]],
  ],
});

const mesh: LinkShape = { name: 'mesh', geometry: { kind: 'mesh', file: 'arm.stl', scale: [1, 1, 1] }, origin: { translation: [0, 0, 0], rotation: { x: 0, y: 0, z: 0, w: 1 } }, provenance: PROVENANCE };
const collision: LinkShape = { name: 'collision', geometry: { kind: 'cylinder', radius: 0.03, length: 0.2 }, origin: { translation: [0, 0, 0], rotation: { x: 0, y: 0, z: 0, w: 1 } }, provenance: PROVENANCE };

function link(name: string, role: LinkSpec['role'], body: Inertial | null, visuals: readonly LinkShape[] = [], collisions: readonly LinkShape[] = []): LinkSpec {
  return { name, role, inertial: body, visuals, collisions, provenance: PROVENANCE };
}

function joint(limits: JointSpec['limits']): JointSpec {
  return {
    name: 'shoulder',
    kind: 'revolute',
    parent: 'base',
    child: 'arm',
    axis: [0, 0, 1],
    origin: ORIGIN,
    limits,
    dynamics: null,
    mimic: null,
    passive: false,
    provenance: PROVENANCE,
  };
}

function model(overrides: Partial<Embodiment> = {}): Embodiment {
  return {
    ...SO101_EMBODIMENT,
    links: [link('base', 'fixed', null), link('arm', 'dynamic', inertial([0.02, 0.02, 0.02]))],
    joints: [joint({ lower: -1, upper: 1, effort: null, velocity: null })],
    tools: [],
    sensors: [],
    ...overrides,
  };
}

describe('the physical invariants', () => {
  it('INERTIA_NOT_PHYSICAL fires on a triangle-inequality failure and clears on a physical tensor', () => {
    const bad = model({ links: [link('base', 'fixed', null), link('arm', 'dynamic', inertial([0.01, 0.01, 0.1]))] });
    expect(checkInertia(bad).map((one) => one.code)).toEqual(['INERTIA_NOT_PHYSICAL']);
    expect(checkInertia(model())).toEqual([]);
  });

  it('MASS_MISSING_DYNAMIC fires without an inertial block and clears with a positive mass', () => {
    const bad = model({ links: [link('base', 'fixed', null), link('arm', 'dynamic', null)] });
    expect(checkMass(bad).map((one) => one.code)).toEqual(['MASS_MISSING_DYNAMIC']);
    expect(checkMass(model())).toEqual([]);
  });

  it('JOINT_LIMITS_INVERTED fires on lower above upper and clears on a range', () => {
    const bad = model({ joints: [joint({ lower: 2, upper: -2, effort: null, velocity: null })] });
    expect(checkJointLimits(bad).map((one) => one.code)).toEqual(['JOINT_LIMITS_INVERTED']);
    expect(checkJointLimits(model())).toEqual([]);
  });

  it('MESH_SCALE_OFF_BY_1000 names a source mesh whose explicit scale is 1000x', () => {
    const scaled = model({
      links: [
        link('base', 'fixed', null),
        { ...link('arm', 'dynamic', inertial([0.02, 0.02, 0.02])), collisions: [{ ...mesh, name: 'arm-shape', geometry: { kind: 'mesh', file: 'meshes/arm.stl', scale: [1000, 1000, 1000] } }] },
      ],
    });
    const finding = checkInvariants({ embodiment: scaled }).findings.find((one) => one.code === 'MESH_SCALE_OFF_BY_1000');
    expect(finding).toMatchObject({ subject: 'arm/arm-shape', evidence: { file: PROVENANCE.file, line: PROVENANCE.line } });
  });

  it('UNITS_SUSPECT_DEGREES warns on a 7 radian limit and clears when the source declares degrees', () => {
    const rad = model({ joints: [joint({ lower: -7, upper: 7, effort: null, velocity: null })] });
    expect(checkUnits(rad, DEFAULT_INVARIANT_POLICY).map((one) => one.code)).toEqual(['UNITS_SUSPECT_DEGREES']);
    const deg = model({
      joints: [joint({ lower: -7, upper: 7, effort: null, velocity: null })],
      conventions: SO101_EMBODIMENT.conventions.map((one) => ({ ...one, angleUnit: 'deg' as const })),
    });
    expect(checkUnits(deg, DEFAULT_INVARIANT_POLICY)).toEqual([]);
  });

  it('QUAT_ORDER_UNDECLARED and QUAT_NOT_UNIT fire independently and clear on a declared unit value', () => {
    const undeclared = { subject: 'wrist', value: { x: 0, y: 0, z: 0, w: 1 }, order: null, provenance: PROVENANCE };
    const notUnit = { subject: 'wrist', value: { x: 0, y: 0, z: 0, w: 2 }, order: 'xyzw' as const, provenance: PROVENANCE };
    expect(checkQuaternions([undeclared], DEFAULT_INVARIANT_POLICY).map((one) => one.code)).toEqual(['QUAT_ORDER_UNDECLARED']);
    expect(checkQuaternions([notUnit], DEFAULT_INVARIANT_POLICY).map((one) => one.code)).toEqual(['QUAT_NOT_UNIT']);
    expect(checkQuaternions([{ ...undeclared, order: 'xyzw' }], DEFAULT_INVARIANT_POLICY)).toEqual([]);
  });

  it('TIMESTAMPS_NOT_MONOTONIC fires on a repeat and clears on a rising stream', () => {
    expect(checkTimestamps([{ stream: 'joints', timestamps: [0, 1, 1] }]).map((one) => one.code)).toEqual(['TIMESTAMPS_NOT_MONOTONIC']);
    expect(checkTimestamps([{ stream: 'joints', timestamps: [0, 1, 2] }])).toEqual([]);
  });

  it('STREAM_SKEW_EXCEEDS_POLICY uses the declared millisecond policy', () => {
    expect(checkSkew([{ stream: 'overhead', skewMs: 20, frame: 3 }], DEFAULT_INVARIANT_POLICY).map((one) => one.code)).toEqual(['STREAM_SKEW_EXCEEDS_POLICY']);
    expect(checkSkew([{ stream: 'overhead', skewMs: 5, frame: 3 }], DEFAULT_INVARIANT_POLICY)).toEqual([]);
    expect(checkSkew([{ stream: 'overhead', skewMs: 20, frame: 3 }], { ...DEFAULT_INVARIANT_POLICY, maxStreamSkewMs: 25 })).toEqual([]);
  });

  it('FRAME_GAP fires when a joint names a missing link and clears on the declared tree', () => {
    const bad = model({ joints: [{ ...joint({ lower: -1, upper: 1, effort: null, velocity: null }), child: 'missing' }] });
    expect(checkFrames(bad).map((one) => one.code)).toEqual(['FRAME_GAP']);
    expect(checkFrames(model())).toEqual([]);
  });

  it('COLLISION_GEOMETRY_MISSING fires on a visual-only dynamic link and clears on a collision shape', () => {
    const bad = model({ links: [link('base', 'fixed', null), link('arm', 'dynamic', inertial([0.02, 0.02, 0.02]), [mesh])] });
    const good = model({ links: [link('base', 'fixed', null), link('arm', 'dynamic', inertial([0.02, 0.02, 0.02]), [mesh], [collision])] });
    expect(checkCollisions(bad).map((one) => one.code)).toEqual(['COLLISION_GEOMETRY_MISSING']);
    expect(checkCollisions(good)).toEqual([]);
  });

  it('TRIALS_BELOW_POLICY includes the count and the interval, and clears at the policy', () => {
    const findings = checkTrials({ successes: 5, trials: 10 }, DEFAULT_INVARIANT_POLICY);
    expect(findings.map((one) => one.code)).toEqual(['TRIALS_BELOW_POLICY']);
    expect(findings[0]?.sentence).toContain('5 of 10 trials');
    expect(findings[0]?.sentence).toContain('below the 30-trial policy');
    expect(checkTrials({ successes: 15, trials: 30 }, DEFAULT_INVARIANT_POLICY)).toEqual([]);
  });

  it('runs every rule in one pass and merges a policy override', () => {
    const report = checkInvariants({
      embodiment: model({ links: [link('base', 'fixed', null), link('arm', 'dynamic', null)] }),
      streams: [{ stream: 'joints', timestamps: [0, 1, 1] }],
      skews: [{ stream: 'overhead', skewMs: 20, frame: 1 }],
      trials: { successes: 1, trials: 2 },
      policy: { maxStreamSkewMs: 25 },
    });
    expect(report.policy.maxStreamSkewMs).toBe(25);
    expect(report.findings.map((one) => one.code)).toEqual([
      'MASS_MISSING_DYNAMIC',
      'TIMESTAMPS_NOT_MONOTONIC',
      'TRIALS_BELOW_POLICY',
    ]);
  });
});
