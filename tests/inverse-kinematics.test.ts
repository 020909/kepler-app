import { describe, expect, it } from 'vitest';
import {
  clampPose,
  framesForChain,
  linkFrames,
  toolPoint,
  transformPoint,
} from '../src/renderer/src/stations/spatial/kinematics.ts';
import {
  SO101_JOINTS,
  SO101_TOOL_CHAIN,
  ZERO_POSE,
  scriptedPose,
} from '../src/renderer/src/stations/spatial/so101.ts';
import {
  rotationOf,
  solveIk,
  stretchedPose,
  type Axes,
  type IkModel,
} from '../src/shared/inverse-kinematics.ts';
import { SO101_ARM } from '../src/main/spatial/index.ts';

/**
 * Three starting poses, all inside the limits the URDF publishes and none of them alike: a solver's
 * answer is a search, so an answer that only appears from one seed is an answer this arm cannot
 * count on. Every reach test below runs the whole list and asserts on each.
 */
const SEEDS: readonly (readonly number[])[] = [
  ZERO_POSE,
  [0.4, -1.2, 1.2, 0.6, 0.3, 0.9],
  [-0.9, 0.8, -1.0, -1.2, -1.5, 0.2],
];

/**
 * The configurations this repository already pins: the zero pose, the two poses `reconstruction.test.ts`
 * replays, and three samples of the scripted track `so101-urdf.test.ts` holds inside every limit. A
 * solver proved on configurations nobody else uses is a solver proved on its own fixtures.
 */
const PINNED: readonly number[][] = [
  [...ZERO_POSE],
  [0.1, -0.2, 0.3, -0.4, 0.5, 0.2],
  [0.6, 0, 0, 0, 0, 0],
  [...scriptedPose(0.4)],
  [...scriptedPose(1.3)],
  [...scriptedPose(2.4)],
];

const axesOfMatrix = (frame: Float64Array): Axes => [
  [frame[0] as number, frame[1] as number, frame[2] as number],
  [frame[4] as number, frame[5] as number, frame[6] as number],
  [frame[8] as number, frame[9] as number, frame[10] as number],
];

const apart = (a: readonly number[], b: readonly number[]): number =>
  Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

describe('the chain driver', () => {
  it('is the forward path the viewport draws, link for link', () => {
    for (const pose of PINNED) {
      const drawn = linkFrames(pose);
      const walked = framesForChain(SO101_JOINTS, pose);
      expect([...walked.keys()]).toEqual([...drawn.keys()]);
      for (const [link, matrix] of drawn) {
        const other = walked.get(link);
        expect(other, link).toBeDefined();
        for (let entry = 0; entry < 16; entry += 1) {
          expect(other?.[entry], `${link}[${entry}]`).toBeCloseTo(matrix[entry] as number, 12);
        }
      }
    }
  });

  it('carries a fixed joint as structure, and leaves the pose one angle per joint that moves', () => {
    expect(SO101_TOOL_CHAIN).toHaveLength(SO101_JOINTS.length + 1);
    expect(SO101_TOOL_CHAIN.filter((joint) => joint.type !== 'fixed')).toHaveLength(ZERO_POSE.length);
    const pose = [...scriptedPose(1.3)];
    const walked = framesForChain(SO101_TOOL_CHAIN, pose);
    const gripper = walked.get('gripper_link');
    const tool = walked.get('gripper_frame_link');
    expect(gripper).toBeDefined();
    expect(tool).toBeDefined();
    // The tool frame is the file's own fixed transform off the gripper link, at the file's offset.
    const published = transformPoint(gripper as Float64Array, [-0.0079, -0.000218121, -0.0981274]);
    expect(tool?.[12]).toBeCloseTo(published[0], 12);
    expect(tool?.[13]).toBeCloseTo(published[1], 12);
    expect(tool?.[14]).toBeCloseTo(published[2], 12);
    // And the extra joint moves nothing that moves: the jaw's frame is the one the viewport draws.
    const drawn = linkFrames(pose).get('moving_jaw_so101_v1_link') as Float64Array;
    const jaw = walked.get('moving_jaw_so101_v1_link') as Float64Array;
    for (let entry = 0; entry < 16; entry += 1) {
      expect(jaw[entry]).toBeCloseTo(drawn[entry] as number, 12);
    }
  });
});

