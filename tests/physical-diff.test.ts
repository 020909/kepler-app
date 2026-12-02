// @vitest-environment node
/**
 * The physical side of a patch: the link, the joint, the inertia and the frame, each with its line.
 *
 * Two changes are planted in one model text — a mass and a joint limit — and the diff must report
 * both, name the lines they came from, and leave the outline the 3D view draws only over the link
 * whose geometry actually moved. A change to a comment changes nothing physical and must say so.
 */
import { describe, expect, it } from 'vitest';
import { physicalDiff } from '../src/main/code/physical-diff.ts';

const MODEL = `<mujoco model="arm">
  <compiler angle="degree"/>
  <worldbody>
    <body name="base" pos="0 0 0">
      <inertial pos="0 0 0" mass="1.0" diaginertia="0.01 0.01 0.01"/>
      <geom name="base_geom" type="box" size="0.05 0.05 0.05"/>
      <body name="link1" pos="0 0 0.1">
        <joint name="j1" type="hinge" axis="0 0 1" range="-180 180" damping="0.1"/>
        <inertial pos="0 0 0.05" mass="0.5" diaginertia="0.002 0.002 0.001"/>
        <geom name="l1_geom" type="capsule" size="0.02" fromto="0 0 0 0 0 0.1"/>
      </body>
    </body>
  </worldbody>
</mujoco>
`;

const CHANGED = MODEL.replace('mass="0.5"', 'mass="0.7"').replace('range="-180 180"', 'range="-170 170"');

describe('the physical diff', () => {
  it('names the mass, the limit and their lines beside the source diff', () => {
    const result = physicalDiff({ file: 'models/arm.xml', before: MODEL, after: CHANGED });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const fields = result.diff.changes.map((change) => `${change.subject}:${change.name}:${change.field}`);
    expect(fields).toContain('inertia:link1:inertial.mass');
    expect(fields).toContain('joint:j1:limits.lower');

    const mass = result.diff.changes.find((change) => change.field === 'inertial.mass');
    expect(mass?.before).toBe('0.5');
    expect(mass?.after).toBe('0.7');
    expect(mass?.line).toBeGreaterThan(0);
    expect(mass?.sentence).toContain('0.5 → 0.7');
    expect(result.diff.source.additions).toBe(2);
    expect(result.diff.source.deletions).toBe(2);
    expect(result.diff.sentence).toContain('physical change');
  });

  it('draws the old outline only for the link whose geometry moved', () => {
    const moved = physicalDiff({ file: 'models/arm.xml', before: MODEL, after: MODEL.replace('size="0.02" fromto="0 0 0 0 0 0.1"', 'size="0.03" fromto="0 0 0 0 0 0.1"') });
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.diff.outlines.before.map((outline) => outline.link)).toEqual(['link1']);
    expect(moved.diff.outlines.after.map((outline) => outline.link)).toEqual(['link1']);
    expect(moved.diff.outlines.before[0]?.max).not.toEqual(moved.diff.outlines.after[0]?.max);
    expect(moved.diff.changes.some((change) => change.subject === 'frame')).toBe(true);
  });

  it('reports no physical change for a comment, and refuses a text that will not parse', () => {
    const commented = physicalDiff({ file: 'models/arm.xml', before: MODEL, after: MODEL.replace('<mujoco model="arm">', '<mujoco model="arm">\n  <!-- a note -->') });
    expect(commented.ok).toBe(true);
    if (!commented.ok) return;
    expect(commented.diff.changes).toEqual([]);
    expect(commented.diff.sentence).toContain('reads the same physically');

    const broken = physicalDiff({ file: 'models/arm.xml', before: MODEL, after: MODEL.replace('</mujoco>', '') });
    expect(broken.ok).toBe(false);
    if (broken.ok) return;
    expect(broken.sentence).toContain('does not parse');
  });

  it('lists the convention a unit fix depends on', () => {
    const result = physicalDiff({
      file: 'models/arm.xml',
      before: MODEL,
      after: MODEL,
      overlay: { target: 'models/arm.xml', overrides: { joints: { j1: { angle_unit: 'deg' } } } },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.diff.assumptions.join(' ')).toContain('degrees');
    expect(result.diff.assumptions.join(' ')).toContain('j1');
  });
});
