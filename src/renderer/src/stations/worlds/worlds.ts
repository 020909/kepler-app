/**
 * The scene surface's arithmetic: the tree, one object's own facts, what validation can say, and
 * which physics settings have actually been read.
 *
 * It lives apart from the component because every line the scene surface prints is a claim about a
 * model, and a claim about a model is worth checking without a DOM in the way. The model is the
 * embodiment the rest of the build already reads (`src/shared/embodiment/types.ts`), so the tree here
 * is the same tree the kinematics use rather than a second description of the scene.
 *
 * Two rules shape all of it. A fact carries the line it was read from, or it says it has none — an
 * inferred value is printed with what would confirm it instead of a plausible number. And nothing is
 * measured by this module: a physics setting this surface has not seen decided is `unknown` with the
 * sentence saying what would decide it.
 */
import type {
  Embodiment,
  JointSpec,
  LinkSpec,
  Provenance,
  SensorSpec,
  ToolSpec,
} from '../../../../shared/embodiment/types.ts';

/** What a scene node is. The first two are the tree; the last two hang off it. */
export type SceneKind = 'link' | 'joint' | 'tool' | 'sensor';

export interface SceneNode {
  /** Stable within one embodiment: the kind plus the name, so a link and a joint may share a name. */
  readonly id: string;
  readonly name: string;
  readonly kind: SceneKind;
  /** The link or joint this node hangs from. Null for the root link. */
  readonly parent: string | null;
  /** How deep in the tree the node sits, so the surface can indent without recomputing it. */
  readonly depth: number;
  readonly provenance: Provenance;
}

/** `link:base_link`, and the id every selection in the surface carries. */
export function nodeId(kind: SceneKind, name: string): string {
  return `${kind}:${name}`;
}

/**
 * The scene, depth first from the root link.
 *
 * A link is followed by the joint that drives it and then by the child link, because that is the
 * order a person reads a kinematic chain in: what it is, what moves it, what moves. Tools and
 * sensors come last, since they are attached to the chain rather than part of it.
 */
export function sceneTree(embodiment: Embodiment): readonly SceneNode[] {
  const nodes: SceneNode[] = [];
  const emitted = new Set<string>();

  const emitLink = (link: LinkSpec, parent: string | null, depth: number): void => {
    if (emitted.has(link.name)) return;
    emitted.add(link.name);
    nodes.push({
      id: nodeId('link', link.name),
      name: link.name,
      kind: 'link',
      parent,
      depth,
      provenance: link.provenance,
    });
    for (const joint of embodiment.joints) {
      if (joint.parent !== link.name || emitted.has(joint.name)) continue;
      emitted.add(joint.name);
      nodes.push({
        id: nodeId('joint', joint.name),
        name: joint.name,
        kind: 'joint',
        parent: link.name,
        depth: depth + 1,
        provenance: joint.provenance,
      });
      const child = embodiment.links.find((candidate) => candidate.name === joint.child);
      if (child !== undefined) emitLink(child, link.name, depth + 2);
    }
  };

  const driven = new Set(embodiment.joints.map((joint) => joint.child));
  const rootLink: LinkSpec | undefined =
    embodiment.links.find((link) => link.name === embodiment.rootFrame) ??
    embodiment.links.find((link) => !driven.has(link.name)) ??
    embodiment.links[0];

  if (rootLink !== undefined) emitLink(rootLink, null, 0);
  // A link or joint the chain never reached is still in the model, and a tree that hides it is a
  // tree that lies about what the model holds; it is drawn at the root with no parent.
  for (const link of embodiment.links) emitLink(link, null, 0);
  for (const joint of embodiment.joints) {
    if (emitted.has(joint.name)) continue;
    emitted.add(joint.name);
    nodes.push({
      id: nodeId('joint', joint.name),
      name: joint.name,
      kind: 'joint',
      parent: joint.parent,
      depth: 1,
      provenance: joint.provenance,
    });
  }
  for (const tool of embodiment.tools) {
    nodes.push({
      id: nodeId('tool', tool.name),
      name: tool.name,
      kind: 'tool',
      parent: tool.frame,
      depth: 1,
      provenance: tool.provenance,
    });
  }
  for (const sensor of embodiment.sensors) {
    nodes.push({
      id: nodeId('sensor', sensor.name),
      name: sensor.name,
      kind: 'sensor',
      parent: sensor.frame,
      depth: 1,
      provenance: sensor.provenance,
    });
  }
  return nodes;
}

export interface DetailRow {
  readonly key: string;
  readonly value: string;
}

const metres = (value: number): string => `${value.toFixed(3)} m`;

