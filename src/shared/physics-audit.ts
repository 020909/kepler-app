/**
 * What a physics audit found, in the shape a claim can carry.
 *
 * An audit is not a pass mark. It names a frame and the bodies at it, so a reader can open the step
 * log and see the same numbers, which is the difference between a label and a guess.
 */
export type PhysicsCheck =
  | 'solver-ejection'
  | 'spawned-inside-support'
  | 'stuck-to-gripper'
  | 'teleport'
  | 'velocity-spike'
  | 'jerk-spike';

export interface PhysicsFlag {
  readonly check: PhysicsCheck;
  readonly phase: 'demonstration' | 'evaluation-baseline' | 'evaluation-trained';
  readonly episode: number;
  readonly frame: number;
  /** The one sentence a person reads: what moved, how far, and which body it came out of. */
  readonly detail: string;
  readonly evidence: Readonly<Record<string, unknown>>;
}

export interface PhysicsAudit {
  /** Episodes with a step log to read. */
  readonly checked: number;
  readonly flags: readonly PhysicsFlag[];
  readonly sentence: string;
}
