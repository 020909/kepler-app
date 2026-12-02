/**
 * The runtime invariants: checks that need a run, a dataset or a stream, not only a model.
 *
 * These are the silent lies a static read cannot see: a control vector pinned at its limit, a body
 * 8 mm inside the floor, a camera whose principal point is off the image, a reset that does not
 * reproduce, a channel that never moves. Each one names the frame, the joint or the sensor and the
 * threshold that decided it. A check that cannot see its input returns nothing rather than a clean
 * bill: no trace is not a passing run.
 */
import type { ActionChannel, Embodiment, JointSpec, Provenance, UpAxis, Vec3 } from '../embodiment/types.ts';
import type { InvariantFinding, InvariantPolicy } from './types.ts';
import { DEFAULT_INVARIANT_POLICY } from './types.ts';

export interface RuntimeFrame {
  readonly t: number;
  readonly qpos: readonly number[];
  readonly qvel: readonly number[];
  readonly ctrl?: readonly number[];
  readonly contactDepth?: number;
  readonly contactCount?: number;
}

export interface RuntimeTrace {
  readonly frames: readonly RuntimeFrame[];
  readonly joints: readonly JointSpec[];
  readonly channels: readonly ActionChannel[];
  /** Two reset state hashes; equal is deterministic. */
  readonly resetHashes?: readonly [string, string];
  readonly controlHz?: number | null;
  readonly sensorHz?: number | null;
  readonly clockDomains?: readonly { readonly name: string; readonly mapped: boolean }[];
  readonly actionStats?: { readonly min: readonly number[]; readonly max: readonly number[] } | null;
  /** Flags the existing per-substep audit produced; this registry reports them, it does not recompute. */
  readonly solverFlags?: readonly { readonly subject: string; readonly sentence: string }[];
}

export interface RuntimeInput {
  readonly trace?: RuntimeTrace | null;
  readonly embodiment?: Embodiment | null;
  readonly gravity?: Vec3 | null;
  readonly upAxis?: UpAxis | null;
  readonly policy?: Partial<InvariantPolicy>;
}

export interface RuntimePolicy extends InvariantPolicy {
  /** Fraction of frames a control may sit at its limit before saturation is a finding. */
  readonly saturationFraction: number;
  /** Penetration in metres above which a contact is a finding. */
  readonly maxPenetrationM: number;
}

export const DEFAULT_RUNTIME_POLICY: RuntimePolicy = {
  ...DEFAULT_INVARIANT_POLICY,
  saturationFraction: 0.05,
  maxPenetrationM: 0.001,
};

function finding(input: {
  readonly code: InvariantFinding['code'];
  readonly severity: 'error' | 'warning';
  readonly subject: string;
  readonly sentence: string;
  readonly threshold?: number | null;
}): InvariantFinding {
  return { code: input.code, severity: input.severity, subject: input.subject, sentence: input.sentence, evidence: null, threshold: input.threshold ?? null };
}

const UP: Record<UpAxis, Vec3> = {
  x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1],
  '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1],
};

export function checkGravity(input: RuntimeInput): readonly InvariantFinding[] {
  if (input.gravity === null || input.gravity === undefined || input.upAxis === null || input.upAxis === undefined) return [];
  const magnitude = Math.hypot(...input.gravity);
  if (magnitude === 0) return [];
  const up = UP[input.upAxis];
  const dot = (input.gravity[0] * up[0] + input.gravity[1] * up[1] + input.gravity[2] * up[2]) / magnitude;
  if (dot > -0.9) {
    return [finding({ code: 'GRAVITY_UP_AXIS_INCONSISTENT', severity: 'error', subject: 'gravity', sentence: `gravity ${input.gravity.join(' ')} is not opposite the declared ${input.upAxis} up axis (cosine ${dot.toFixed(2)})`, threshold: -0.9 })];
  }
  return [];
}

