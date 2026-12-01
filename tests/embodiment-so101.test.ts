// @vitest-environment node
/**
 * The SO-101 as the shared embodiment, and the renderer's thin re-export.
 *
 * A2 moves the data, not a copy of it: the renderer's exports must be the same objects main will
 * read, and the shared contract must describe the tree the URDF actually declares — seven joints,
 * the fixed tool frame included, and six movable joints with their published limits.
 */
import { describe, expect, it } from 'vitest';
import {
  SO101_EMBODIMENT,
  SO101_GRASP,
  SO101_JOINTS,
  SO101_PROXIES,
  SO101_TOOL_CHAIN,
} from '../src/shared/embodiment/so101.ts';
import {
  SO101_EMBODIMENT as VIA_RENDERER,
  SO101_JOINTS as RENDERER_JOINTS,
} from '../src/renderer/src/stations/spatial/so101.ts';

describe('the SO-101 embodiment', () => {
  it('keeps the renderer path as a re-export of the same objects', () => {
    expect(VIA_RENDERER).toBe(SO101_EMBODIMENT);
    expect(RENDERER_JOINTS).toBe(SO101_JOINTS);
  });

  it('describes the whole tree the URDF declares, fixed tool frame included', () => {
    expect(SO101_EMBODIMENT.schema).toBe('kepler.embodiment.v1');
    expect(SO101_EMBODIMENT.kind).toBe('arm');
    expect(SO101_EMBODIMENT.rootFrame).toBe('base_link');
    expect(SO101_EMBODIMENT.joints).toHaveLength(SO101_TOOL_CHAIN.length);
    expect(SO101_EMBODIMENT.joints).toHaveLength(7);
    expect(SO101_EMBODIMENT.joints.at(-1)?.name).toBe('gripper_frame_joint');
    expect(SO101_EMBODIMENT.joints.at(-1)?.kind).toBe('fixed');
    expect(SO101_EMBODIMENT.joints.at(-1)?.axis).toBeNull();
    expect(SO101_EMBODIMENT.links).toHaveLength(8);
    expect(SO101_EMBODIMENT.links.find((link) => link.name === 'base_link')?.role).toBe('fixed');
    expect(SO101_EMBODIMENT.links.find((link) => link.name === 'gripper_frame_link')?.role).toBe('frame');
    expect(SO101_EMBODIMENT.links.find((link) => link.name === 'shoulder_link')?.role).toBe('dynamic');
  });

  it('carries every published joint limit into the action space, in radians', () => {
    const channels = SO101_EMBODIMENT.actionSpace.channels;
    expect(channels).toHaveLength(6);
    channels.forEach((channel, index) => {
      expect(channel.joint).toBe(SO101_JOINTS[index]?.name);
      expect(channel.unit).toBe('rad');
      expect(channel.bounds?.low).toBeCloseTo(SO101_JOINTS[index]!.limit!.lower, 9);
      expect(channel.bounds?.high).toBeCloseTo(SO101_JOINTS[index]!.limit!.upper, 9);
    });
    expect(SO101_EMBODIMENT.actionSpace.controlHz).toBeNull();
    expect(SO101_EMBODIMENT.observation.channels[0]?.shape).toEqual([6]);
  });

  it('puts the parallel jaw at the fixed tool frame with the declared opening', () => {
    const tool = SO101_EMBODIMENT.tools[0];
    expect(SO101_EMBODIMENT.tools).toHaveLength(1);
    expect(tool?.frame).toBe('gripper_frame_link');
    expect(tool?.link).toBe('moving_jaw_so101_v1_link');
    expect(tool?.kind).toBe('parallel-jaw');
    expect(tool?.joints).toEqual(['gripper']);
    expect(tool?.opening?.max).toBe(SO101_GRASP.opening);
    expect(SO101_PROXIES).toHaveLength(7);
  });

  it('converts every published rpy origin into a unit quaternion, not an untagged tuple', () => {
    for (const joint of SO101_EMBODIMENT.joints) {
      const { x, y, z, w } = joint.origin.rotation;
      expect(Math.hypot(x, y, z, w)).toBeCloseTo(1, 12);
    }
  });

  it('says what it cannot answer instead of claiming a simulator, a rig or a deployment', () => {
    expect(SO101_EMBODIMENT.provenance.source).toBe('builtin');
    expect(SO101_EMBODIMENT.unsupported[0]?.feature).toContain('geometry');
    expect(SO101_EMBODIMENT.capabilities.find((entry) => entry.operation === 'deploy')?.capability.state).toBe(
      'unsupported',
    );
    expect(SO101_EMBODIMENT.capabilities.find((entry) => entry.operation === 'simulate')?.capability.state).toBe(
      'needs',
    );
  });
});
