import type { Embodiment, Provenance } from '../embodiment/types.ts';
import { wilson } from '../stats.ts';
import { inertiaIsPhysical } from './mechanics.ts';
export * from './types.ts';
export * from './runtime.ts';
export { inertiaIsPhysical } from './mechanics.ts';
export { selfCollisionsAtZero, zeroPoseFrames } from './self-collision.ts';

import {
  DEFAULT_INVARIANT_POLICY,
  type InvariantCode,
  type InvariantFinding,
  type InvariantInput,
  type InvariantPolicy,
  type InvariantReport,
  type QuaternionSample,
  type StreamSkew,
  type TimestampStream,
  type TrialCount,
} from './types.ts';
import { checkMeshScale } from './runtime.ts';
import { selfCollisionsAtZero } from './self-collision.ts';

function evidenceOf(provenance: Provenance | null | undefined): { readonly file: string; readonly line: number } | null {
  if (provenance === null || provenance === undefined) return null;
  if (!('file' in provenance) || provenance.file === null) return null;
  const line = 'line' in provenance && typeof provenance.line === 'number' ? provenance.line : 1;
  return { file: provenance.file, line };
}

function finding(input: {
  readonly code: InvariantCode;
  readonly severity: 'error' | 'warning';
  readonly subject: string;
  readonly sentence: string;
  readonly evidence?: { readonly file: string; readonly line: number } | null;
  readonly threshold?: number | null;
}): InvariantFinding {
  return {
    code: input.code,
    severity: input.severity,
    subject: input.subject,
    sentence: input.sentence,
    evidence: input.evidence ?? null,
    threshold: input.threshold ?? null,
  };
}

/** A free dynamic link needs a positive mass and a physical inertia tensor. */
export function checkInertia(embodiment: Embodiment | null | undefined): readonly InvariantFinding[] {
  if (embodiment === null || embodiment === undefined) return [];
  const findings: InvariantFinding[] = [];
  for (const link of embodiment.links) {
    if (link.role !== 'dynamic' || link.inertial === null) continue;
    const result = inertiaIsPhysical(link.inertial.inertia);
    if (!result.ok) {
      findings.push(finding({ code: 'INERTIA_NOT_PHYSICAL', severity: 'error', subject: link.name, sentence: result.reason ?? 'the inertia tensor is not physical', evidence: evidenceOf(link.provenance) }));
    }
  }
  return findings;
}

/** A dynamic link with no inertial block, or a mass of zero or less, is not a body. */
export function checkMass(embodiment: Embodiment | null | undefined): readonly InvariantFinding[] {
  if (embodiment === null || embodiment === undefined) return [];
  const findings: InvariantFinding[] = [];
  for (const link of embodiment.links) {
    if (link.role !== 'dynamic') continue;
    const file = 'file' in link.provenance && typeof link.provenance.file === 'string' ? link.provenance.file : '';
    // MJCF may infer mass and inertia from geometry; a missing <inertial> is not a lie there. URDF
    // has no such inference, so the same absence is a dynamic body with no properties.
    const infersMass = /\.(xml|mjcf)$/i.test(file);
    if (link.inertial === null) {
      if (!infersMass) findings.push(finding({ code: 'MASS_MISSING_DYNAMIC', severity: 'error', subject: link.name, sentence: `${link.name} is dynamic and has no inertial block`, evidence: evidenceOf(link.provenance) }));
      continue;
    }
    if (!(link.inertial.mass > 0)) {
      findings.push(finding({ code: 'MASS_MISSING_DYNAMIC', severity: 'error', subject: link.name, sentence: `${link.name} is dynamic and has mass ${link.inertial.mass} kg`, evidence: evidenceOf(link.provenance) }));
    }
  }
  return findings;
}

/** A lower limit above its upper limit cannot describe a joint's travel. */
export function checkJointLimits(embodiment: Embodiment | null | undefined): readonly InvariantFinding[] {
  if (embodiment === null || embodiment === undefined) return [];
  const findings: InvariantFinding[] = [];
  for (const joint of embodiment.joints) {
    const limits = joint.limits;
    if (limits === null || limits.lower === null || limits.upper === null) continue;
    if (limits.lower > limits.upper) {
      findings.push(finding({ code: 'JOINT_LIMITS_INVERTED', severity: 'error', subject: joint.name, sentence: `${joint.name} has lower limit ${limits.lower} above upper limit ${limits.upper}`, evidence: evidenceOf(joint.provenance) }));
    }
  }
  return findings;
}

