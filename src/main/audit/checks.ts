/**
 * The checks themselves, as functions over numbers.
 *
 * They take frames and return flags, so the same code runs on a fixture in a test
 * and on a chunk file in a lab's folder. Nothing here reads a file, and nothing
 * here guesses: a check that cannot decide stays quiet rather than warning.
 */
import type { AuditFlag, EpisodeFrames } from '../../shared/audit.ts';
import { actionStateLag, chunkSeams } from './chunk.ts';

/** A frame clock that drifts more than this from the declared rate is off cadence. */
export const CADENCE_TOLERANCE = 0.2;

/** The shortest run of identical frames that is a stall rather than a coincidence. */
export const STALL_MIN_FRAMES = 3;

function sameFrame(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return false;
  }
  return true;
}

export function checkCadence(frames: EpisodeFrames): AuditFlag[] {
  const { timestamps, fps, episode } = frames;
  if (timestamps.length < 2 || !(fps > 0)) return [];
  const expected = 1 / fps;
  const flags: AuditFlag[] = [];
  for (let index = 1; index < timestamps.length; index += 1) {
    const delta = timestamps[index]! - timestamps[index - 1]!;
    const offBy = Math.abs(delta - expected) / expected;
    if (offBy > CADENCE_TOLERANCE) {
      flags.push({
        kind: 'cadence',
        episode,
        frame: index,
        detail: `frame ${index} arrives ${delta.toFixed(4)} s after the one before it, and the declared rate is ${fps} fps (${expected.toFixed(4)} s)`,
        evidence: { delta, expected, offBy, fps },
      });
      break;
    }
  }
  return flags;
}

export function checkSkew(frames: EpisodeFrames): AuditFlag[] {
  const flags: AuditFlag[] = [];
  const { episode, frameIndices, states, actions, timestamps } = frames;
  if (states.length !== timestamps.length || actions.length !== timestamps.length) {
    flags.push({
      kind: 'skew',
      episode,
      frame: null,
      detail: `the episode has ${timestamps.length} timestamps, ${states.length} states and ${actions.length} actions, so one column is a frame off the others`,
      evidence: { timestamps: timestamps.length, states: states.length, actions: actions.length },
    });
  }
  if (frameIndices.length > 0) {
    for (let index = 0; index < frameIndices.length; index += 1) {
      const expected = frameIndices[0]! + index;
      if (frameIndices[index] !== expected) {
        flags.push({
          kind: 'skew',
          episode,
          frame: index,
          detail: `frame_index is ${frameIndices[index]} where the run implies ${expected}, which is a join landing off the frame boundary`,
          evidence: { frameIndex: frameIndices[index]!, expected },
        });
        break;
      }
    }
  }
  return flags;
}

export function checkJointRange(frames: EpisodeFrames): AuditFlag[] {
  const flags: AuditFlag[] = [];
  const { episode, states, jointNames } = frames;
  if (states.length === 0) return flags;

  for (let frame = 0; frame < states.length; frame += 1) {
    const state = states[frame]!;
    for (let joint = 0; joint < state.length; joint += 1) {
      const value = state[joint]!;
      if (!Number.isFinite(value)) {
        flags.push({
          kind: 'joint-range',
          episode,
          frame,
          detail: `${jointNames?.[joint] ?? `joint ${joint}`} is ${String(value)} at frame ${frame}`,
          evidence: { joint, value: String(value) },
        });
        return flags;
      }
    }
  }

  /**
   * A joint that never moves while its neighbours do is not a still robot: it is a
   * channel that was never wired, and it will make every downstream number wrong in
   * one direction.
   */
  const joints = states[0]!.length;
  for (let joint = 0; joint < joints; joint += 1) {
    let still = true;
    for (let frame = 1; frame < states.length && still; frame += 1) {
      if (states[frame]![joint] !== states[0]![joint]) still = false;
    }
    if (!still) continue;
    const moving = states.some((state) => state.some((value, index) => index !== joint && value !== states[0]![index]));
    if (!moving) continue;
    flags.push({
      kind: 'joint-range',
      episode,
      frame: null,
      detail: `${jointNames?.[joint] ?? `joint ${joint}`} holds ${states[0]![joint]} for all ${states.length} frames while another joint moves, so the channel is probably not wired`,
      evidence: { joint, value: states[0]![joint]!, frames: states.length },
    });
  }
  return flags;
}