function evidenceFor(provenance: Provenance): InvariantFinding['evidence'] {
  if (!('file' in provenance) || typeof provenance.file !== 'string') return null;
  const line = 'line' in provenance && typeof provenance.line === 'number' ? provenance.line : 1;
  return { file: provenance.file, line };
}

export function checkMeshScale(embodiment: Embodiment | null | undefined): readonly InvariantFinding[] {
  if (embodiment === null || embodiment === undefined) return [];
  /**
   * A mesh scale can also reach a run without reaching a link: an importer that meets a scale this
   * contract cannot store — a factor of 1000 in a foreign asset — records it as an unsupported
   * feature instead of writing a shape. Ignoring that entry would report a clean embodiment for an
   * asset a thousand times its real size, which is the exact lie this check exists to catch, so the
   * declared feature fires the same code as a scale read off a link.
   */
  const declared = (embodiment.unsupported ?? [])
    .filter((feature) => /mesh/i.test(feature.feature) && /scale/i.test(feature.feature))
    .map((feature) => ({
      code: 'MESH_SCALE_OFF_BY_1000' as const,
      severity: 'warning' as const,
      subject: feature.feature,
      sentence: `the source declares a ${feature.feature} this contract cannot express: ${feature.reason}`,
      evidence: evidenceFor(feature.provenance),
      threshold: 100,
    }));
  const measured = embodiment.links.flatMap((link) => [...link.visuals, ...link.collisions]
    .filter((shape) => shape.geometry.kind === 'mesh' && Math.max(...shape.geometry.scale.map((value) => Math.abs(value))) >= 100)
    .map((shape) => ({
      code: 'MESH_SCALE_OFF_BY_1000' as const,
      severity: 'warning' as const,
      subject: `${link.name}/${shape.name}`,
      sentence: `${shape.name} on ${link.name} has mesh scale ${shape.geometry.kind === 'mesh' ? shape.geometry.scale.join(' ') : ''}, more than 100x from unit scale`,
      evidence: evidenceFor(shape.provenance),
      threshold: 100,
    })));
  return [...declared, ...measured];
}

export function checkSaturation(trace: RuntimeTrace | null | undefined, policy: RuntimePolicy): readonly InvariantFinding[] {
  if (trace === null || trace === undefined || trace.frames.length < 10) return [];
  const findings: InvariantFinding[] = [];
  for (const channel of trace.channels) {
    if (channel.bounds === null) continue;
    const limit = Math.max(Math.abs(channel.bounds.low), Math.abs(channel.bounds.high));
    if (limit === 0) continue;
    const pinned = trace.frames.filter((frame) => {
      const value = frame.ctrl?.[channel.index];
      return value !== undefined && Math.abs(value) >= limit * 0.98;
    }).length;
    const fraction = pinned / trace.frames.length;
    if (fraction > policy.saturationFraction) {
      findings.push(finding({ code: 'ACTUATOR_SATURATION', severity: 'warning', subject: channel.name, sentence: `${channel.name} sits at ${channel.bounds.low}..${channel.bounds.high} for ${(fraction * 100).toFixed(1)}% of frames`, threshold: policy.saturationFraction }));
    }
  }
  return findings;
}

export function checkPenetration(trace: RuntimeTrace | null | undefined, policy: RuntimePolicy): readonly InvariantFinding[] {
  if (trace === null || trace === undefined) return [];
  let worst: RuntimeFrame | null = null;
  for (const frame of trace.frames) {
    if (worst === null || (frame.contactDepth ?? 0) > (worst.contactDepth ?? 0)) worst = frame;
  }
  const depth = worst?.contactDepth ?? 0;
  if (worst !== null && depth > policy.maxPenetrationM) {
    return [finding({ code: 'CONTACT_PENETRATION_EXCEEDS', severity: 'error', subject: 'contacts', sentence: `a contact is ${(depth * 1000).toFixed(1)} mm inside another body at t=${worst.t.toFixed(3)} s`, threshold: policy.maxPenetrationM })];
  }
  return [];
}

