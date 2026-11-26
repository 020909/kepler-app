import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { movableChain, parseUrdf } from '../src/renderer/src/stations/spatial/urdf.ts';
import { SO101_JOINTS, SO101_PROXIES, SO101_SOURCE, scriptedPose } from '../src/renderer/src/stations/spatial/so101.ts';
import { clampPose } from '../src/renderer/src/stations/spatial/kinematics.ts';

const URDF = 'fixtures/so101/so101_new_calib.urdf';

/**
 * The table the viewport ships is the model the arm's makers publish. These tests
 * parse the fixture itself and compare, because a kinematic table hand-copied
 * once and edited twice looks exactly like a real one in a viewport, and the arm
 * that moves a few centimetres wrong is not obviously wrong.
 */
describe('the SO-101 model', () => {
  it('reads the real file, with its seven joints and six of them movable', async () => {
    const model = parseUrdf(await readFile(URDF, 'utf8'));
    expect(model.name).toBe(SO101_SOURCE.model);
    expect(model.joints).toHaveLength(7);
    expect(movableChain(model)).toHaveLength(6);
  });

  it('ships a table that agrees with the file joint for joint', async () => {
    const chain = movableChain(parseUrdf(await readFile(URDF, 'utf8')));
    expect(SO101_JOINTS.map((joint) => joint.name)).toEqual(chain.map((joint) => joint.name));
    chain.forEach((published, index) => {
      const shipped = SO101_JOINTS[index]!;
      expect(shipped.type).toBe(published.type);
      expect(shipped.parent).toBe(published.parent);
      expect(shipped.child).toBe(published.child);
      expect(shipped.axis).toEqual(published.axis);
      published.origin.xyz.forEach((value, axis) => {
        expect(shipped.origin.xyz[axis]).toBeCloseTo(value, 6);
      });
      published.origin.rpy.forEach((value, axis) => {
        expect(shipped.origin.rpy[axis]).toBeCloseTo(value, 6);
      });
      expect(shipped.limit?.lower).toBeCloseTo(published.limit!.lower, 6);
      expect(shipped.limit?.upper).toBeCloseTo(published.limit!.upper, 6);
    });
  });

  it('draws the arm along the joints the file declares, so the proxy cannot drift from it', async () => {
    const model = parseUrdf(await readFile(URDF, 'utf8'));
    // Six of the seven proxies end at the published origin of a joint their link
    // hangs from, fixed joints included: the gripper's body ends at the tool frame,
    // which the file declares as `gripper_frame_joint`. The jaw ends at a length
    // this build chose, and `so101.ts` says so.
    for (const proxy of SO101_PROXIES.slice(0, 6)) {
      const children = model.joints.filter((joint) => joint.parent === proxy.link);
      expect(children.length).toBeGreaterThan(0);
      const matched = children.some((joint) =>
        joint.origin.xyz.every((value, axis) => Math.abs(value - proxy.tip[axis]!) < 1e-6),
      );
      expect(matched).toBe(true);
    }
    expect(SO101_PROXIES[6]!.link).toBe('moving_jaw_so101_v1_link');
  });

  it('ships the licence the model comes under', async () => {
    const licence = await readFile('fixtures/so101/LICENSE', 'utf8');
    expect(licence).toContain('Apache License');
    expect(licence).toContain('Version 2.0');
  });
});

describe('the scripted pose', () => {
  it('stays inside every limit the file publishes', () => {
    for (let step = 0; step < 600; step += 1) {
      const pose = scriptedPose(step * 0.05);
      pose.forEach((angle, index) => {
        const limit = SO101_JOINTS[index]!.limit!;
        expect(angle).toBeGreaterThanOrEqual(limit.lower);
        expect(angle).toBeLessThanOrEqual(limit.upper);
      });
      expect(clampPose(pose)).toEqual([...pose]);
    }
  });

  it('moves, because a pose that does not move is a photograph', () => {
    const first = scriptedPose(0.4);
    const later = scriptedPose(2.1);
    expect(first).not.toEqual(later);
  });
});