/** A radian limit larger than 2π is more likely degrees than a real travel. */
export function checkUnits(embodiment: Embodiment | null | undefined, policy: InvariantPolicy): readonly InvariantFinding[] {
  if (embodiment === null || embodiment === undefined) return [];
  if (embodiment.conventions.some((convention) => convention.angleUnit === 'deg')) return [];
  const findings: InvariantFinding[] = [];
  for (const joint of embodiment.joints) {
    const limits = joint.limits;
    if (limits === null) continue;
    const largest = Math.max(Math.abs(limits.lower ?? 0), Math.abs(limits.upper ?? 0));
    if (largest > policy.suspectDegreesAboveRadians) {
      findings.push(finding({ code: 'UNITS_SUSPECT_DEGREES', severity: 'warning', subject: joint.name, sentence: `${joint.name} has a limit of ${largest.toFixed(2)} radians, which is more than 2π; the source may be writing degrees`, evidence: evidenceOf(joint.provenance), threshold: policy.suspectDegreesAboveRadians }));
    }
  }
  return findings;
}

/** A quaternion with no declared order, or a norm away from one, is reported. */
export function checkQuaternions(samples: readonly QuaternionSample[] | undefined, policy: InvariantPolicy): readonly InvariantFinding[] {
  if (samples === undefined) return [];
  const findings: InvariantFinding[] = [];
  for (const sample of samples) {
    if (sample.order === null) {
      findings.push(finding({ code: 'QUAT_ORDER_UNDECLARED', severity: 'warning', subject: sample.subject, sentence: `${sample.subject} is a quaternion with no declared order`, evidence: evidenceOf(sample.provenance) }));
    }
    const norm = Math.hypot(sample.value.x, sample.value.y, sample.value.z, sample.value.w);
    if (Math.abs(norm - 1) > policy.quaternionTolerance) {
      findings.push(finding({ code: 'QUAT_NOT_UNIT', severity: 'error', subject: sample.subject, sentence: `${sample.subject} has quaternion norm ${norm.toFixed(6)}, not one`, evidence: evidenceOf(sample.provenance), threshold: policy.quaternionTolerance }));
    }
  }
  return findings;
}

/** A stream whose timestamps go backwards is reported at the frame that did it. */
export function checkTimestamps(streams: readonly TimestampStream[] | undefined): readonly InvariantFinding[] {
  if (streams === undefined) return [];
  const findings: InvariantFinding[] = [];
  for (const stream of streams) {
    for (let index = 1; index < stream.timestamps.length; index += 1) {
      const previous = stream.timestamps[index - 1]!;
      const current = stream.timestamps[index]!;
      if (current <= previous) {
        findings.push(finding({ code: 'TIMESTAMPS_NOT_MONOTONIC', severity: 'error', subject: stream.stream, sentence: `${stream.stream} timestamp ${current} at frame ${index} does not follow ${previous}` }));
        break;
      }
    }
  }
  return findings;
}

/** Skew above the declared policy is a warning with the measured number. */
export function checkSkew(skews: readonly StreamSkew[] | undefined, policy: InvariantPolicy): readonly InvariantFinding[] {
  if (skews === undefined) return [];
  return skews
    .filter((skew) => skew.skewMs > policy.maxStreamSkewMs)
    .map((skew) => finding({ code: 'STREAM_SKEW_EXCEEDS_POLICY', severity: 'warning', subject: skew.stream, sentence: `${skew.stream} is ${skew.skewMs.toFixed(1)} ms behind${skew.frame === null ? '' : ` at frame ${skew.frame}`}, above the ${policy.maxStreamSkewMs} ms policy`, threshold: policy.maxStreamSkewMs }));
}

