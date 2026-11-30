import type { UrdfJoint } from './urdf';

/**
 * The arm this build draws: the SO-101, from the model the arm's own makers
 * publish, read rather than retyped.
 *
 * `fixtures/so101/so101_new_calib.urdf` is the file, copied byte for byte. The
 * table below is what `parseUrdf` made of it, and `tests/so101-urdf.test.ts`
 * parses the fixture again and fails if the two disagree, so the shipped table
 * cannot quietly drift from the model it claims to be. Nothing here is invented:
 * every origin, axis and limit is the file's. What *is* this build's own is the
 * capsule proxy in `SO101_PROXIES`, because the URDF's collision geometry is
 * STL meshes and a sweep needs a surface it can intersect in microseconds. The
 * viewport says so in words.
 */
export const SO101_SOURCE = {
  model: 'so101_new_calib',
  robot: 'SO-101 follower arm, TheRobotStudio / Hugging Face',
  repository: 'https://github.com/TheRobotStudio/SO-ARM100',
  commit: '141aea7bcac2744d92998e30268c413202a56f96',
  path: 'Simulation/SO101/so101_new_calib.urdf',
  licence: 'Apache-2.0',
  fixture: 'fixtures/so101/so101_new_calib.urdf',
  // The lengths are metres and the frame is the URDF's own: +z up, base at the origin.
  units: 'metres, +z up',
} as const;

/** Every joint the file declares that moves, root first, exactly as published. */
export const SO101_JOINTS: readonly UrdfJoint[] = [
  {
    name: 'shoulder_pan',
    type: 'revolute',
    parent: 'base_link',
    child: 'shoulder_link',
    origin: { xyz: [0.0388353, -8.97657e-9, 0.0624], rpy: [3.14159, 4.18253e-17, -3.14159] },
    axis: [0, 0, 1],
    limit: { lower: -1.91986, upper: 1.91986 },
  },
  {
    name: 'shoulder_lift',
    type: 'revolute',
    parent: 'shoulder_link',
    child: 'upper_arm_link',
    origin: { xyz: [-0.0303992, -0.0182778, -0.0542], rpy: [-1.5708, -1.5708, 0] },
    axis: [0, 0, 1],
    limit: { lower: -1.74533, upper: 1.74533 },
  },
  {
    name: 'elbow_flex',
    type: 'revolute',
    parent: 'upper_arm_link',
    child: 'lower_arm_link',
    origin: { xyz: [-0.11257, -0.028, 1.73763e-16], rpy: [-3.63608e-16, 8.74301e-16, 1.5708] },
    axis: [0, 0, 1],
    limit: { lower: -1.69, upper: 1.69 },
  },
  {
    name: 'wrist_flex',
    type: 'revolute',
    parent: 'lower_arm_link',
    child: 'wrist_link',
    origin: { xyz: [-0.1349, 0.0052, 3.62355e-17], rpy: [4.02456e-15, 8.67362e-16, -1.5708] },
    axis: [0, 0, 1],
    limit: { lower: -1.65806, upper: 1.65806 },
  },
  {
    name: 'wrist_roll',
    type: 'revolute',
    parent: 'wrist_link',
    child: 'gripper_link',
    origin: { xyz: [5.55112e-17, -0.0611, 0.0181], rpy: [1.5708, 0.0486795, 3.14159] },
    axis: [0, 0, 1],
    limit: { lower: -2.74385, upper: 2.84121 },
  },
  {
    name: 'gripper',
    type: 'revolute',
    parent: 'gripper_link',
    child: 'moving_jaw_so101_v1_link',
    origin: { xyz: [0.0202, 0.0188, -0.0234], rpy: [1.5708, -5.24284e-8, -1.41553e-15] },
    axis: [0, 0, 1],
    limit: { lower: -0.174533, upper: 1.74533 },
  },
];

/** The joint names in chain order, which is the order a pose is written in. */
export const SO101_CHAIN = SO101_JOINTS.map((joint) => joint.name) as readonly string[];

/**
 * The chain the file declares, one fixed joint and all.
 *
 * A pose is written against `SO101_JOINTS`, which is only the joints that move. The file also
 * declares `gripper_frame_joint`, a fixed joint whose child is the tool frame a grasp is expressed
 * in; it carries structure rather than a degree of freedom. A chain driver that walks a tree has to
 * see it to be walking the tree, and `tests/so101-urdf.test.ts` parses the fixture again and fails
 * if this entry disagrees with the file.
 */
