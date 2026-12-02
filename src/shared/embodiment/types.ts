/**
 * The embodiment contract.
 *
 * An embodiment is one machine as every adapter sees it: a tree of links and joints, the tools and
 * sensors attached to that tree, the action and observation tensors a policy speaks, and the
 * conventions each source or stream was written in. The types are deliberately not the SO-101:
 * arms, humanoids, mobile bases, drones and vehicles all have to fit, and a field that cannot be
 * parsed is reported through `unsupported` rather than dropped.
 *
 * Inside these types every quantity is canonical: metres, radians, seconds, a right-handed frame
 * and a quaternion whose four components are named. A source that says degrees, a left-handed
 * frame or an `xyzw` tuple declares that in a `Convention`, and the parser converts at the
 * boundary. A `Transform` is therefore never ambiguous, and a four-tuple cannot stand in for a
 * quaternion by accident.
 *
 * This file is types only. A2 puts the SO-101 behind it; A3 moves the seven main-process imports
 * onto it; the registry in A6 names it. The parser and the renderer keep the same contract so a
 * value does not change meaning when it crosses a process boundary.
 */

/** A point or vector in metres, in the frame the field names. */
export type Vec3 = readonly [number, number, number];

/**
 * A unit quaternion, with named components.
 *
 * The names are the point: a bare four-tuple cannot say whether it is `xyzw` or `wxyz`, and the
 * silent physical lie this contract exists to prevent starts exactly there. The canonical order
 * inside a `Transform` is `xyzw`; a source with another order declares it in a `Convention`.
 */
