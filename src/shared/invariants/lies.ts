/**
 * The lie corpus: one crafted input per runtime check, and one healthy input.
 *
 * The corpus is the proof that a check is not decoration. Each case changes exactly one fact from
 * the healthy input, so a finding can only come from that fact. The bench runs all of them and
 * fails on a miss or on any finding from the healthy input, which is the false-positive budget.
 */
import { parseMjcf } from '../embodiment/from-mjcf.ts';
import type { Embodiment } from '../embodiment/types.ts';
import type { InvariantCode } from './types.ts';
import type { RuntimeInput, RuntimeTrace } from './runtime.ts';

const MODEL = '<mujoco model="lie-base"><worldbody><body name="b"><joint name="j" type="hinge" range="-1 1"/><geom type="box" size="0.1 0.1 0.1"/><camera name="cam"/></body></worldbody><actuator><position joint="j" ctrlrange="-1 1"/></actuator></mujoco>';

const baseEmbodiment = (): Embodiment => parseMjcf({ file: 'lie-base.xml', text: MODEL }).embodiment;

const FRAMES = 20;

export function baseTrace(): RuntimeTrace {
  const embodiment = baseEmbodiment();
  return {
    frames: Array.from({ length: FRAMES }, (_, index) => ({
      t: index / 30,
      qpos: [0.1 * Math.sin(index)],
      qvel: [0.1 * Math.cos(index)],
      ctrl: [0.1 * Math.sin(index)],
      contactDepth: 0,
      contactCount: 0,
    })),
    joints: embodiment.joints,
    channels: embodiment.actionSpace.channels,
    resetHashes: ['hash-a', 'hash-a'],
    controlHz: 30,
    sensorHz: 60,
    clockDomains: [{ name: 'camera', mapped: true }],
    actionStats: { min: [-0.1], max: [0.1] },
  };
}

export function healthyInput(): RuntimeInput {
  return { trace: baseTrace(), embodiment: baseEmbodiment(), gravity: [0, 0, -9.81], upAxis: 'z' };
}

function withFrames(trace: RuntimeTrace, mutate: (frames: RuntimeTrace['frames']) => RuntimeTrace['frames']): RuntimeTrace {
  return { ...trace, frames: mutate(trace.frames) };
}

function camera(intrinsics: { fx: number; fy: number; cx: number; cy: number; width: number; height: number } | null, frame = 'b'): Embodiment {
  const base = baseEmbodiment();
  return {
    ...base,
    sensors: [{
      name: 'wrist',
      kind: 'rgb',
      frame,
      rateHz: 30,
      convention: base.conventions[0]!,
      calibration: {
        intrinsics: intrinsics === null ? null : { ...intrinsics, distortion: [] },
        extrinsics: null,
        measuredAt: null,
      },
      provenance: base.provenance,
    }],
  };
}

export interface LieCase {
  readonly code: InvariantCode;
  readonly input: RuntimeInput;
}

export function lieCases(): readonly LieCase[] {
  const base = baseTrace();
  const embodiment = baseEmbodiment();
  return [
    { code: 'GRAVITY_UP_AXIS_INCONSISTENT', input: { ...healthyInput(), gravity: [0, 0, 9.81] } },
    {
      code: 'MESH_SCALE_OFF_BY_1000',
      input: {
        ...healthyInput(),
        embodiment: { ...embodiment, unsupported: [{ feature: 'mesh scale', reason: 'the mesh scale is 1000', provenance: embodiment.provenance }] },
      },
    },
    { code: 'ACTUATOR_SATURATION', input: { ...healthyInput(), trace: withFrames(base, (frames) => frames.map((frame) => ({ ...frame, ctrl: [1] }))) } },
    { code: 'CONTACT_PENETRATION_EXCEEDS', input: { ...healthyInput(), trace: withFrames(base, (frames) => frames.map((frame, index) => (index === 5 ? { ...frame, contactDepth: 0.01 } : frame))) } },
    { code: 'CONTROL_RATE_ABOVE_SENSOR_NYQUIST', input: { ...healthyInput(), trace: { ...base, controlHz: 50, sensorHz: 20 } } },
    { code: 'ACTION_UNITS_MISMATCH', input: { ...healthyInput(), trace: { ...base, actionStats: { min: [-50], max: [50] } } } },
    { code: 'CAMERA_INTRINSICS_OUT_OF_RANGE', input: { ...healthyInput(), embodiment: camera({ fx: -1, fy: 100, cx: 10, cy: 10, width: 64, height: 48 }) } },
    { code: 'CAMERA_FRAME_NOT_IN_TF', input: { ...healthyInput(), embodiment: camera(null, 'not-a-link') } },
    { code: 'NAN_DIVERGENCE', input: { ...healthyInput(), trace: withFrames(base, (frames) => frames.map((frame, index) => (index === 7 ? { ...frame, qpos: [Number.NaN] } : frame))) } },
    { code: 'RESET_NONDETERMINISTIC', input: { ...healthyInput(), trace: { ...base, resetHashes: ['hash-a', 'hash-b'] } } },
    { code: 'CLOCK_DOMAIN_UNMAPPED', input: { ...healthyInput(), trace: { ...base, clockDomains: [{ name: 'camera', mapped: false }] } } },
    { code: 'DEAD_ACTUATOR', input: { ...healthyInput(), trace: withFrames(base, (frames) => frames.map((frame) => ({ ...frame, ctrl: [0] }))) } },
    { code: 'JOINT_LIMIT_VIOLATED_IN_DATA', input: { ...healthyInput(), trace: withFrames(base, (frames) => frames.map((frame, index) => (index === 9 ? { ...frame, qpos: [2] } : frame))) } },
    { code: 'SOLVER_EJECTION', input: { ...healthyInput(), trace: { ...base, solverFlags: [{ subject: 'cup', sentence: 'the cup was pushed 4 mm out of the table in one substep' }] } } },
  ];
}