function provenanceLine(provenance: Provenance): { readonly file: string | null; readonly line: number | null; readonly sentence: string } {
  if (provenance.source === 'inferred') {
    return { file: provenance.file, line: provenance.line, sentence: `inferred · ${provenance.note}` };
  }
  if (provenance.source === 'executable-load') {
    return { file: provenance.file, line: provenance.line, sentence: 'read by running the source, not by parsing it' };
  }
  return { file: provenance.file, line: provenance.line, sentence: `${provenance.source} · read from the source` };
}

/** Where a node was read from, as the surface prints it: `file:line`, or the reason there is none. */
export function sourceOf(node: SceneNode): { readonly file: string | null; readonly line: number | null; readonly sentence: string } {
  return provenanceLine(node.provenance);
}

function linkRows(link: LinkSpec, embodiment: Embodiment): readonly DetailRow[] {
  const rows: DetailRow[] = [{ key: 'kind', value: `link · ${link.role}` }];
  const joint = embodiment.joints.find((candidate) => candidate.child === link.name);
  if (joint !== undefined) {
    rows.push({
      key: 'transform',
      value: `${metres(joint.origin.translation[0])}, ${metres(joint.origin.translation[1])}, ${metres(joint.origin.translation[2])} from ${joint.parent}`,
    });
  } else {
    rows.push({ key: 'transform', value: `the root frame · ${embodiment.rootFrame}` });
  }
  if (link.inertial === null) {
    rows.push({ key: 'mass', value: 'no inertial declared' });
  } else {
    rows.push({ key: 'mass', value: `${link.inertial.mass.toFixed(3)} kg` });
    rows.push({
      key: 'centre of mass',
      value: `${metres(link.inertial.centerOfMass[0])}, ${metres(link.inertial.centerOfMass[1])}, ${metres(link.inertial.centerOfMass[2])}`,
    });
  }
  rows.push({ key: 'shapes', value: `${link.visuals.length} visual · ${link.collisions.length} collision` });
  return rows;
}

function jointRows(joint: JointSpec): readonly DetailRow[] {
  const rows: DetailRow[] = [
    { key: 'kind', value: `${joint.kind}${joint.passive ? ' · no actuator' : ''}` },
    { key: 'chain', value: `${joint.parent} → ${joint.child}` },
    {
      key: 'axis',
      value: joint.axis === null ? 'no axis · this kind carries no single axis' : `${joint.axis[0]}, ${joint.axis[1]}, ${joint.axis[2]}`,
    },
  ];
  if (joint.limits === null) {
    rows.push({ key: 'limits', value: 'the source names no range for this joint' });
  } else {
    const { lower, upper, effort, velocity } = joint.limits;
    rows.push({
      key: 'limits',
      value:
        lower === null || upper === null
          ? 'continuous'
          : `${lower.toFixed(3)} to ${upper.toFixed(3)}`,
    });
    rows.push({ key: 'effort', value: effort === null ? 'unnamed' : `${effort.toFixed(3)}` });
    rows.push({ key: 'velocity', value: velocity === null ? 'unnamed' : `${velocity.toFixed(3)}` });
  }
  if (joint.dynamics !== null) {
    rows.push({ key: 'damping', value: joint.dynamics.damping.toFixed(3) });
  }
  if (joint.mimic !== null) {
    rows.push({ key: 'mimic', value: `${joint.mimic.joint} × ${joint.mimic.multiplier}` });
  }
  return rows;
}

function toolRows(tool: ToolSpec): readonly DetailRow[] {
  return [
    { key: 'kind', value: `tool · ${tool.kind}` },
    { key: 'frame', value: tool.frame },
    { key: 'body', value: tool.link },
    { key: 'joints', value: tool.joints.length === 0 ? 'no joints move it' : tool.joints.join(' · ') },
    { key: 'opening', value: tool.opening === null ? 'the source names no opening range' : `${metres(tool.opening.min)} to ${metres(tool.opening.max)}` },
  ];
}

function sensorRows(sensor: SensorSpec): readonly DetailRow[] {
  return [
    { key: 'kind', value: `sensor · ${sensor.kind}` },
    { key: 'frame', value: sensor.frame },
    { key: 'rate', value: sensor.rateHz === null ? 'the source names no rate' : `${sensor.rateHz} Hz` },
    { key: 'intrinsics', value: sensor.calibration.intrinsics === null ? 'no intrinsics · nothing has calibrated this sensor' : `${sensor.calibration.intrinsics.fx.toFixed(1)} px focal` },
  ];
}

/** One object's own facts, in the order the inspector prints them. */
export function detailOf(embodiment: Embodiment, id: string | null): readonly DetailRow[] {
  if (id === null) return [];
  for (const link of embodiment.links) if (id === nodeId('link', link.name)) return linkRows(link, embodiment);
  for (const joint of embodiment.joints) if (id === nodeId('joint', joint.name)) return jointRows(joint);
  for (const tool of embodiment.tools) if (id === nodeId('tool', tool.name)) return toolRows(tool);
  for (const sensor of embodiment.sensors) if (id === nodeId('sensor', sensor.name)) return sensorRows(sensor);
  return [];
}