export interface Quaternion {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

/**
 * A rigid transform from a parent frame to a child frame.
 *
 * Canonical: translation in metres and a unit quaternion in `xyzw` order. The convention of the
 * file it came from is kept on the source or stream, not smuggled into this object, so a transform
 * read from URDF and one read from MJCF mean the same thing once parsed.
 */
export interface Transform {
  /** Parent-to-child translation in metres. */
  readonly translation: Vec3;
  /** Parent-to-child rotation, unit length, `xyzw` order. */
  readonly rotation: Quaternion;
}

/**
 * Where a fact came from.
 *
 * `parsed` is a deterministic read of a source file; `builtin` is a value the embodiment module
 * declares; `overlay` is an explicit user edit in the sidecar; `inferred` is a guess that must be
 * confirmed; `executable-load` is a fact learned by running an approved loader. A parsed or
 * overlay fact names the file and line; an inferred or executable-load fact may not know a line,
 * and says so rather than inventing one.
 */
export type Provenance =
  | {
      /** A deterministic read of a source file. */
      readonly source: 'parsed';
      /** The source file the fact was read from. */
      readonly file: string;
      /** The one-based line the fact was read from. */
      readonly line: number;
    }
  | {
      /** A value the embodiment module declares. */
      readonly source: 'builtin';
      /** The module that declares it. */
      readonly file: string;
      /** The one-based line of the declaration. */
      readonly line: number;
    }
  | {
      /** An explicit person's edit in the sidecar. */
      readonly source: 'overlay';
      /** The sidecar file. */
      readonly file: string;
      /** The one-based line of the override. */
      readonly line: number;
    }
  | {
      /** A guess that needs confirmation. */
      readonly source: 'inferred';
      /** The file that prompted the guess, or null when it came from nothing on disk. */
      readonly file: string | null;
      /** The line that prompted the guess, or null when the file does not pin one. */
      readonly line: number | null;
      /** What the guess is and what would confirm it. */
      readonly note: string;
    }
  | {
      /** A fact learned by running an approved loader. */
      readonly source: 'executable-load';
      /** The file that was loaded, or null when the loader was given no single file. */
      readonly file: string | null;
      /** The line the loader cited, or null when it cited none. */
      readonly line: number | null;
      /** What the loader did and what it returned. */
      readonly note: string;
    };

/** The up axis a source declares. A parser normalises this to the canonical frame. */
export type UpAxis = 'x' | 'y' | 'z' | '-x' | '-y' | '-z';

/** Handedness of a source frame. The contract normalises to right-handed. */
export type Handedness = 'right' | 'left';

/** The order of the four numbers in a source quaternion. */
export type QuaternionOrder = 'xyzw' | 'wxyz';

/** Angle unit a source writes. The contract normalises to radians. */
export type AngleUnit = 'rad' | 'deg';

/** Length unit a source writes. The contract normalises to metres. */
export type LengthUnit = 'm' | 'mm' | 'cm';

/** Time unit a source writes. The contract normalises to seconds. */
export type TimeUnit = 's' | 'ms' | 'us' | 'ns';

/**
 * The camera-frame convention a stream uses, or null for a stream that is not a camera.
 *
 * `ros-rdf` looks down +z with +x right and +y down; `opengl-rub` looks down -z with +y up. A
 * renderer that assumes one for the other produces an image that looks right and is mirrored.
 */
export type CameraFrameConvention = 'ros-rdf' | 'opengl-rub' | null;

/**
 * One declaration of how a source or stream is written.
 *
 * A convention is attached per source and per stream because two cameras in one repository can
 * disagree about handedness, and a joints stream can be radians while a command stream is degrees.
 * `scope` says whether this is the source's default or one stream's own; `stream` is the stream
 * name for the latter and null for the former.
 */
export interface Convention {
  /** Whether the declaration covers the whole source or one stream. */
  readonly scope: 'source' | 'stream';
  /** The stream this applies to, or null when it is the source default. */
  readonly stream: string | null;
  /** The axis the source calls up. */
  readonly upAxis: UpAxis;
  /** The handedness of the source frame. */
  readonly handedness: Handedness;
  /** The order of the four numbers in a source quaternion. */
  readonly quaternionOrder: QuaternionOrder;
  /** The unit a source uses for angles. */
  readonly angleUnit: AngleUnit;
  /** The unit a source uses for lengths. */
  readonly lengthUnit: LengthUnit;
  /** The unit a source uses for time. */
  readonly timeUnit: TimeUnit;
  /** The camera frame convention, or null when the stream is not a camera. */
  readonly cameraFrame: CameraFrameConvention;
  /** Where this declaration was read from. */
  readonly provenance: Provenance;
}

/** What a link is for. A frame link is a named origin with no inertial or geometry. */
export type LinkRole = 'dynamic' | 'fixed' | 'frame';

/** A link's mass properties, in kilograms and kilograms times metres squared. */
export interface Inertial {
  /** Mass in kg. Zero is valid only for a world, fixed or abstract frame, never a free body. */
  readonly mass: number;
  /** Centre of mass in the link frame, in metres. */
  readonly centerOfMass: Vec3;
  /**
   * The 3x3 inertia tensor in kg m^2, rows in the link frame.
   *
   * Symmetric by construction; the physical-invariant checker tests positive definiteness and the
   * triangle inequality. This contract does not pretend a value is physical because it is typed.
   */
  readonly inertia: readonly [Vec3, Vec3, Vec3];
}

/** A piece of geometry a link carries. Mesh scale is per axis; primitive sizes are in metres. */
export type Geometry =
  | { readonly kind: 'mesh'; readonly file: string; readonly scale: Vec3 }
  | { readonly kind: 'box'; readonly size: Vec3 }
  | { readonly kind: 'cylinder'; readonly radius: number; readonly length: number }
  | { readonly kind: 'sphere'; readonly radius: number }
  | { readonly kind: 'capsule'; readonly radius: number; readonly length: number }
  | { readonly kind: 'plane'; readonly normal: Vec3; readonly offset: number };

/** A named visual or collision shape attached to a link. */
export interface LinkShape {
  /** The shape's name in the source, or a stable generated name when the source has none. */
  readonly name: string;
  /** The geometry, in the shape's own frame. */
  readonly geometry: Geometry;
  /**
   * The shape's pose in its link's frame.
   *
   * A URDF `<collision><origin xyz rpy>` and an MJCF `<geom pos quat>` are the same fact, and a
   * shape that dropped it would sit at its link's origin whichever shape the file really wrote.
   * A source that declares no offset is the identity, which is what MJCF means by omitting `pos`
   * and what URDF means by omitting `<origin>`.
   */
  readonly origin: Transform;
  /** Where this shape was read from. */
  readonly provenance: Provenance;
}

/** One rigid body, fixed frame or abstract frame in the tree. */
export interface LinkSpec {
  /** The link's name, unique within the embodiment. */
  readonly name: string;
  /** Whether the link is a free body, a fixed part or a named frame. */
  readonly role: LinkRole;
  /** Mass properties, or null for a fixed or frame link that has none. */
  readonly inertial: Inertial | null;
  /** Shapes drawn for a person, never used for contact. */
  readonly visuals: readonly LinkShape[];
  /** Shapes used for contact, or an empty array when the source has none. */
  readonly collisions: readonly LinkShape[];
  /** Where this link was read from. */
  readonly provenance: Provenance;
}

/**
 * The kind of a joint.
 *
 * `mimic` and `passive` are declared as kinds because the brief asks for them; they describe a
 * joint's actuation role as much as its motion. A revolute joint that is not driven can also set
 * `passive: true` while keeping its revolute kind, so a reader never has to lose the motion type
 * to say that no actuator moves it.
 */
export type JointKind =
  | 'revolute'
  | 'continuous'
  | 'prismatic'
  | 'fixed'
  | 'floating'
  | 'planar'
  | 'mimic'
  | 'passive';

/** A joint's allowed range and its actuator ratings. A null value means the source did not say. */
export interface JointLimits {
  /** Lower position limit in radians or metres, or null for a continuous joint. */
  readonly lower: number | null;
  /** Upper position limit in radians or metres, or null for a continuous joint. */
  readonly upper: number | null;
  /** Maximum effort in newton-metres or newtons, or null when the source names none. */
  readonly effort: number | null;
  /** Maximum velocity in radians per second or metres per second, or null when unnamed. */
  readonly velocity: number | null;
}

/** Optional joint dynamics, in SI units. */
export interface JointDynamics {
  /** Damping in newton-metre-seconds per radian or newton-seconds per metre. */
  readonly damping: number;
  /** Coulomb friction in newton-metres or newtons. */
  readonly friction: number;
  /** Rotor armature in kilograms times metres squared, when the source declares it. */
  readonly armature: number | null;
}

/** The joint another joint follows, and the linear relation it follows it by. */
export interface MimicSpec {
  /** The name of the joint being followed. */
  readonly joint: string;
  /** The multiplier in `value = multiplier * source + offset`. */
  readonly multiplier: number;
  /** The offset in radians or metres, added after the multiplier. */
  readonly offset: number;
}

/** One joint between two links. */
export interface JointSpec {
  /** The joint's name, unique within the embodiment. */
  readonly name: string;
  /** The joint's motion and actuation kind. */
  readonly kind: JointKind;
  /** The parent link's name. */
  readonly parent: string;
  /** The child link's name. */
  readonly child: string;
  /** The motion axis in the joint's parent frame, or null for fixed, floating and planar joints. */
  readonly axis: Vec3 | null;
  /** The transform from the parent frame to the child frame at zero. */
  readonly origin: Transform;
  /** Range and actuator ratings, or null when the source names none. */
  readonly limits: JointLimits | null;
  /** Damping, friction and armature, or null when the source names none. */
  readonly dynamics: JointDynamics | null;
  /** The relation to another joint when this one is a mimic, or null otherwise. */
  readonly mimic: MimicSpec | null;
  /** True when no actuator drives this joint, including a revolute joint that is unactuated. */
  readonly passive: boolean;
  /** Where this joint was read from. */
  readonly provenance: Provenance;
}

/** What a tool is: the end effector the action space drives. */
export type ToolKind = 'parallel-jaw' | 'suction' | 'dexterous' | 'three-finger' | 'other';

/** A tool's opening range in metres, or null when the source names no range. */
export interface ToolOpening {
  /** The smallest opening in metres. */
  readonly min: number;
  /** The largest opening in metres. */
  readonly max: number;
}

/** One end effector attached to the tree. */
export interface ToolSpec {
  /** The tool's name, unique within the embodiment. */
  readonly name: string;
  /** The link or frame at which the tool acts. */
  readonly frame: string;
  /**
   * The body whose frame carries the tool's tip, for a simulator that names a body rather than a
   * frame. The SO-101's frame is the fixed tool frame; its body is the moving jaw.
   */
  readonly link: string;
  /** The kind of end effector. */
  readonly kind: ToolKind;
  /** The joints that move the tool, in the order the action space names them. */
  readonly joints: readonly string[];
  /** The opening range in metres, or null when the source names none. */
  readonly opening: ToolOpening | null;
  /** Where this tool was read from. */
  readonly provenance: Provenance;
}

/** The kinds of sensor a repository can declare. */
export type SensorKind =
  | 'rgb'
  | 'depth'
  | 'lidar'
  | 'imu'
  | 'force-torque'
  | 'tactile'
  | 'encoder'
  | 'joint-state'
  | 'other';

/** Pinhole camera intrinsics, in pixels, with the distortion coefficients the source gives. */
export interface CameraIntrinsics {
  /** Focal length on x, in pixels. */
  readonly fx: number;
  /** Focal length on y, in pixels. */
  readonly fy: number;
  /** Principal point on x, in pixels. */
  readonly cx: number;
  /** Principal point on y, in pixels. */
  readonly cy: number;
  /** Image width in pixels. */
  readonly width: number;
  /** Image height in pixels. */
  readonly height: number;
  /** Distortion coefficients in the source's order, or an empty array when it declares none. */
  readonly distortion: readonly number[];
}

/** What is known about a sensor's calibration, and when it was measured. */
export interface SensorCalibration {
  /** Camera intrinsics, or null for a sensor that has none. */
  readonly intrinsics: CameraIntrinsics | null;
  /** The sensor's pose in the frame it is mounted to, or null when the source names none. */
  readonly extrinsics: Transform | null;
  /** The ISO date the calibration was measured, or null when the source does not say. */
  readonly measuredAt: string | null;
}

/** One sensor and the stream it writes. */
export interface SensorSpec {
  /** The sensor's name, unique within the embodiment. */
  readonly name: string;
  /** The sensor's kind. */
  readonly kind: SensorKind;
  /** The link or frame the sensor is mounted to. */
  readonly frame: string;
  /** The declared sample rate in hertz, or null when the source does not say. */
  readonly rateHz: number | null;
  /** The conventions this sensor's stream is written in. */
  readonly convention: Convention;
  /** Intrinsics, extrinsics and the date measured, or nulls where the source has none. */
  readonly calibration: SensorCalibration;
  /** Where this sensor was read from. */
  readonly provenance: Provenance;
}

/** The kinds of action a policy can speak. */
export type ActionKind =
  | 'joint-position'
  | 'joint-velocity'
  | 'joint-torque'
  | 'cartesian-pose'
  | 'cartesian-delta'
  | 'end-effector-velocity'
  | 'gripper'
  | 'discrete'
  | 'other';

/** A unit an action channel can carry. */
export type ActionUnit = 'rad' | 'm' | 'rad/s' | 'm/s' | 'N' | 'N*m' | 'unitless' | 'bool';

/** The allowed range of an action value, in that channel's unit. */
export interface ActionBounds {
  /** The lowest value the channel accepts. */
  readonly low: number;
  /** The highest value the channel accepts. */
  readonly high: number;
}

/** One channel of the action vector, at its index in the vector. */
export interface ActionChannel {
  /** The channel's name, stable across runs. */
  readonly name: string;
  /** The kind of value the channel carries. */
  readonly kind: ActionKind;
  /** The channel's index in the action vector. */
  readonly index: number;
  /** The joint it drives, or null for a Cartesian or discrete channel. */
  readonly joint: string | null;
  /** The unit the value is in. */
  readonly unit: ActionUnit;
  /** The allowed range, or null when the source names none. */
  readonly bounds: ActionBounds | null;
}

/** The action space a policy speaks, with the control boundary it is sampled at. */
export interface ActionSpace {
  /** The dominant kind, for a reader that does not inspect every channel. */
  readonly kind: ActionKind;
  /** Every channel, in vector order. */
  readonly channels: readonly ActionChannel[];
  /** The control frequency in hertz, or null when the source does not say. */
  readonly controlHz: number | null;
  /** The frame the action is expressed in. */
  readonly frame: string;
  /** The conventions the action stream is written in. */
  readonly convention: Convention;
  /** Where this action space was read from. */
  readonly provenance: Provenance;
}

/** The kinds of observation a policy can read. */
export type ObservationKind =
  | 'rgb'
  | 'depth'
  | 'joint-position'
  | 'joint-velocity'
  | 'joint-torque'
  | 'gripper'
  | 'imu'
  | 'force-torque'
  | 'tactile'
  | 'lidar'
  | 'other';

/** The tensor element type of an observation channel. */
export type ObservationDtype = 'float32' | 'float64' | 'uint8' | 'int32' | 'bool' | 'string';

/** A unit an observation channel can carry. */
export type ObservationUnit = 'unitless' | 'm' | 'rad' | 'rad/s' | 'm/s' | 'N' | 'N*m' | 'px' | 's' | 'bool';

/** One channel of the observation the policy receives. */
export interface ObservationChannel {
  /** The key the policy reads, such as `observation.images.overhead`. */
  readonly key: string;
  /** The kind of value the channel carries. */
  readonly kind: ObservationKind;
  /** The tensor shape, without a batch dimension. */
  readonly shape: readonly number[];
  /** The tensor element type. */
  readonly dtype: ObservationDtype;
  /** The unit the value is in. */
  readonly unit: ObservationUnit;
  /** The frame the value is expressed in, or null for an image or a scalar. */
  readonly frame: string | null;
  /** The channel's sample rate in hertz, or null when it is the observation's own rate. */
  readonly rateHz: number | null;
  /** The conventions this channel is written in. */
  readonly convention: Convention;
}

/** The observation space a policy reads. */
export interface ObservationSpec {
  /** Every channel, in the order the policy receives them. */
  readonly channels: readonly ObservationChannel[];
  /** The observation frequency in hertz, or null when the source does not say. */
  readonly rateHz: number | null;
  /** Where this observation space was read from. */
  readonly provenance: Provenance;
}

/** An operation this build can ask an embodiment to support. */
export type CapabilityOperation =
  | 'open'
  | 'view'
  | 'check'
  | 'simulate'
  | 'record'
  | 'train'
  | 'evaluate'
  | 'deploy';

/**
 * What an embodiment says about one operation.
 *
 * There is no fourth state and no boolean: an operation is supported, refused with a reason, or
 * waiting on a named requirement. A caller that cannot say which one it has cannot render it.
 */
export type Capability =
  | {
      /** The operation works here. */
      readonly state: 'supported';
      /** A qualifier a person should read beside the answer, or null. */
      readonly note: string | null;
    }
  | {
      /** The operation is refused. */
      readonly state: 'unsupported';
      /** Why it is refused, in a sentence that names the missing fact. */
      readonly reason: string;
    }
  | {
      /** The operation would work once something exists. */
      readonly state: 'needs';
      /** The requirement that would change the answer. */
      readonly requirement: string;
    };

/** One capability answer, filed under the operation it is about. */
export interface CapabilityEntry {
  /** The operation being answered. */
  readonly operation: CapabilityOperation;
  /** The answer. */
  readonly capability: Capability;
}

/** A fact the parser could not represent, kept so it is not silently dropped. */
export interface UnsupportedFeature {
  /** The feature's name, in the source's words where possible. */
  readonly feature: string;
  /** Why this contract cannot represent it. */
  readonly reason: string;
  /** Where the feature was seen. */
  readonly provenance: Provenance;
}

/** The broad kind of machine. The union is deliberately wider than the SO-101. */
export type EmbodimentKind = 'arm' | 'humanoid' | 'mobile-base' | 'drone' | 'vehicle' | 'other';

/**
 * One machine, complete enough to open, view, check and hand to a policy.
 *
 * The lists are the graph; `rootFrame` names the one frame every other transform is ultimately
 * relative to. A parser that cannot read a link, joint, tool or sensor still emits the rest and
 * files the gap in `unsupported`, because half an embodiment with its unknowns named is more
 * useful than no embodiment that pretends to be whole.
 */
export interface Embodiment {
  /** The schema this object is written against. */
  readonly schema: 'kepler.embodiment.v1';
  /** A stable id for this machine, unique within a project. */
  readonly id: string;
  /** The machine's name as a person reads it. */
  readonly name: string;
  /** The broad kind of machine. */
  readonly kind: EmbodimentKind;
  /** The frame every transform is ultimately relative to. */
  readonly rootFrame: string;
  /** Every link in the tree. */
  readonly links: readonly LinkSpec[];
  /** Every joint in the tree. */
  readonly joints: readonly JointSpec[];
  /** Every end effector attached to the tree. */
  readonly tools: readonly ToolSpec[];
  /** Every sensor and the stream it writes. */
  readonly sensors: readonly SensorSpec[];
  /** The action space a policy speaks. */
  readonly actionSpace: ActionSpace;
  /** The observation space a policy reads. */
  readonly observation: ObservationSpec;
  /** The source-level conventions, before any per-stream overrides. */
  readonly conventions: readonly Convention[];
  /** One answer per operation this build asks about. */
  readonly capabilities: readonly CapabilityEntry[];
  /** Every feature the parser could not represent, with its reason. */
  readonly unsupported: readonly UnsupportedFeature[];
  /** Where the embodiment as a whole was read from. */
  readonly provenance: Provenance;
}
