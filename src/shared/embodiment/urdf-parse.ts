/**
 * A URDF reader for the part of the format a kinematic view needs: the joints,
 * their parents and children, the origin each joint sits at in its parent's
 * frame, the axis it turns about and the limits it turns within.
 *
 * It is not a URDF compiler. Inertial, visual, collision and material elements
 * are skipped, because a pose is decided by the joint tree and a picture of the
 * arm's surfaces is not the thing this build draws. What it refuses to do is
 * guess: a joint without a parent or a child is an error rather than a joint at
 * the origin, because a chain built from silence draws an arm that is not there.
 */

import type {
  UrdfJoint,
  UrdfJointType,
  UrdfModel,
  UrdfOrigin,
} from './urdf.ts';

// The parser lives in shared since B3: discovery in main and the viewport in the renderer read the
// same file through one implementation, and the renderer keeps its import path through a re-export.
export type { UrdfJoint, UrdfJointType, UrdfModel, UrdfOrigin };

const JOINT_TYPES: readonly UrdfJointType[] = ['revolute', 'continuous', 'prismatic', 'fixed', 'floating', 'planar'];

/** Three numbers out of an attribute, or the default the format gives when it is absent. */
function triple(value: string | undefined, fallback: readonly [number, number, number]): [number, number, number] {
  if (value === undefined) {
    return [...fallback];
  }
  const parts = value.trim().split(/\s+/).map(Number);
  if (parts.length < 3 || parts.slice(0, 3).some((part) => !Number.isFinite(part))) {
    return [...fallback];
  }
  return [parts[0] as number, parts[1] as number, parts[2] as number];
}

function attribute(attributes: string, name: string): string | undefined {
  const match = new RegExp(`${name}\\s*=\\s*"([^"]*)"`).exec(attributes);
  return match?.[1];
}

/** The first element of this name inside a joint block, and its attributes. */
function element(block: string, name: string): string | null {
  const match = new RegExp(`<${name}\\b([^>]*)>`).exec(block);
  return match === null ? null : (match[1] ?? '');
}

export function parseUrdf(xml: string): UrdfModel {
  const nameMatch = /<robot\b[^>]*\bname\s*=\s*"([^"]*)"/.exec(xml);
  // A transmission names the joint it drives in a `<joint>` element of its own, and a
  // gazebo block wraps properties in the file's other vocabularies. Neither is kinematic,
  // and reading one as a joint is how a chain picks up an element with no parent.
  const kinematic = xml
    .replace(/<transmission\b[\s\S]*?<\/transmission>/g, '')
    .replace(/<gazebo\b[^>]*\/>/g, '')
    .replace(/<gazebo\b[\s\S]*?<\/gazebo>/g, '');
  const joints: UrdfJoint[] = [];

  for (const match of kinematic.matchAll(/<joint\b([^>]*)>([\s\S]*?)<\/joint>/g)) {
    const attributes = match[1] ?? '';
    const block = match[2] ?? '';
    const jointName = attribute(attributes, 'name');
    const declared = attribute(attributes, 'type');
    if (jointName === undefined) {
      throw new Error('a joint with no name');
    }
    if (declared === undefined || !(JOINT_TYPES as readonly string[]).includes(declared)) {
      throw new Error(`joint ${jointName} has type ${String(declared)}, which this reader does not know`);
    }
    const parentBlock = element(block, 'parent');
    const childBlock = element(block, 'child');
    const parent = parentBlock === null ? undefined : attribute(parentBlock, 'link');
    const child = childBlock === null ? undefined : attribute(childBlock, 'link');
    if (parent === undefined || child === undefined) {
      throw new Error(`joint ${jointName} names ${parent === undefined ? 'no parent' : 'a parent'} and ${child === undefined ? 'no child' : 'a child'}`);
    }
    const originBlock = element(block, 'origin');
    const axisBlock = element(block, 'axis');
    const limitBlock = element(block, 'limit');
    const mimicBlock = element(block, 'mimic');
    const mimicJoint = mimicBlock === null ? undefined : attribute(mimicBlock, 'joint');
    const lower = limitBlock === null ? undefined : attribute(limitBlock, 'lower');
    const upper = limitBlock === null ? undefined : attribute(limitBlock, 'upper');
    joints.push({
      name: jointName,
      type: declared as UrdfJointType,
      parent,
      child,
      origin: {
        xyz: triple(originBlock === null ? undefined : attribute(originBlock, 'xyz'), [0, 0, 0]),
        rpy: triple(originBlock === null ? undefined : attribute(originBlock, 'rpy'), [0, 0, 0]),
      },
      axis: triple(axisBlock === null ? undefined : attribute(axisBlock, 'xyz'), [1, 0, 0]),
      limit:
        declared === 'fixed' || declared === 'floating' || declared === 'planar'
          ? null
          : {
              lower: Number(lower ?? Number.NEGATIVE_INFINITY),
              upper: Number(upper ?? Number.POSITIVE_INFINITY),
            },
      ...(mimicJoint === undefined
        ? {}
        : {
            mimic: {
              joint: mimicJoint,
              multiplier: Number(attribute(mimicBlock ?? '', 'multiplier') ?? 1),
              offset: Number(attribute(mimicBlock ?? '', 'offset') ?? 0),
            },
          }),
      line: kinematic.slice(0, match.index ?? 0).split('\n').length,
    });
  }

  if (joints.length === 0) {
    throw new Error('no joints: this file is not a kinematic model');
  }
  const root = nameMatch?.[1];
  return { name: root ?? 'unnamed', joints };
}

/**
 * The joints that move, from the root outward. A URDF lists joints in no order a
 * reader may rely on, so the chain is walked from the link nothing else names as
 * a child: the base.
 */
export function movableChain(model: UrdfModel): readonly UrdfJoint[] {
  const children = new Set(model.joints.map((joint) => joint.child));
  const roots = new Set<string>();
  for (const joint of model.joints) {
    if (!children.has(joint.parent)) {
      roots.add(joint.parent);
    }
  }
  const byParent = new Map<string, UrdfJoint[]>();
  for (const joint of model.joints) {
    const held = byParent.get(joint.parent) ?? [];
    held.push(joint);
    byParent.set(joint.parent, held);
  }
  const chain: UrdfJoint[] = [];
  const walk = (link: string): void => {
    for (const joint of byParent.get(link) ?? []) {
      if (joint.type !== 'fixed') {
        chain.push(joint);
      }
      walk(joint.child);
    }
  };
  for (const root of roots) {
    walk(root);
  }
  if (chain.length === 0) {
    throw new Error('no movable joint: this model cannot be posed');
  }
  return chain;
}