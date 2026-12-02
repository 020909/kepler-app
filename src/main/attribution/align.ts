/**
 * First divergence: where two runs stop being the same run.
 *
 * A failure is not a feeling that the robot behaved badly; it is a time at which a measured signal
 * left the band the passing run defines. The check compares qpos, qvel, contact depth and frame
 * arrival on one clock, reports the first signal past a per-signal threshold, and names the frame.
 * A run with no baseline is not compared: silence is not a pass.
 */
import type { RuntimeFrame } from '../../shared/invariants/runtime.ts';

export interface DivergenceThreshold {
  /** Radians or metres, depending on the joint. */
  readonly qpos: number;
  /** Radians or metres per second. */
  readonly qvel: number;
  /** Metres of contact penetration. */
  readonly contactDepth: number;
  /** Seconds a camera frame may be late before it is a divergence. */
  readonly frameLate: number;
}

export const DEFAULT_DIVERGENCE: DivergenceThreshold = { qpos: 0.05, qvel: 0.5, contactDepth: 0.001, frameLate: 0.05 };

export interface FrameArrival {
  readonly t: number;
  readonly frame: number;
}

export interface DivergenceInput {
  readonly failed: readonly RuntimeFrame[];
  readonly baseline: readonly RuntimeFrame[];
  /** When each camera frame arrived, by frame number, on the run clock. */
  readonly failedFrames?: readonly FrameArrival[];
  readonly baselineFrames?: readonly FrameArrival[];
  readonly thresholds?: Partial<DivergenceThreshold>;
}

export interface DivergenceResult {
  readonly t: number | null;
  readonly signal: 'qpos' | 'qvel' | 'contact' | 'frame' | null;
  readonly frame: number | null;
  /**
   * Which joint left the band, or null when the signal was not a joint's.
   *
   * The index travels on its own because every surface that shows a failure has to name the joint,
   * and a caller that parsed it back out of the sentence would be reading prose for a number.
   */
  readonly joint: number | null;
  readonly magnitude: number | null;
  readonly threshold: number | null;
  readonly compared: number;
  readonly sentence: string;
}

function indexByTime(frames: readonly RuntimeFrame[]): Map<number, RuntimeFrame> {
  const map = new Map<number, RuntimeFrame>();
  for (const frame of frames) map.set(Math.round(frame.t * 1e6), frame);
  return map;
}

export function firstDivergence(input: DivergenceInput): DivergenceResult {
  const threshold = { ...DEFAULT_DIVERGENCE, ...input.thresholds };
  const baseline = indexByTime(input.baseline);
  let compared = 0;
  for (let index = 0; index < input.failed.length; index += 1) {
    const failed = input.failed[index]!;
    const other = baseline.get(Math.round(failed.t * 1e6));
    if (other === undefined) continue;
    compared += 1;
    const joints = Math.min(failed.qpos.length, other.qpos.length, failed.qvel.length, other.qvel.length);
    for (let joint = 0; joint < joints; joint += 1) {
      const qpos = Math.abs((failed.qpos[joint] ?? 0) - (other.qpos[joint] ?? 0));
      if (qpos > threshold.qpos) {
        return { t: failed.t, signal: 'qpos', frame: index, joint, magnitude: qpos, threshold: threshold.qpos, compared, sentence: `joint ${joint} left the baseline by ${qpos.toFixed(3)} at t=${failed.t.toFixed(3)} s (frame ${index})` };
      }
      const qvel = Math.abs((failed.qvel[joint] ?? 0) - (other.qvel[joint] ?? 0));
      if (qvel > threshold.qvel) {
        return { t: failed.t, signal: 'qvel', frame: index, joint, magnitude: qvel, threshold: threshold.qvel, compared, sentence: `joint ${joint} velocity left the baseline by ${qvel.toFixed(3)} at t=${failed.t.toFixed(3)} s (frame ${index})` };
      }
    }
    const depth = Math.abs((failed.contactDepth ?? 0) - (other.contactDepth ?? 0));
    if (depth > threshold.contactDepth) {
      return { t: failed.t, signal: 'contact', frame: index, joint: null, magnitude: depth, threshold: threshold.contactDepth, compared, sentence: `contact depth left the baseline by ${(depth * 1000).toFixed(1)} mm at t=${failed.t.toFixed(3)} s (frame ${index})` };
    }
  }
  const failedFrames = input.failedFrames ?? [];
  const baselineFrames = indexByTimeLoose(input.baselineFrames ?? []);
  for (const arrival of failedFrames) {
    const other = baselineFrames.get(arrival.frame);
    if (other === undefined) continue;
    const late = arrival.t - other;
    if (late > threshold.frameLate) {
      return { t: arrival.t, signal: 'frame', frame: arrival.frame, joint: null, magnitude: late, threshold: threshold.frameLate, compared, sentence: `camera frame ${arrival.frame} arrived ${(late * 1000).toFixed(0)} ms late at t=${arrival.t.toFixed(3)} s` };
    }
  }
  return { t: null, signal: null, frame: null, joint: null, magnitude: null, threshold: null, compared, sentence: compared === 0 ? 'no overlapping frames: this pair cannot say where they diverged' : `no divergence past the thresholds over ${compared} frames` };
}

function indexByTimeLoose(frames: readonly FrameArrival[]): Map<number, number> {
  return new Map(frames.map((entry) => [entry.frame, entry.t]));
}