describe('the inverse kinematics', () => {
  it('lands a target the forward path can reach, within a millimetre, from three seeds', () => {
    for (const pose of PINNED) {
      const target = toolPoint(pose);
      SEEDS.forEach((seed, index) => {
        const reading = solveIk({ position: target }, SO101_ARM, { seeds: [seed] });
        const where = `seed ${index} for ${target.map((value) => value.toFixed(3)).join(', ')}`;
        expect(reading.refusal, where).toBeNull();
        const solution = reading.solution;
        expect(solution?.reached, where).toBe(true);
        expect(apart(toolPoint(solution?.pose ?? []), target), where).toBeLessThanOrEqual(0.001);
        expect(solution?.pose, where).toEqual(clampPose(solution?.pose ?? []));
        // An interior target is not at a singularity, so the flag separates the two cases.
        expect(solution?.singular, where).toBe(false);
      });
    }
  });

  it('reaches a target that carries an orientation, and never claims a reach it did not make', () => {
    const pose = [0.1, -0.2, 0.3, -0.4, 0.5, 0.2];
    const jaw = framesForChain(SO101_TOOL_CHAIN, pose).get('moving_jaw_so101_v1_link') as Float64Array;
    const target = { position: toolPoint(pose), rotation: rotationOf(axesOfMatrix(jaw)) };
    // A pose target in six parts is a search over local minima, which is why the solver runs several
    // seeds and answers with the best: that answer has to reach, in both parts.
    const best = solveIk(target, SO101_ARM);
    expect(best.refusal).toBeNull();
    expect(best.solution?.reached).toBe(true);
    expect(best.solution?.error).toBeLessThanOrEqual(0.001);
    expect(best.solution?.rotationError).toBeLessThanOrEqual(0.02);
    // And whichever single seed is asked with, the answer is either inside both tolerances or an
    // honest refusal: a solve that cannot reach must never come back wearing a reached flag.
    for (const seed of SEEDS) {
      const one = solveIk(target, SO101_ARM, { seeds: [seed] });
      expect(one.solution?.reached === (one.refusal === null)).toBe(true);
      if (one.refusal === null) {
        expect(one.solution?.error).toBeLessThanOrEqual(0.001);
        expect(one.solution?.rotationError).toBeLessThanOrEqual(0.02);
      } else {
        expect(one.closest).toBeGreaterThan(0.001);
      }
    }
  });

  it('refuses a target past the reach, naming the closest distance any seed got', () => {
    const target: [number, number, number] = [SO101_ARM.reach + 0.12, 0, 0.05];
    const reading = solveIk({ position: target }, SO101_ARM);
    expect(reading.solution?.reached).toBe(false);
    expect(reading.refusal).not.toBeNull();
    // The refusal prints the number it computed, in millimetres, so the two cannot drift apart.
    expect(reading.refusal).toContain(`${(reading.closest * 1000).toFixed(1)} mm`);
    // An achieved distance is never smaller than the gap to the sphere the arm cannot leave.
    expect(reading.closest).toBeGreaterThanOrEqual(Math.hypot(...target) - SO101_ARM.reach - 1e-6);
  });

  it('solves through a near-singular Jacobian and flags the pose it lands on', () => {
    const stretched = stretchedPose(SO101_ARM);
    const tip = toolPoint(stretched.pose);
    const away = Math.hypot(...tip);
    const inside = (stretched.reach - 0.0008) / away;
    const target: [number, number, number] = [tip[0] * inside, tip[1] * inside, tip[2] * inside];
    const reading = solveIk({ position: target }, SO101_ARM);
    expect(reading.refusal).toBeNull();
    expect(reading.solution?.reached).toBe(true);
    expect(reading.solution?.error).toBeLessThanOrEqual(0.001);
    expect(reading.solution?.singular).toBe(true);
    expect(reading.solution?.manipulability ?? 1).toBeLessThan(SO101_ARM.singular ?? 0.005);
    // A damped step is a finite step: a singular Jacobian inverted plainly would not leave numbers.
    expect(reading.solution?.pose.every((angle) => Number.isFinite(angle))).toBe(true);
    expect(reading.solution?.damping ?? 0).toBeGreaterThanOrEqual(1e-4);
  });

  it('answers the same question twice with the same pose', () => {
    const target = toolPoint([0.1, -0.2, 0.3, -0.4, 0.5, 0.2]);
    const first = solveIk({ position: target }, SO101_ARM);
    const second = solveIk({ position: target }, SO101_ARM);
    expect(second.solution?.pose).toEqual(first.solution?.pose);
    expect(second.closest).toBe(first.closest);
  });

  it('refuses an orientation target when the forward path reports no tool frame', () => {
    const bare: IkModel = {
      joints: SO101_ARM.joints,
      forward: (pose) => ({ tool: SO101_ARM.forward(pose).tool }),
    };
    const reading = solveIk({ position: [0.2, 0, 0.1], rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1] }, bare);
    expect(reading.solution).toBeNull();
    expect(reading.refusal).toContain('no tool frame');
  });
});