/** A joint or sensor that names a frame absent from the embodiment is a gap. */
export function checkFrames(embodiment: Embodiment | null | undefined): readonly InvariantFinding[] {
  if (embodiment === null || embodiment === undefined) return [];
  const frames = new Set(embodiment.links.map((link) => link.name));
  for (const tool of embodiment.tools) frames.add(tool.frame);
  for (const sensor of embodiment.sensors) frames.add(sensor.frame);
  const findings: InvariantFinding[] = [];
  const check = (subject: string, frame: string, provenance: Provenance): void => {
    if (!frames.has(frame)) {
      findings.push(finding({ code: 'FRAME_GAP', severity: 'error', subject, sentence: `${subject} names frame ${frame}, which no link or tool provides`, evidence: evidenceOf(provenance) }));
    }
  };
  for (const joint of embodiment.joints) {
    check(joint.name, joint.parent, joint.provenance);
    check(joint.name, joint.child, joint.provenance);
  }
  for (const sensor of embodiment.sensors) check(sensor.name, sensor.frame, sensor.provenance);
  for (const tool of embodiment.tools) check(tool.name, tool.frame, tool.provenance);
  return findings;
}

/**
 * Two links whose collision geometry is inside one another with every joint at zero.
 *
 * The pair is named, because a person has to know which two parts of their robot are stacked. A
 * model whose only colliding shapes are meshes is not judged: the mesh's vertices are not in the
 * contract, so the check has nothing to measure and says nothing rather than passing.
 */
export function checkSelfCollision(embodiment: Embodiment | null | undefined, policy: InvariantPolicy): readonly InvariantFinding[] {
  if (embodiment === null || embodiment === undefined) return [];
  const { pairs } = selfCollisionsAtZero(embodiment, policy.selfCollisionShrinkM);
  return pairs.map((pair) =>
    finding({
      code: 'SELF_COLLISION_AT_ZERO',
      severity: 'error',
      subject: `${pair.a}/${pair.b}`,
      sentence: `${pair.a} and ${pair.b} intersect at the zero pose: their collision geometry still overlaps with each shape shrunk by ${(policy.selfCollisionShrinkM * 1000).toFixed(1)} mm`,
      evidence: pair.evidence,
      threshold: policy.selfCollisionShrinkM,
    }),
  );
}

/** A dynamic link with a visual mesh and no collision geometry cannot be hit. */
export function checkCollisions(embodiment: Embodiment | null | undefined): readonly InvariantFinding[] {
  if (embodiment === null || embodiment === undefined) return [];
  return embodiment.links
    .filter((link) => link.role === 'dynamic' && link.visuals.length > 0 && link.collisions.length === 0)
    .map((link) => finding({ code: 'COLLISION_GEOMETRY_MISSING', severity: 'warning', subject: link.name, sentence: `${link.name} has a visual mesh and no collision geometry`, evidence: evidenceOf(link.provenance) }));
}

/** The count and its interval, below the paired-trial policy. */
export function checkTrials(trials: TrialCount | null | undefined, policy: InvariantPolicy): readonly InvariantFinding[] {
  if (trials === null || trials === undefined) return [];
  if (trials.trials >= policy.minPairedTrials) return [];
  const estimate = wilson(trials.successes, trials.trials);
  const interval = estimate === null ? 'no rate' : `${(estimate.value * 100).toFixed(1)}% [${(estimate.low * 100).toFixed(1)}, ${(estimate.high * 100).toFixed(1)}]`;
  return [
    finding({
      code: 'TRIALS_BELOW_POLICY',
      severity: 'warning',
      subject: 'the result',
      sentence: `${trials.successes} of ${trials.trials} trials (${interval}) is below the ${policy.minPairedTrials}-trial policy`,
      threshold: policy.minPairedTrials,
    }),
  ];
}

/** Every rule over one input, with default policy merged with the caller's overrides. */
export function checkInvariants(input: InvariantInput): InvariantReport {
  const policy: InvariantPolicy = { ...DEFAULT_INVARIANT_POLICY, ...input.policy };
  const findings: InvariantFinding[] = [
    ...checkInertia(input.embodiment),
    ...checkMass(input.embodiment),
    ...checkJointLimits(input.embodiment),
    ...checkUnits(input.embodiment, policy),
    ...checkMeshScale(input.embodiment),
    ...checkQuaternions(input.quaternions, policy),
    ...checkTimestamps(input.streams),
    ...checkSkew(input.skews, policy),
    ...checkFrames(input.embodiment),
    ...checkCollisions(input.embodiment),
    ...checkSelfCollision(input.embodiment, policy),
    ...checkTrials(input.trials, policy),
  ];
  return { findings, policy };
}