export function checkNyquist(trace: RuntimeTrace | null | undefined): readonly InvariantFinding[] {
  if (trace === null || trace === undefined || trace.controlHz === null || trace.controlHz === undefined || trace.sensorHz === null || trace.sensorHz === undefined) return [];
  if (trace.controlHz > trace.sensorHz / 2) {
    return [finding({ code: 'CONTROL_RATE_ABOVE_SENSOR_NYQUIST', severity: 'warning', subject: 'control rate', sentence: `control runs at ${trace.controlHz} Hz against a ${trace.sensorHz} Hz observation, above the ${trace.sensorHz / 2} Hz Nyquist limit`, threshold: trace.sensorHz / 2 })];
  }
  return [];
}

export function checkActionUnits(trace: RuntimeTrace | null | undefined, embodiment: Embodiment | null | undefined): readonly InvariantFinding[] {
  if (trace === null || trace === undefined || trace.actionStats === null || trace.actionStats === undefined || embodiment === null || embodiment === undefined) return [];
  const findings: InvariantFinding[] = [];
  for (const channel of trace.channels) {
    if (channel.joint === null || (channel.unit !== 'rad' && channel.unit !== 'm')) continue;
    const joint = embodiment.joints.find((candidate) => candidate.name === channel.joint);
    const limit = joint?.limits;
    if (limit === null || limit === undefined || limit.lower === null || limit.upper === null) continue;
    const reach = Math.max(Math.abs(limit.lower), Math.abs(limit.upper));
    const observed = Math.max(Math.abs(trace.actionStats.min[channel.index] ?? 0), Math.abs(trace.actionStats.max[channel.index] ?? 0));
    if (reach > 0 && observed > reach * 10) {
      findings.push(finding({ code: 'ACTION_UNITS_MISMATCH', severity: 'error', subject: channel.name, sentence: `${channel.name} is in ${channel.unit} but the data reaches ${observed.toFixed(2)}, ${(observed / reach).toFixed(0)}x the ${reach.toFixed(2)} limit`, threshold: reach * 10 }));
    }
  }
  return findings;
}

export function checkCameras(embodiment: Embodiment | null | undefined): readonly InvariantFinding[] {
  if (embodiment === null || embodiment === undefined) return [];
  const findings: InvariantFinding[] = [];
  const frames = new Set(embodiment.links.map((link) => link.name));
  for (const sensor of embodiment.sensors) {
    const intrinsics = sensor.calibration.intrinsics;
    if (intrinsics !== null) {
      const bad = intrinsics.fx <= 0 || intrinsics.fy <= 0 || intrinsics.width <= 0 || intrinsics.height <= 0 || intrinsics.cx < 0 || intrinsics.cy < 0 || intrinsics.cx > intrinsics.width || intrinsics.cy > intrinsics.height;
      if (bad) findings.push(finding({ code: 'CAMERA_INTRINSICS_OUT_OF_RANGE', severity: 'error', subject: sensor.name, sentence: `${sensor.name} has intrinsics fx=${intrinsics.fx} fy=${intrinsics.fy} cx=${intrinsics.cx} cy=${intrinsics.cy} in ${intrinsics.width}x${intrinsics.height}` }));
    }
    if ((sensor.kind === 'rgb' || sensor.kind === 'depth' || sensor.kind === 'lidar') && !frames.has(sensor.frame)) {
      findings.push(finding({ code: 'CAMERA_FRAME_NOT_IN_TF', severity: 'error', subject: sensor.name, sentence: `${sensor.name} is mounted on ${sensor.frame}, which is not a link in this embodiment` }));
    }
  }
  return findings;
}

export function checkNaN(trace: RuntimeTrace | null | undefined): readonly InvariantFinding[] {
  if (trace === null || trace === undefined) return [];
  for (const frame of trace.frames) {
    if (frame.qpos.some((value) => !Number.isFinite(value)) || frame.qvel.some((value) => !Number.isFinite(value))) {
      return [finding({ code: 'NAN_DIVERGENCE', severity: 'error', subject: 'state', sentence: `a non-finite state appears at t=${frame.t.toFixed(3)} s` })];
    }
  }
  return [];
}

