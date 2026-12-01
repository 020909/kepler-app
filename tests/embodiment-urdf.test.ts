// @vitest-environment node
/**
 * The URDF reader after K1.16 and K1.17.
 *
 * A floating base, a mimic joint and a loop are the three things a URDF can say that a fixed-base
 * serial chain cannot hold. The fixture says all three at once: the base floats, the second finger
 * follows the first, and one link is the child of two joints. Each must survive or be reported by
 * name, never dropped.
 */
import { describe, expect, it } from 'vitest';
import { parseUrdf } from '../src/shared/embodiment/urdf-parse.ts';
import { embodimentFromUrdf } from '../src/shared/embodiment/from-urdf.ts';

const SOURCE = `
<robot name="floating-test">
  <link name="world"/>
  <link name="base"/>
  <link name="arm"/>
  <link name="finger1"/>
  <link name="finger2"/>
  <link name="closing"/>
  <joint name="base_joint" type="floating"><parent link="world"/><child link="base"/></joint>
  <joint name="shoulder" type="revolute"><parent link="base"/><child link="arm"/><axis xyz="0 0 1"/><limit lower="-1" upper="1"/></joint>
  <joint name="finger1_joint" type="prismatic"><parent link="arm"/><child link="finger1"/><axis xyz="0 0 1"/><limit lower="0" upper="0.05"/></joint>
  <joint name="finger2_joint" type="prismatic"><parent link="arm"/><child link="finger2"/><axis xyz="0 0 1"/><limit lower="0" upper="0.05"/><mimic joint="finger1_joint" multiplier="-1" offset="0.05"/></joint>
  <joint name="loop_a" type="fixed"><parent link="base"/><child link="closing"/></joint>
  <joint name="loop_b" type="revolute"><parent link="arm"/><child link="closing"/><axis xyz="1 0 0"/><limit lower="-1" upper="1"/></joint>
</robot>`;

describe('a URDF that is not a fixed-base serial chain', () => {
  const model = parseUrdf(SOURCE);
  const embodiment = embodimentFromUrdf({ source: 'floating-test.urdf', model });

  it('takes the floating joint as the root and keeps it as a floating joint', () => {
    expect(embodiment.rootFrame).toBe('base');
    const base = embodiment.joints.find((joint) => joint.name === 'base_joint');
    expect(base?.kind).toBe('floating');
    expect(base?.axis).toBeNull();
    expect(embodiment.links.find((link) => link.name === 'base')?.role).toBe('dynamic');
  });

  it('carries the mimic relation rather than flattening the joint', () => {
    const mimic = embodiment.joints.find((joint) => joint.name === 'finger2_joint');
    expect(mimic?.kind).toBe('mimic');
    expect(mimic?.mimic).toEqual({ joint: 'finger1_joint', multiplier: -1, offset: 0.05 });
    expect(mimic?.passive).toBe(true);
  });

  it('reports the link with two parents as a closed chain, naming both joints', () => {
    const loop = embodiment.unsupported.find((entry) => entry.feature === 'closed chain');
    expect(loop?.reason).toContain('closing');
    expect(loop?.reason).toContain('loop_a');
    expect(loop?.reason).toContain('loop_b');
  });

  it('still says simulation needs a backend and deployment is not in this build', () => {
    expect(embodiment.capabilities.find((entry) => entry.operation === 'simulate')?.capability.state).toBe('needs');
    expect(embodiment.capabilities.find((entry) => entry.operation === 'deploy')?.capability.state).toBe('unsupported');
  });
});