export function checkJointLimits(frames: EpisodeFrames): AuditFlag[] {
  const { episode, states, jointNames, jointLimits } = frames;
  if (jointLimits === undefined) return [];
  for (let frame = 0; frame < states.length; frame += 1) {
    const state = states[frame]!;
    for (let joint = 0; joint < state.length; joint += 1) {
      const limit = jointLimits[joint];
      if (limit === undefined || limit === null) continue;
      const value = state[joint]!;
      if (value >= limit.lower && value <= limit.upper) continue;
      return [
        {
          kind: 'joint-limit',
          episode,
          frame,
          detail: `${jointNames?.[joint] ?? `joint ${joint}`} is ${String(value)} at frame ${frame}, outside its declared travel ${String(limit.lower)} to ${String(limit.upper)}`,
          evidence: { joint, value, lower: limit.lower, upper: limit.upper },
        },
      ];
    }
  }
  return [];
}

export function checkResolution(frames: EpisodeFrames): AuditFlag[] {
  const { episode, imageSizes, declaredImageSize } = frames;
  if (!imageSizes || !declaredImageSize) return [];
  for (let frame = 0; frame < imageSizes.length; frame += 1) {
    const size = imageSizes[frame]!;
    if (size.width !== declaredImageSize.width || size.height !== declaredImageSize.height) {
      return [
        {
          kind: 'resolution',
          episode,
          frame,
          detail: `frame ${frame} is ${size.width}x${size.height} and info.json declares ${declaredImageSize.width}x${declaredImageSize.height}`,
          evidence: { width: size.width, height: size.height, declaredWidth: declaredImageSize.width, declaredHeight: declaredImageSize.height },
        },
      ];
    }
  }
  return [];
}

/**
 * A stall is the same observation and the same command for several frames running:
 * the camera kept recording and the robot did not move. The flag names the first
 * frame it starts at and how long it lasts, which is what somebody needs to go and
 * look at it.
 */
export function checkStall(frames: EpisodeFrames): AuditFlag[] {
  const { episode, states, actions } = frames;
  const flags: AuditFlag[] = [];
  const length = Math.min(states.length, actions.length);
  let runStart = 0;
  for (let frame = 1; frame <= length; frame += 1) {
    const frozen =
      frame < length && sameFrame(states[frame]!, states[runStart]!) && sameFrame(actions[frame]!, actions[runStart]!);
    if (frozen) continue;
    const runLength = frame - runStart;
    if (runLength >= STALL_MIN_FRAMES) {
      flags.push({
        kind: 'stall',
        episode,
        frame: runStart,
        detail: `nothing moves from frame ${runStart} to frame ${frame - 1}: the same state and the same action for ${runLength} frames`,
        evidence: { frames: runLength, from: runStart, to: frame - 1 },
      });
    }
    runStart = frame;
  }
  return flags;
}

/**
 * Two episodes that start from the same observation are the same trial twice, which
 * inflates every rate computed over them. This is a relationship between episodes,
 * so it is checked once, across the set.
 */
export function checkDuplicateInitialStates(episodes: readonly EpisodeFrames[]): AuditFlag[] {
  const seen = new Map<string, number>();
  const flags: AuditFlag[] = [];
  for (const episode of episodes) {
    const first = episode.states[0];
    if (!first || first.length === 0) continue;
    const key = first.join(',');
    const previous = seen.get(key);
    if (previous === undefined) {
      seen.set(key, episode.episode);
      continue;
    }
    flags.push({
      kind: 'duplicate-initial-state',
      episode: episode.episode,
      frame: 0,
      detail: `episode ${episode.episode} starts from the same observation as episode ${previous}`,
      evidence: { duplicateOf: previous, state: first.join(', ') },
    });
  }
  return flags;
}

export function auditEpisode(frames: EpisodeFrames): AuditFlag[] {
  return [
    ...checkCadence(frames),
    ...checkSkew(frames),
    ...checkJointRange(frames),
    ...checkJointLimits(frames),
    ...checkResolution(frames),
    ...checkStall(frames),
    ...chunkSeams(frames),
    ...actionStateLag(frames),
  ];
}
