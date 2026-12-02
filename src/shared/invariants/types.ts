import type { Embodiment, Provenance, Quaternion } from '../embodiment/types.ts';

/** The closed list of physical invariants this build checks. */
export type InvariantCode =
  | 'INERTIA_NOT_PHYSICAL'
  | 'MASS_MISSING_DYNAMIC'
  | 'JOINT_LIMITS_INVERTED'
  | 'UNITS_SUSPECT_DEGREES'
  | 'QUAT_ORDER_UNDECLARED'
  | 'QUAT_NOT_UNIT'
  | 'TIMESTAMPS_NOT_MONOTONIC'
  | 'STREAM_SKEW_EXCEEDS_POLICY'
  | 'FRAME_GAP'
  | 'COLLISION_GEOMETRY_MISSING'
  | 'SELF_COLLISION_AT_ZERO'
  | 'TRIALS_BELOW_POLICY'
  | 'GRAVITY_UP_AXIS_INCONSISTENT'
  | 'MESH_SCALE_OFF_BY_1000'
  | 'ACTUATOR_SATURATION'
  | 'CONTACT_PENETRATION_EXCEEDS'
  | 'CONTROL_RATE_ABOVE_SENSOR_NYQUIST'
  | 'ACTION_UNITS_MISMATCH'
  | 'CAMERA_INTRINSICS_OUT_OF_RANGE'
  | 'CAMERA_FRAME_NOT_IN_TF'
  | 'NAN_DIVERGENCE'
  | 'RESET_NONDETERMINISTIC'
  | 'CLOCK_DOMAIN_UNMAPPED'
  | 'DEAD_ACTUATOR'
  | 'JOINT_LIMIT_VIOLATED_IN_DATA'
  | 'SOLVER_EJECTION';

/** A policy is a declared threshold, not a pass or fail in itself. */
export interface InvariantPolicy {
  /** The largest stream skew tolerated, in milliseconds. */
  readonly maxStreamSkewMs: number;
  /** The paired trials a claim needs before it is reported. */
  readonly minPairedTrials: number;
  /** An angle above this many radians is suspicious when the source says radians. */
  readonly suspectDegreesAboveRadians: number;
  /** How far a quaternion norm may sit from one. */
  readonly quaternionTolerance: number;
  /**
   * How far each collision shape is shrunk, in metres, before the zero-pose overlap test.
   *
   * Two links whose shapes only touch are not refused: a shape shrunk by this much must still reach
   * the other one, which means the real shapes interpenetrate by more than twice it. One millimetre
   * is the same order as the contact-penetration threshold, and it is the number in the sentence.
   */
  readonly selfCollisionShrinkM: number;
}

export const DEFAULT_INVARIANT_POLICY: InvariantPolicy = {
  maxStreamSkewMs: 16.6,
  minPairedTrials: 30,
  suspectDegreesAboveRadians: Math.PI * 2,
  quaternionTolerance: 1e-6,
  selfCollisionShrinkM: 0.001,
};

/** A stream's timestamps, in the source's own clock. */
export interface TimestampStream {
  /** The stream's name, such as overhead or joint_states. */
  readonly stream: string;
  /** The timestamps, in seconds or milliseconds; only their order matters. */
  readonly timestamps: readonly number[];
}

/** One measured skew between two streams, in milliseconds. */
export interface StreamSkew {
  /** The stream whose lag is being measured. */
  readonly stream: string;
  /** The skew in milliseconds. */
  readonly skewMs: number;
  /** The frame the skew was measured at, or null when it is a stream-wide statement. */
  readonly frame: number | null;
}

/** One quaternion and the order its source declared, or null when it did not. */
export interface QuaternionSample {
  /** What the quaternion belongs to, in a person's words. */
  readonly subject: string;
  /** The four numbers. */
  readonly value: Quaternion;
  /** The order the source declared, or null when it left it unstated. */
  readonly order: 'xyzw' | 'wxyz' | null;
  /** Where the value came from. */
  readonly provenance?: Provenance | null;
}

/** A result count, before any interval is computed. */
export interface TrialCount {
  /** The successes. */
  readonly successes: number;
  /** The trials. */
  readonly trials: number;
}

/** Everything one invariant pass can read. Every part is optional. */
export interface InvariantInput {
  /** The machine whose links and joints are checked. */
  readonly embodiment?: Embodiment | null;
  /** Streams whose timestamps are checked. */
  readonly streams?: readonly TimestampStream[];
  /** Measured stream skews. */
  readonly skews?: readonly StreamSkew[];
  /** Quaternions whose order and norm are checked. */
  readonly quaternions?: readonly QuaternionSample[];
  /** The result whose trial count is checked. */
  readonly trials?: TrialCount | null;
  /** The policy to apply. Missing fields use the defaults. */
  readonly policy?: Partial<InvariantPolicy>;
}

/** One finding, with the evidence and threshold that produced it. */
export interface InvariantFinding {
  /** The rule that fired. */
  readonly code: InvariantCode;
  /** An error is a physical contradiction; a warning is a fact that needs a person. */
  readonly severity: 'error' | 'warning';
  /** The object the finding is about. */
  readonly subject: string;
  /** The sentence a person reads. */
  readonly sentence: string;
  /** The file and line, when the source recorded one. */
  readonly evidence: { readonly file: string; readonly line: number } | null;
  /** The policy number that decided a threshold, or null for a structural rule. */
  readonly threshold: number | null;
}

/** The answer to one pass. */
export interface InvariantReport {
  /** Every finding, in rule order. */
  readonly findings: readonly InvariantFinding[];
  /** The policy that was applied. */
  readonly policy: InvariantPolicy;
}
