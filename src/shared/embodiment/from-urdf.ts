import type { UrdfModel } from './urdf.ts';
import { quaternionFromRpy } from './transform.ts';
import type {
  ActionChannel,
  ActionSpace,
  CapabilityEntry,
  Convention,
  Embodiment,
  JointSpec,
  LinkSpec,
  ObservationSpec,
  Provenance,
  Transform,
  UnsupportedFeature,
} from './types.ts';

/** What a static URDF read can become, without executing the file. */
export interface UrdfEmbodimentInput {
  /** The project-relative source file. */
  readonly source: string;
  /** The parsed model, from the shared XML reader. */
  readonly model: UrdfModel;
  /** A stable id; defaults to the model name in lower case. */
  readonly id?: string;
  /** A display name; defaults to the model name. */
  readonly name?: string;
}

function transformOf(joint: UrdfModel['joints'][number]): Transform {
  return {
    translation: joint.origin.xyz,
    rotation: quaternionFromRpy(joint.origin.rpy),
  };
}

/**
 * A URDF model as the shared `Embodiment`.
 *
 * The reader is static: it parses the XML and builds the kinematic tree, and it does not load a
 * mesh, run Xacro or open MuJoCo. Link inertials, visual and collision geometry are not in the
 * reader's output, so the resulting embodiment names that gap in `unsupported` rather than
 * inventing a mass or a surface. The action and observation spaces are the joint positions the
 * tree does declare; a policy's own IO contract is the adapter's job, not this parser's.
 */
export function embodimentFromUrdf(input: UrdfEmbodimentInput): Embodiment {
  const line = input.model.joints[0]?.line ?? 1;
  const provenance: Provenance = { source: 'parsed', file: input.source, line };
  // A floating joint's child is the body that moves; every other tree hangs from the first parent.
  const floating = input.model.joints.find((joint) => joint.type === 'floating');
  const rootFrame = floating?.child ?? input.model.joints[0]?.parent ?? 'base_link';
  const linkNames = [...new Set(input.model.joints.flatMap((joint) => [joint.parent, joint.child]))];
  const links: readonly LinkSpec[] = linkNames.map((name) => ({
    name,
    role: name === rootFrame ? (floating === undefined ? 'fixed' : 'dynamic') : 'dynamic',
    inertial: null,
    visuals: [],
    collisions: [],
    provenance,
  }));
  const joints: readonly JointSpec[] = input.model.joints.map((joint) => ({
    name: joint.name,
    kind: joint.mimic === undefined ? joint.type : 'mimic',
    parent: joint.parent,
    child: joint.child,
    axis: joint.type === 'fixed' || joint.type === 'floating' || joint.type === 'planar' ? null : joint.axis,
    origin: transformOf(joint),
    limits:
      joint.limit === null
        ? null
        : { lower: joint.limit.lower, upper: joint.limit.upper, effort: null, velocity: null },
    dynamics: null,
    mimic: joint.mimic ?? null,
    passive: joint.mimic !== undefined,
    provenance,
  }));
  const movable = input.model.joints.filter((joint) => joint.type !== 'fixed');
  const convention: Convention = {
    scope: 'source',
    stream: null,
    upAxis: 'z',
    handedness: 'right',
    quaternionOrder: 'xyzw',
    angleUnit: 'rad',
    lengthUnit: 'm',
    timeUnit: 's',
    cameraFrame: null,
    provenance,
  };
  const channels: readonly ActionChannel[] = movable.map((joint, index) => ({
    name: joint.name,
    kind: 'joint-position',
    index,
    joint: joint.name,
    unit: joint.type === 'prismatic' ? 'm' : 'rad',
    bounds: joint.limit === null ? null : { low: joint.limit.lower, high: joint.limit.upper },
  }));
  const actionSpace: ActionSpace = {
    kind: 'joint-position',
    channels,
    controlHz: null,
    frame: rootFrame,
    convention,
    provenance,
  };
  const observation: ObservationSpec = {
    channels: [
      {
        key: 'observation.joints',
        kind: 'joint-position',
        shape: [movable.length],
        dtype: 'float32',
        unit: 'rad',
        frame: null,
        rateHz: null,
        convention,
      },
    ],
    rateHz: null,
    provenance,
  };
  const capabilities: readonly CapabilityEntry[] = [
    { operation: 'open', capability: { state: 'supported', note: 'the URDF XML was read statically' } },
    { operation: 'view', capability: { state: 'supported', note: 'the kinematic tree is in the embodiment' } },
    { operation: 'check', capability: { state: 'supported', note: 'axes and limits are the file\'s own' } },
    { operation: 'simulate', capability: { state: 'needs', requirement: 'a scene and a simulator backend' } },
    { operation: 'record', capability: { state: 'needs', requirement: 'a rig record' } },
    { operation: 'train', capability: { state: 'needs', requirement: 'a dataset and a policy recipe' } },
    { operation: 'evaluate', capability: { state: 'needs', requirement: 'a sealed reference set' } },
    { operation: 'deploy', capability: { state: 'unsupported', reason: 'this build has no deployment adapter' } },
  ];
  // A URDF is a tree. A child named by two joints is a closed chain the format cannot express,
  // so it is reported by name rather than folded into one parent and silently losing a loop.
  const parents = new Map<string, string[]>();
  for (const joint of input.model.joints) {
    parents.set(joint.child, [...(parents.get(joint.child) ?? []), joint.name]);
  }
  const loops = [...parents.entries()].filter(([, names]) => names.length > 1);
  const unsupported: readonly UnsupportedFeature[] = [
    ...loops.map(([child, names]) => ({
      feature: 'closed chain',
      reason: `link ${child} is the child of ${names.join(' and ')}, which a URDF cannot express as a tree`,
      provenance,
    })),
    {
      feature: 'link mass, visual and collision geometry',
      reason: 'the static URDF reader builds the kinematic tree; it does not read the mesh assets or the inertial blocks',
      provenance,
    },
  ];
  return {
    schema: 'kepler.embodiment.v1',
    id:
      input.id ??
      (input.model.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'urdf-robot'),
    name: input.name ?? input.model.name,
    kind: 'other',
    rootFrame,
    links,
    joints,
    tools: [],
    sensors: [],
    actionSpace,
    observation,
    conventions: [convention],
    capabilities,
    unsupported,
    provenance,
  };
}