// @vitest-environment node
/**
 * The MJCF reader, on a model written to be awkward.
 *
 * The fixture is not a Menagerie file: it puts a default class, a degree compiler, a welded body,
 * a ball joint, a free joint, a mesh and both actuator kinds in one tree, because each of those is
 * a place where a translator that guessed would produce a plausible wrong robot. The counts are
 * hand-read from the fixture above each assertion.
 */
import { describe, expect, it } from 'vitest';
import { geometryBounds, linkBounds, parseMjcf } from '../src/shared/embodiment/from-mjcf.ts';

const SOURCE = `
<mujoco model="probe-bot">
  <compiler angle="degree" meshdir="assets"/>
  <default class="main">
    <joint damping="0.1" armature="0.01"/>
  </default>
  <worldbody>
    <body name="base" pos="0 0 0.2">
      <joint name="shoulder" type="hinge" axis="0 0 1" range="-90 90"/>
      <geom name="base_box" type="box" size="0.05 0.1 0.15"/>
      <inertial pos="0 0 0.05" mass="1.2" diaginertia="0.01 0.02 0.03"/>
      <body name="arm" pos="0 0 0.1">
        <joint name="slide" type="slide" axis="0 0 1" range="-0.1 0.1"/>
        <geom name="arm_mesh" type="mesh" file="arm.stl"/>
        <body name="wrist">
          <joint name="balljoint" type="ball"/>
          <geom name="wrist_ball" type="sphere" size="0.02"/>
        </body>
      </body>
    </body>
    <body name="drone">
      <freejoint/>
      <geom name="body" type="box" size="0.1 0.1 0.02"/>
    </body>
  </worldbody>
  <actuator>
    <motor joint="shoulder" ctrlrange="-1 1"/>
    <position joint="slide" kp="10" ctrlrange="-0.1 0.1"/>
  </actuator>
  <sensor>
    <gyro name="gyro" site="imu"/>
  </sensor>
</mujoco>`;

