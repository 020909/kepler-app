/** The vocabulary of simulator protocol 2, shared so a caller and a test cannot disagree. */

export type MujocoCode = 'BAD_REQUEST' | 'MODEL_INVALID' | 'PHYSICS_NAN' | 'TIMEOUT' | 'UNSUPPORTED' | 'BOUND_REACHED' | 'WORKER_CRASHED' | 'CANCELLED' | 'SIM_BINARY_MISSING';

import type { RuntimeTrace } from './invariants/runtime.ts';
import type { InvariantFinding } from './invariants/types.ts';

/** One body's pose at one sample: the unit a per-link divergence is measured in. */
export interface MujocoBodyPose {
  readonly xpos: readonly number[];
  readonly xquat: readonly number[];
}

export interface MujocoFrame {
  readonly t: number;
  readonly qpos: readonly number[];
  readonly qvel: readonly number[];
  readonly hash: string;
  readonly ctrl?: readonly number[];
  readonly contact_depth?: number;
  readonly contact_count?: number;
  readonly tool?: readonly number[];
  /** Potential plus kinetic energy of the whole model, in joules. */
  readonly energy?: number;
  /** Present only when the run asked for named bodies. */
  readonly bodies?: Readonly<Record<string, MujocoBodyPose>>;
}

/** What a compiled model is, without stepping it: the input a URDF-to-MJCF loss report reads. */
export interface MujocoModelReport {
  readonly nbody: number;
  readonly njnt: number;
  readonly nq: number;
  readonly nv: number;
  readonly nu: number;
  readonly ngeom: number;
  readonly totalMass: number;
  readonly solver: string;
  readonly integrator: string;
  readonly iterations: number;
  readonly timestep: number;
  readonly bodies: readonly { readonly name: string; readonly parent: string; readonly mass: number; readonly inertia: readonly number[]; readonly geoms: number; readonly joints: number }[];
  readonly joints: readonly { readonly name: string; readonly type: number; readonly damping: number | null; readonly armature: number | null }[];
}

export interface MujocoLoad {
  /** Which reader compiled the file: a URDF goes through the same importer as an MJCF. */
  readonly format?: 'mjcf' | 'urdf';
  readonly nq: number;
  readonly nv: number;
  readonly nu: number;
  readonly nsensor: number;
  readonly nbody: number;
  readonly timestep: number;
  readonly bodies: readonly string[];
  readonly joints: readonly string[];
  readonly actuators: readonly string[];
  readonly sensors: readonly string[];
  readonly keyframes: readonly string[];
}

export interface MujocoRun {
  readonly frames: readonly MujocoFrame[];
  readonly contacts: number;
  readonly hash: string;
  readonly time: number;
  readonly nan: false;
}

export interface MujocoSnapshot {
  readonly t: number;
  readonly qpos: readonly number[];
  readonly qvel: readonly number[];
  readonly act: readonly number[];
  readonly hash: string;
}

export interface MujocoContact {
  readonly bodyA: string;
  readonly bodyB: string;
  readonly depth: number;
  readonly force: readonly number[];
}

export type MujocoAnswer =
  | { readonly kind: 'ok'; readonly [field: string]: unknown }
  | { readonly kind: 'refused'; readonly code: MujocoCode; readonly reason: string };
export type SimulateResult =
  | {
      readonly ok: true;
      readonly id: string;
      readonly frames: number;
      readonly contacts: number;
      readonly hash: string;
      readonly ms: number;
      readonly steps: number;
      readonly rate: number;
      readonly logPath: string;
      readonly logBytes: number;
      readonly truncated: boolean;
      readonly finalQpos: readonly number[];
      readonly tool: readonly number[];
      /** The kept frames as a runtime trace, so a finding can be placed on the run that made it. */
      readonly trace: RuntimeTrace;
      /** What the runtime invariants returned for this run. */
      readonly findings: readonly InvariantFinding[];
      readonly sentence: string;
    }
  | { readonly ok: false; readonly code: MujocoCode; readonly sentence: string };