export type FindingCode = 'JOINT_WITHOUT_LIMITS' | 'JOINT_NOT_ACTUATED' | 'LINK_WITHOUT_INERTIA' | 'UNSUPPORTED_FEATURE' | 'NO_SENSOR';

export interface SceneFinding {
  readonly code: FindingCode;
  readonly node: string | null;
  /** One sentence, in the check's own words. */
  readonly sentence: string;
  readonly file: string | null;
  readonly line: number | null;
}

/**
 * What validation can say about a model before it runs.
 *
 * This is static: it reads the embodiment the parser produced and nothing else. Every finding names
 * the shape of the problem rather than the number, because the number is what a run reports and this
 * is the check that decides whether a run is worth starting.
 */
export function validateModel(embodiment: Embodiment): readonly SceneFinding[] {
  const findings: SceneFinding[] = [];
  for (const joint of embodiment.joints) {
    const where = provenanceLine(joint.provenance);
    if (joint.limits === null && joint.kind !== 'continuous') {
      findings.push({
        code: 'JOINT_WITHOUT_LIMITS',
        node: nodeId('joint', joint.name),
        sentence: `${joint.name} declares no range, so nothing can clamp it at a limit`,
        file: where.file,
        line: where.line,
      });
    }
    if (joint.passive) {
      findings.push({
        code: 'JOINT_NOT_ACTUATED',
        node: nodeId('joint', joint.name),
        sentence: `${joint.name} is not driven by any actuator, so it is a state rather than an action`,
        file: where.file,
        line: where.line,
      });
    }
  }
  for (const link of embodiment.links) {
    if (link.inertial === null && link.role === 'dynamic') {
      const where = provenanceLine(link.provenance);
      findings.push({
        code: 'LINK_WITHOUT_INERTIA',
        node: nodeId('link', link.name),
        sentence: `${link.name} is a moving link with no inertial, so the simulation has no mass for it`,
        file: where.file,
        line: where.line,
      });
    }
  }
  for (const unsupported of embodiment.unsupported) {
    const where = provenanceLine(unsupported.provenance);
    findings.push({
      code: 'UNSUPPORTED_FEATURE',
      node: null,
      sentence: `${unsupported.feature}: ${unsupported.reason}`,
      file: where.file,
      line: where.line,
    });
  }
  if (embodiment.sensors.length === 0) {
    findings.push({
      code: 'NO_SENSOR',
      node: null,
      sentence: 'this model declares no sensor, so an observation policy has nothing to read',
      file: null,
      line: null,
    });
  }
  return findings;
}

export type SettingState = 'measured' | 'unknown';

export interface Setting {
  readonly name: string;
  /** The value, or null when nothing has read it. */
  readonly value: string | null;
  readonly state: SettingState;
  /** Why it is that value, or what would decide it. */
  readonly sentence: string;
}

/**
 * The physics settings this surface can state.
 *
 * The engine and the model file are facts about the source. The timestep, the integrator and the
 * solver are the simulator's, and MuJoCo reports them when a model is loaded rather than when it is
 * parsed — so before a run they are `unknown` with the sentence that says a load would decide them.
 * A default written here would be a number about a run nobody started.
 */
export function physicsSettings(input: {
  readonly engine: string;
  readonly modelFile: string | null;
  readonly loaded?: { readonly timestep: number; readonly integrator: string; readonly solver: string } | null;
}): readonly Setting[] {
  const loaded = input.loaded ?? null;
  return [
    { name: 'engine', value: input.engine, state: 'measured', sentence: 'the simulator this build runs' },
    {
      name: 'model',
      value: input.modelFile,
      state: input.modelFile === null ? 'unknown' : 'measured',
      sentence: input.modelFile === null ? 'no scene file has been read' : 'the file the scene was read from',
    },
    {
      name: 'timestep',
      value: loaded === null ? null : `${(loaded.timestep * 1000).toFixed(2)} ms`,
      state: loaded === null ? 'unknown' : 'measured',
      sentence: loaded === null ? 'MuJoCo reports the step when it loads a model; nothing has loaded this one yet' : 'reported by the load',
    },
    {
      name: 'integrator',
      value: loaded === null ? null : loaded.integrator,
      state: loaded === null ? 'unknown' : 'measured',
      sentence: loaded === null ? 'chosen by the model at load, not from a default here' : 'reported by the load',
    },
    {
      name: 'solver',
      value: loaded === null ? null : loaded.solver,
      state: loaded === null ? 'unknown' : 'measured',
      sentence: loaded === null ? 'chosen by the model at load, not from a default here' : 'reported by the load',
    },
  ];
}