describe('parseMjcf reads a model without loading it', () => {
  const { embodiment, unsupported } = parseMjcf({ file: 'probe-bot.xml', text: SOURCE, kind: 'arm' });

  it('keeps the tree: world, base, arm, wrist and drone', () => {
    expect(embodiment.links.map((link) => link.name)).toEqual(['world', 'base', 'arm', 'wrist', 'drone']);
    expect(embodiment.rootFrame).toBe('world');
  });

  it('reads the moving joints and reports the ball joint it cannot model', () => {
    expect(embodiment.joints.map((joint) => [joint.name, joint.kind])).toEqual([
      ['shoulder', 'revolute'],
      ['slide', 'prismatic'],
      ['drone_free', 'floating'],
    ]);
    expect(unsupported.map((entry) => entry.feature)).toContain('ball joint');
    expect(unsupported.find((entry) => entry.feature === 'ball joint')?.provenance.line).toBe(16);
  });

  it('converts the compiler unit and the default class', () => {
    const shoulder = embodiment.joints[0];
    expect(shoulder?.limits?.lower).toBeCloseTo(-Math.PI / 2, 9);
    expect(shoulder?.limits?.upper).toBeCloseTo(Math.PI / 2, 9);
    expect(shoulder?.dynamics?.damping).toBe(0.1);
    expect(shoulder?.dynamics?.armature).toBe(0.01);
    expect(embodiment.conventions[0]?.angleUnit).toBe('deg');
    expect(embodiment.conventions[0]?.quaternionOrder).toBe('wxyz');
  });

  it('turns MJCF half-extents into the contract full extents and keeps the mesh path', () => {
    const base = embodiment.links.find((link) => link.name === 'base');
    const box = base?.collisions[0]?.geometry;
    expect(box?.kind).toBe('box');
    if (box?.kind === 'box') expect(box.size).toEqual([0.1, 0.2, 0.3]);
    const arm = embodiment.links.find((link) => link.name === 'arm');
    const mesh = arm?.collisions[0]?.geometry;
    expect(mesh?.kind).toBe('mesh');
    if (mesh?.kind === 'mesh') expect(mesh.file).toBe('assets/arm.stl');
  });

  it('reads mass and inertia, and marks the actuated joints not passive', () => {
    const base = embodiment.links.find((link) => link.name === 'base');
    expect(base?.inertial?.mass).toBe(1.2);
    const shoulder = embodiment.joints.find((joint) => joint.name === 'shoulder');
    const slide = embodiment.joints.find((joint) => joint.name === 'slide');
    expect(shoulder?.passive).toBe(false);
    expect(slide?.passive).toBe(false);
    expect(embodiment.joints.find((joint) => joint.kind === 'floating')?.passive).toBe(true);
  });

  it('maps actuators and sensors into the action and observation spaces', () => {
    expect(embodiment.actionSpace.channels.map((channel) => [channel.kind, channel.unit, channel.joint])).toEqual([
      ['joint-torque', 'N*m', 'shoulder'],
      ['joint-position', 'm', 'slide'],
    ]);
    expect(embodiment.actionSpace.channels[0]?.bounds).toEqual({ low: -1, high: 1 });
    expect(embodiment.sensors.map((sensor) => [sensor.name, sensor.kind])).toEqual([['gyro', 'imu']]);
  });


  it('refuses a model over the byte bound and keeps a site motor as a channel', () => {
    expect(() => parseMjcf({ file: 'heavy.xml', text: SOURCE, maxBytes: 64 })).toThrow(/MODEL_TOO_LARGE/);
    const prop = parseMjcf({
      file: 'drone.xml',
      text: '<mujoco model="d"><worldbody><body name="d"><freejoint/><geom type="box" size="0.1 0.1 0.02"/></body></worldbody><actuator><motor site="prop1" ctrlrange="0 1"/></actuator></mujoco>',
    });
    expect(prop.embodiment.actionSpace.channels).toEqual([
      { name: 'prop1_motor', kind: 'other', index: 0, joint: null, unit: 'unitless', bounds: { low: 0, high: 1 } },
    ]);
  });
  it('expands an include through the reader it is given, bounded', () => {
    const withInclude = parseMjcf({
      file: 'main.xml',
      text: '<mujoco model="inc"><worldbody><include file="part.xml"/></worldbody></mujoco>',
      readInclude: () => '<mujoco><worldbody><body name="included"><geom type="sphere" size="0.1"/></body></worldbody></mujoco>',
    });
    expect(withInclude.embodiment.links.map((link) => link.name)).toContain('included');
  });


  it('applies childclass to the body children and names a sensor by objname', () => {
    const model = parseMjcf({
      file: 'defaults.xml',
      text: '<mujoco model="defaults"><default class="vis"><geom contype="0" conaffinity="0"/></default><worldbody><body name="b" childclass="vis"><joint name="j" type="hinge"/><geom name="g" type="box" size="0.01 0.01 0.01"/></body></worldbody><sensor><framepos name="tip" objtype="body" objname="b"/></sensor></mujoco>',
    });
    const body = model.embodiment.links.find((link) => link.name === 'b');
    expect(body?.visuals).toHaveLength(1);
    expect(body?.collisions).toHaveLength(0);
    expect(model.embodiment.sensors.find((sensor) => sensor.name === 'tip')?.frame).toBe('b');
  });

  it('refuses malformed XML by line, not by producing half a robot', () => {
    expect(() => parseMjcf({ file: 'bad.xml', text: '<mujoco><worldbody><body name="a"></worldbody></mujoco>' })).toThrow(/closes/);
    expect(() => parseMjcf({ file: 'bad.xml', text: '<mujoco><worldbody><body name="a">' })).toThrow(/never closed/);
    expect(() => parseMjcf({ file: 'bad.xml', text: '<mujoco><worldbody></mujoco></worldbody>' })).toThrow(/closes/);
    expect(() => parseMjcf({ file: 'bad.xml', text: '<mujoco><compiler/></mujoco>' })).toThrow(/no <worldbody>/);
  });
  it('refuses a file that is not MJCF rather than returning an empty robot', () => {
    expect(() => parseMjcf({ file: 'x.xml', text: '<robot/>' })).toThrow(/no <mujoco>/);
  });
});

describe('geometryBounds', () => {
  it('measures a box from its full extents and refuses a mesh', () => {
    expect(geometryBounds({ kind: 'box', size: [0.1, 0.2, 0.3] })).toEqual({ min: [-0.05, -0.1, -0.15], max: [0.05, 0.1, 0.15] });
    expect(geometryBounds({ kind: 'mesh', file: 'a.stl', scale: [1, 1, 1] })).toBeNull();
    const link = { name: 'l', role: 'dynamic' as const, inertial: null, visuals: [], collisions: [{ name: 'b', geometry: { kind: 'box' as const, size: [0.2, 0.4, 0.6] as const }, provenance: { source: 'parsed' as const, file: 'x', line: 1 } }], provenance: { source: 'parsed' as const, file: 'x', line: 1 } };
    expect(linkBounds(link)).toEqual({ min: [-0.1, -0.2, -0.3], max: [0.1, 0.2, 0.3] });
  });
});