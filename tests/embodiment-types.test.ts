// @vitest-environment node
/**
 * The embodiment contract compiles one sample.
 *
 * A1 is types only, so the test is the compiler: the sample below cannot be written unless every
 * required field of an Embodiment is present and every union is used at a value inside it. The
 * assertions that follow are only there to keep the file a test rather than a type tour.
 */
import { describe, expect, it } from 'vitest';
import type {
  Capability,
  Convention,
  Embodiment,
  Provenance,
} from '../src/shared/embodiment/types.ts';

const PARSED: Provenance = { source: 'parsed', file: 'fixtures/arm.urdf', line: 12 };

const SOURCE_CONVENTION: Convention = {
  scope: 'source',
  stream: null,
  upAxis: 'z',
  handedness: 'right',
  quaternionOrder: 'xyzw',
  angleUnit: 'rad',
  lengthUnit: 'm',
  timeUnit: 's',
  cameraFrame: null,
  provenance: PARSED,
};

const CAMERA_CONVENTION: Convention = {
  ...SOURCE_CONVENTION,
  scope: 'stream',
  stream: 'overhead',
  cameraFrame: 'ros-rdf',
};

const CAPABILITIES: readonly Capability[] = [
  { state: 'supported', note: 'kinematic playback' },
  { state: 'unsupported', reason: 'the deployment adapter is not in this build' },
  { state: 'needs', requirement: 'a rig record for this machine' },
];

const PROVENANCE: readonly Provenance[] = [
  PARSED,
  { source: 'builtin', file: 'src/shared/embodiment/types.ts', line: 1 },
  { source: 'overlay', file: '.kepler/overlay.v1.yaml', line: 4 },
  { source: 'inferred', file: 'fixtures/arm.urdf', line: null, note: 'an axis with no declared unit' },
  { source: 'executable-load', file: null, line: null, note: 'a loader reported the joint count' },
];

const SAMPLE = {
  schema: 'kepler.embodiment.v1',
  id: 'so101-sample',
  name: 'SO-101 sample arm',
  kind: 'arm',
  rootFrame: 'base',
  links: [
    {
      name: 'base',
      role: 'frame',
      inertial: null,
      visuals: [],
      collisions: [],
      provenance: PARSED,
    },
    {
      name: 'arm',
      role: 'dynamic',
      inertial: {
        mass: 1.2,
        centerOfMass: [0, 0, 0.1],
        inertia: [
          [0.01, 0, 0],
          [0, 0.01, 0],
          [0, 0, 0.002],
        ],
      },
      visuals: [
        { name: 'arm mesh', geometry: { kind: 'mesh', file: 'meshes/arm.stl', scale: [1, 1, 1] }, origin: { translation: [0, 0, 0], rotation: { x: 0, y: 0, z: 0, w: 1 } }, provenance: PARSED },
      ],
      collisions: [
        { name: 'arm capsule', geometry: { kind: 'capsule', radius: 0.03, length: 0.2 }, origin: { translation: [0, 0, 0], rotation: { x: 0, y: 0, z: 0, w: 1 } }, provenance: PARSED },
      ],
      provenance: PARSED,
    },
  ],
  joints: [
    {
      name: 'shoulder',
      kind: 'revolute',
      parent: 'base',
      child: 'arm',
      axis: [0, 0, 1],
      origin: { translation: [0, 0, 0], rotation: { x: 0, y: 0, z: 0, w: 1 } },
      limits: { lower: -3.14, upper: 3.14, effort: 12, velocity: 2 },
      dynamics: { damping: 0.1, friction: 0.02, armature: null },
      mimic: null,
      passive: false,
      provenance: PARSED,
    },
  ],
  tools: [
    {
      name: 'jaw',
      frame: 'arm',
      link: 'arm',
      kind: 'parallel-jaw',
      joints: ['shoulder'],
      opening: { min: 0, max: 0.05 },
      provenance: PARSED,
    },
  ],
  sensors: [
    {
      name: 'overhead',
      kind: 'rgb',
      frame: 'base',
      rateHz: 30,
      convention: CAMERA_CONVENTION,
      calibration: {
        intrinsics: { fx: 600, fy: 600, cx: 320, cy: 240, width: 640, height: 480, distortion: [] },
        extrinsics: { translation: [0, 0, 0.6], rotation: { x: 0, y: 0, z: 0, w: 1 } },
        measuredAt: '2026-11-30T00:00:00Z',
      },
      provenance: PARSED,
    },
  ],
  actionSpace: {
    kind: 'joint-position',
    channels: [
      { name: 'shoulder', kind: 'joint-position', index: 0, joint: 'shoulder', unit: 'rad', bounds: { low: -3.14, high: 3.14 } },
    ],
    controlHz: 20,
    frame: 'base',
    convention: SOURCE_CONVENTION,
    provenance: PARSED,
  },
  observation: {
    channels: [
      {
        key: 'observation.images.overhead',
        kind: 'rgb',
        shape: [3, 480, 640],
        dtype: 'uint8',
        unit: 'unitless',
        frame: null,
        rateHz: 30,
        convention: CAMERA_CONVENTION,
      },
    ],
    rateHz: 30,
    provenance: PARSED,
  },
  conventions: [SOURCE_CONVENTION, CAMERA_CONVENTION],
  capabilities: [
    { operation: 'simulate', capability: CAPABILITIES[0]! },
    { operation: 'deploy', capability: CAPABILITIES[1]! },
    { operation: 'record', capability: CAPABILITIES[2]! },
  ],
  unsupported: [
    { feature: 'closed chain', reason: 'this contract is a tree and the source has a loop', provenance: PARSED },
  ],
  provenance: PARSED,
} as const satisfies Embodiment;

describe('the embodiment contract', () => {
  it('compiles one machine and keeps the three capability answers distinct', () => {
    expect(SAMPLE.schema).toBe('kepler.embodiment.v1');
    expect(SAMPLE.joints[0]?.kind).toBe('revolute');
    expect(SAMPLE.capabilities.map((entry) => entry.capability.state)).toEqual([
      'supported',
      'unsupported',
      'needs',
    ]);
    expect(SAMPLE.observation.channels[0]?.shape).toEqual([3, 480, 640]);
    expect(SAMPLE.unsupported[0]?.feature).toBe('closed chain');
  });

  it('keeps every provenance form, including the two that cannot name a line', () => {
    expect(PROVENANCE.map((entry) => entry.source)).toEqual([
      'parsed',
      'builtin',
      'overlay',
      'inferred',
      'executable-load',
    ]);
  });
});