export const SO101_TOOL_CHAIN: readonly UrdfJoint[] = [
  ...SO101_JOINTS,
  {
    name: 'gripper_frame_joint',
    type: 'fixed',
    parent: 'gripper_link',
    child: 'gripper_frame_link',
    origin: { xyz: [-0.0079, -0.000218121, -0.0981274], rpy: [0, 3.14159, 0] },
    axis: [0, 0, 0],
    limit: null,
  },
];

/**
 * How wide a grasp this gripper can take, which is the number every refusal leads with.
 *
 * The file publishes the jaw joint's travel and the pivots its jaws turn about, but the jaw
 * *surfaces* are STL meshes, and a mesh is not a gap. So the gap is declared here rather than
 * derived, and every sentence that refuses a grasp prints this one constant: a person who measures
 * their own gripper has one line to correct, and `tests/reachability.test.ts` asserts the sentence
 * prints what this says, so the two cannot drift.
 */
export const SO101_GRASP = {
  /** Full open, metres between the jaw faces. */
  opening: 0.05,
  /** Room a grasp needs inside the opening, metres: a grasp flush against both jaws slips. */
  clearance: 0.005,
} as const;

export interface LinkProxy {
  /** The link whose frame the tip is expressed in. */
  readonly link: string;
  /** The far end of the link's body, in that link's own frame. */
  readonly tip: readonly [number, number, number];
  /** The swept radius of the proxy, metres. */
  readonly radius: number;
}

/**
 * The arm as a sweep sees it: one capsule per link, from the link frame's origin
 * to the joint its child hangs from. Six of the seven tips are a child joint's
 * published origin, so the arm's proportions are the model's; the radius is this
 * build's choice, sized to the part each link carries, and so is the jaw's
 * length, because nothing else is pinned to the end of the gripper in the file.
 */
export const SO101_PROXIES: readonly LinkProxy[] = [
  { link: 'base_link', tip: [0.0388353, -8.97657e-9, 0.0624], radius: 0.030 },
  { link: 'shoulder_link', tip: [-0.0303992, -0.0182778, -0.0542], radius: 0.028 },
  { link: 'upper_arm_link', tip: [-0.11257, -0.028, 1.73763e-16], radius: 0.020 },
  { link: 'lower_arm_link', tip: [-0.1349, 0.0052, 3.62355e-17], radius: 0.017 },
  { link: 'wrist_link', tip: [5.55112e-17, -0.0611, 0.0181], radius: 0.015 },
  { link: 'gripper_link', tip: [-0.0079, -0.000218121, -0.0981274], radius: 0.013 },
  { link: 'moving_jaw_so101_v1_link', tip: [0, 0, 0.045], radius: 0.007 },
];

/** A pose the arm holds: one angle per joint in `SO101_CHAIN`, radians. */
export type Pose = readonly number[];

/** The zero pose: every joint at its published origin, which is a straight arm. */
export const ZERO_POSE: Pose = SO101_JOINTS.map(() => 0);

/**
 * The joint track the viewport plays, and the reason it is written here rather
 * than read from a recording.
 *
 * No dataset on this machine carries an SO-101's joint states: the recordings
 * are ALOHA and LIBERO camera data, and a rig record for this arm has never been
 * written. So the pose at the playhead is a *scripted* reach — a deterministic
 * function of the episode's own clock, inside the limits the URDF declares — and
 * the viewport labels it as scripted. A pose invented here and presented as
 * measured would be the failure this surface exists to avoid.
 */
export function scriptedPose(seconds: number): Pose {
  const t = Number.isFinite(seconds) ? seconds : 0;
  const cycle = 6;
  const phase = ((t % cycle) / cycle) * Math.PI * 2;
  const reach = (Math.sin(phase) + 1) / 2;
  const sweep = (Math.sin(phase * 2 + 0.7) + 1) / 2;
  return [
    -0.55 + 0.9 * sweep,
    -0.45 + 0.55 * reach,
    0.35 + 0.75 * reach,
    -0.30 + 0.5 * (1 - reach),
    0.25 * sweep - 0.1,
    0.15 + 0.55 * reach,
  ];
}
