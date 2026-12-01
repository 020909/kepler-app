/** The deployment vocabulary: a safety envelope, a compatibility report and a dry run. */
import type { Embodiment, Vec3 } from '../embodiment/types.ts';

export interface SafetyEnvelope {
  readonly version: 1;
  /** Hard position and velocity bounds, per joint, in the model's own units. */
  readonly limits: readonly { readonly joint: string; readonly lower: number; readonly upper: number; readonly velocity: number; readonly torque: number }[];
  /** The heartbeat age at which the supervisor stops motion. */
  readonly watchdogMs: number;
  readonly geofence: { readonly min: Vec3; readonly max: Vec3 };
  /** A stop that stays latched until a person acknowledges it. */
  readonly softStopLatched: boolean;
}

export interface EnvelopeFinding {
  readonly code: 'ENVELOPE_WIDER_THAN_MODEL' | 'WATCHDOG_TOO_SLOW' | 'GEOFENCE_INVERTED' | 'UNKNOWN_JOINT';
  readonly sentence: string;
}

export interface CompatibilityReport {
  readonly ok: boolean;
  readonly fields: readonly { readonly field: string; readonly ok: boolean; readonly sentence: string }[];
}

export interface DryRunResult {
  readonly simulated: true;
  readonly commands: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
  readonly sentence: string;
}

export interface PolicyIo {
  readonly actionDimension: number;
  readonly unit: string;
  readonly rateHz: number;
}

export type { Embodiment };
