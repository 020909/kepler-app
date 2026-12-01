/**
 * The kinematic subset of a URDF, shared rather than owned by the viewport.
 *
 * The parser still lives in the renderer because it is a viewport reader, but the shape it returns
 * is a contract main also needs: after A3, `src/main/` reads the SO-101 table without importing a
 * renderer module. Moving only the types keeps the parser where it is used and takes the coupling
 * out of the data.
 */

/** A URDF origin: translation in metres and fixed-axis roll-pitch-yaw in radians. */
export interface UrdfOrigin {
  /** Translation in metres. */
  readonly xyz: readonly [number, number, number];
  /** Fixed-axis roll, pitch and yaw in radians. */
  readonly rpy: readonly [number, number, number];
}

/** The joint types this reader understands. */
export type UrdfJointType = 'revolute' | 'continuous' | 'prismatic' | 'fixed' | 'floating' | 'planar';

/** One joint as a URDF file declares it. */
export interface UrdfJoint {
  /** The joint's name. */
  readonly name: string;
  /** The joint's motion type. */
  readonly type: UrdfJointType;
  /** The parent link's name. */
  readonly parent: string;
  /** The child link's name. */
  readonly child: string;
  /** The joint origin in the parent frame. */
  readonly origin: UrdfOrigin;
  /** The motion axis in the parent frame. */
  readonly axis: readonly [number, number, number];
  /** The position range, or null for a fixed joint. */
  readonly limit: { readonly lower: number; readonly upper: number } | null;
  /** The joint this one follows, when the file declares a mimic. */
  readonly mimic?: { readonly joint: string; readonly multiplier: number; readonly offset: number };
  /** The one-based line the joint's opening tag begins at, when a parser recorded one. */
  readonly line?: number;
}

/** A parsed URDF model: its name and every joint it declares. */
export interface UrdfModel {
  /** The robot name from the file. */
  readonly name: string;
  /** Every joint, in file order. */
  readonly joints: readonly UrdfJoint[];
}