export function checkReset(trace: RuntimeTrace | null | undefined): readonly InvariantFinding[] {
  if (trace === null || trace === undefined || trace.resetHashes === undefined) return [];
  const [first, second] = trace.resetHashes;
  if (first !== second) {
    return [finding({ code: 'RESET_NONDETERMINISTIC', severity: 'error', subject: 'reset', sentence: `two resets produced ${first} and ${second}` })];
  }
  return [];
}

export function checkClockDomains(trace: RuntimeTrace | null | undefined): readonly InvariantFinding[] {
  if (trace === null || trace === undefined || trace.clockDomains === undefined) return [];
  return trace.clockDomains
    .filter((domain) => !domain.mapped)
    .map((domain) => finding({ code: 'CLOCK_DOMAIN_UNMAPPED', severity: 'warning', subject: domain.name, sentence: `${domain.name} has no mapping to the run clock` }));
}

export function checkDeadActuators(trace: RuntimeTrace | null | undefined): readonly InvariantFinding[] {
  if (trace === null || trace === undefined || trace.frames.length < 10) return [];
  const findings: InvariantFinding[] = [];
  for (const channel of trace.channels) {
    const values = trace.frames.map((frame) => frame.ctrl?.[channel.index]).filter((value): value is number => value !== undefined);
    if (values.length < 10) continue;
    const spread = Math.max(...values) - Math.min(...values);
    if (spread < 1e-9) findings.push(finding({ code: 'DEAD_ACTUATOR', severity: 'warning', subject: channel.name, sentence: `${channel.name} is ${values[0] ?? 0} for all ${values.length} frames` }));
  }
  return findings;
}

export function checkJointLimitsInData(trace: RuntimeTrace | null | undefined): readonly InvariantFinding[] {
  if (trace === null || trace === undefined) return [];
  const findings: InvariantFinding[] = [];
  let index = 0;
  for (const joint of trace.joints) {
    if (joint.kind === 'fixed' || joint.kind === 'floating') continue;
    const limits = joint.limits;
    if (limits !== null && limits.lower !== null && limits.upper !== null) {
      for (const frame of trace.frames) {
        const value = frame.qpos[index];
        if (value !== undefined && (value < limits.lower - 1e-3 || value > limits.upper + 1e-3)) {
          findings.push(finding({ code: 'JOINT_LIMIT_VIOLATED_IN_DATA', severity: 'error', subject: joint.name, sentence: `${joint.name} is ${value.toFixed(3)} at t=${frame.t.toFixed(3)} s, outside ${limits.lower}..${limits.upper}` }));
          break;
        }
      }
    }
    index += 1;
  }
  return findings;
}

export function checkSolverFlags(trace: RuntimeTrace | null | undefined): readonly InvariantFinding[] {
  if (trace === null || trace === undefined || trace.solverFlags === undefined) return [];
  return trace.solverFlags.map((flag) => finding({ code: 'SOLVER_EJECTION', severity: 'error', subject: flag.subject, sentence: flag.sentence }));
}

export function checkRuntime(input: RuntimeInput): readonly InvariantFinding[] {
  const policy: RuntimePolicy = { ...DEFAULT_RUNTIME_POLICY, ...input.policy };
  return [
    ...checkGravity(input),
    ...checkMeshScale(input.embodiment),
    ...checkSaturation(input.trace, policy),
    ...checkPenetration(input.trace, policy),
    ...checkNyquist(input.trace),
    ...checkActionUnits(input.trace, input.embodiment),
    ...checkCameras(input.embodiment),
    ...checkNaN(input.trace),
    ...checkReset(input.trace),
    ...checkClockDomains(input.trace),
    ...checkDeadActuators(input.trace),
    ...checkJointLimitsInData(input.trace),
    ...checkSolverFlags(input.trace),
  ];
}