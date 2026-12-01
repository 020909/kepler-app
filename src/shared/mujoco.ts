/** The vocabulary of simulator protocol 2, shared so a caller and a test cannot disagree. */

export type MujocoCode = 'BAD_REQUEST' | 'MODEL_INVALID' | 'PHYSICS_NAN' | 'TIMEOUT' | 'UNSUPPORTED' | 'BOUND_REACHED' | 'WORKER_CRASHED' | 'CANCELLED';

export interface MujocoFrame {
  readonly t: number;
  readonly qpos: readonly number[];
  readonly qvel: readonly number[];
  readonly hash: string;
  readonly tool?: readonly number[];
}

export interface MujocoLoad {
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
