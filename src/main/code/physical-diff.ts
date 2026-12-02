/**
 * The physical diff: what a proposal does to the robot, beside what it does to the text.
 *
 * A person reviewing a patch reads lines. The same patch to a model file changes a mass, a joint
 * limit or a shape, and those numbers are what the product is about — so every proposal that touches
 * an embodiment is shown twice: the source diff on one side, and on the other the links, joints,
 * inertia and frames it moved, each with the line it came from.
 *
 * The two sides are computed from the same two texts through the same parser the importer uses, so a
 * change that the importer would ignore cannot appear as a physical change, and a change it would
 * read cannot hide in the diff alone.
 */
import { parseMjcf, linkBounds } from '../../shared/embodiment/from-mjcf.ts';
import type { Embodiment, LinkSpec } from '../../shared/embodiment/types.ts';
import type { UnifiedDiff } from './diff.ts';
import { unifiedDiff } from './diff.ts';

/** Which of the four physical subjects a row is about. */
export type PhysicalSubject = 'joint' | 'link' | 'inertia' | 'frame';

export interface PhysicalChange {
  readonly subject: PhysicalSubject;
  /** The joint or link the change is about. */
  readonly name: string;
  /** The field that moved, as the source names it. */
  readonly field: string;
  readonly before: string;
  readonly after: string;
  /** The one-based line in the after-text, or in the before-text when the subject was removed. */
  readonly line: number;
  readonly sentence: string;
}

/** A link's extent, for the outline the 3D view draws behind the current geometry. */
export interface Outline {
  readonly link: string;
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

export interface PhysicalDiff {
  readonly file: string;
  /** The lines a person reads. */
  readonly source: UnifiedDiff;
  readonly changes: readonly PhysicalChange[];
  /** The old extent of every link whose geometry moved, and its current extent. */
  readonly outlines: { readonly before: readonly Outline[]; readonly after: readonly Outline[] };
  /**
   * What the change depends on being true. A unit fix is the case that matters: it is only correct
   * under the convention that reads the model's angles as degrees, and a reviewer who does not know
   * that cannot judge it.
   */
  readonly assumptions: readonly string[];
  readonly sentence: string;
}

export type PhysicalDiffResult =
  | { readonly ok: true; readonly diff: PhysicalDiff }
  | { readonly ok: false; readonly sentence: string };

export interface PhysicalDiffInput {
  readonly file: string;
  readonly before: string;
  readonly after: string;
  /** The overlay entry the proposal carries, when it is an overlay kind. */
  readonly overlay?: { readonly target: string; readonly overrides: Readonly<Record<string, unknown>> } | null;
}

const num = (value: number): string => String(Number(value.toFixed(6)));
const triple = (value: readonly number[]): string => `[${value.map((entry) => num(entry)).join(', ')}]`;

function parse(file: string, text: string): Embodiment | string {
  try {
    return parseMjcf({ file, text }).embodiment;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** Every shape a link draws or collides with: a size change in either one moves the robot. */
function shapes(link: LinkSpec): string {
  return JSON.stringify([...link.visuals, ...link.collisions].map((shape) => shape.geometry));
}

function lineOf(provenance: { readonly line?: number | null }): number {
  return typeof provenance.line === 'number' ? provenance.line : 0;
}

/** Every row a joint's before/after pair produces. */
function jointRows(before: Embodiment, after: Embodiment): PhysicalChange[] {
  const rows: PhysicalChange[] = [];
  const previous = new Map(before.joints.map((joint) => [joint.name, joint]));
  for (const joint of after.joints) {
    const was = previous.get(joint.name);
    if (was === undefined) {
      rows.push({ subject: 'joint', name: joint.name, field: 'joint', before: 'absent', after: joint.kind, line: lineOf(joint.provenance), sentence: `${joint.name} is added as a ${joint.kind} joint` });
      continue;
    }
    const line = lineOf(joint.provenance);
    for (const field of ['lower', 'upper'] as const) {
      const from = was.limits?.[field] ?? null;
      const to = joint.limits?.[field] ?? null;
      if (from !== to) {
        rows.push({ subject: 'joint', name: joint.name, field: `limits.${field}`, before: from === null ? 'unset' : num(from), after: to === null ? 'unset' : num(to), line, sentence: `${joint.name} ${field} limit ${from === null ? 'unset' : num(from)} → ${to === null ? 'unset' : num(to)}` });
      }
    }
    for (const field of ['friction', 'damping', 'armature'] as const) {
      const from = was.dynamics?.[field] ?? null;
      const to = joint.dynamics?.[field] ?? null;
      if (from !== to) {
        rows.push({ subject: 'joint', name: joint.name, field: `dynamics.${field}`, before: from === null ? 'unset' : num(from), after: to === null ? 'unset' : num(to), line, sentence: `${joint.name} ${field} ${from === null ? 'unset' : num(from)} → ${to === null ? 'unset' : num(to)}` });
      }
    }
    const from = triple(was.origin.translation);
    const to = triple(joint.origin.translation);
    if (from !== to) {
      rows.push({ subject: 'frame', name: joint.name, field: 'origin.xyz', before: from, after: to, line, sentence: `${joint.name} moves by ${to} in its parent frame, from ${from}` });
    }
  }
  const live = new Set(after.joints.map((joint) => joint.name));
  for (const joint of before.joints) {
    if (!live.has(joint.name)) rows.push({ subject: 'joint', name: joint.name, field: 'joint', before: joint.kind, after: 'removed', line: lineOf(joint.provenance), sentence: `${joint.name} is removed` });
  }
  return rows;
}

/** Every row a link's before/after pair produces: mass, inertia tensor, centre of mass, geometry. */
function linkRows(before: Embodiment, after: Embodiment): PhysicalChange[] {
  const rows: PhysicalChange[] = [];
  const previous = new Map(before.links.map((link) => [link.name, link]));
  for (const link of after.links) {
    const was = previous.get(link.name);
    const line = lineOf(link.provenance);
    if (was === undefined) {
      rows.push({ subject: 'link', name: link.name, field: 'link', before: 'absent', after: link.role, line, sentence: `${link.name} is added as a ${link.role} link` });
      continue;
    }
    if (was.inertial === null && link.inertial !== null) {
      rows.push({ subject: 'inertia', name: link.name, field: 'inertial', before: 'none', after: `${num(link.inertial.mass)} kg`, line, sentence: `${link.name} gains mass ${num(link.inertial.mass)} kg` });
    } else if (was.inertial !== null && link.inertial === null) {
      rows.push({ subject: 'inertia', name: link.name, field: 'inertial', before: `${num(was.inertial.mass)} kg`, after: 'none', line, sentence: `${link.name} loses its mass properties` });
    } else if (was.inertial !== null && link.inertial !== null) {
      if (was.inertial.mass !== link.inertial.mass) {
        rows.push({ subject: 'inertia', name: link.name, field: 'inertial.mass', before: num(was.inertial.mass), after: num(link.inertial.mass), line, sentence: `${link.name} mass ${num(was.inertial.mass)} → ${num(link.inertial.mass)} kg` });
      }
      const from = was.inertial.inertia.map((row) => triple(row)).join('; ');
      const to = link.inertial.inertia.map((row) => triple(row)).join('; ');
      if (from !== to) {
        rows.push({ subject: 'inertia', name: link.name, field: 'inertial.inertia', before: from, after: to, line, sentence: `${link.name} inertia tensor changes` });
      }
      const comFrom = triple(was.inertial.centerOfMass);
      const comTo = triple(link.inertial.centerOfMass);
      if (comFrom !== comTo) {
        rows.push({ subject: 'inertia', name: link.name, field: 'inertial.centerOfMass', before: comFrom, after: comTo, line, sentence: `${link.name} centre of mass ${comFrom} → ${comTo}` });
      }
    }
    if (shapes(was) !== shapes(link)) {
      const count = (value: LinkSpec): number => value.visuals.length + value.collisions.length;
      rows.push({ subject: 'frame', name: link.name, field: 'geometry', before: `${count(was)} shape(s)`, after: `${count(link)} shape(s)`, line, sentence: `${link.name} geometry changes` });
    }
  }
  return rows;
}

/** The outlines the 3D view draws, for the links whose geometry moved. */
function outlines(before: Embodiment, after: Embodiment): { before: Outline[]; after: Outline[] } {
  const moved = new Set(
    before.links
      .filter((link) => {
        const now = after.links.find((candidate) => candidate.name === link.name);
        return now === undefined || shapes(now) !== shapes(link);
      })
      .map((link) => link.name),
  );
  const collect = (embodiment: Embodiment): Outline[] => {
    const rows: Outline[] = [];
    for (const link of embodiment.links) {
      if (!moved.has(link.name)) continue;
      const bounds = linkBounds(link);
      if (bounds === null) continue;
      rows.push({ link: link.name, min: bounds.min, max: bounds.max });
    }
    return rows;
  };
  return { before: collect(before), after: collect(after) };
}

/** The conventions the change rests on, in the sentences a reviewer needs to judge it. */
function assumptions(after: Embodiment, input: PhysicalDiffInput): readonly string[] {
  const lines: string[] = [];
  const overlay = input.overlay ?? null;
  if (overlay !== null) lines.push(`this proposal writes an overlay for ${overlay.target}, so the model's own numbers stay as they are and the override is the only change`);
  for (const convention of after.conventions) {
    if (convention.angleUnit === 'deg') lines.push('the model states joint angles in degrees, and Kepler reads them as degrees until an overlay says otherwise: a unit fix is correct only under that convention');
  }
  const joints = (overlay?.overrides as { joints?: Record<string, { angle_unit?: string }> } | undefined)?.joints ?? {};
  for (const [joint, entry] of Object.entries(joints)) {
    if (entry.angle_unit === 'deg') lines.push(`${joint} is declared in degrees by this change, which assumes the source wrote its limits in degrees rather than radians`);
  }
  if (lines.length === 0) lines.push('this change rests on no convention beyond the source it edits: no unit or frame is reinterpreted');
  return lines;
}

/**
 * The two sides of one proposal. A text that will not parse is refused rather than diffed alone,
 * because a physical diff over an unparsable model would be a table of rows nobody computed.
 */
export function physicalDiff(input: PhysicalDiffInput): PhysicalDiffResult {
  const before = parse(input.file, input.before);
  if (typeof before === 'string') return { ok: false, sentence: `${input.file} does not parse, so there is no physical side to show: ${before}` };
  const after = parse(input.file, input.after);
  if (typeof after === 'string') return { ok: false, sentence: `the proposal does not parse, so it cannot be reviewed physically: ${after}` };

  const changes = [...jointRows(before, after), ...linkRows(before, after)];
  const source = unifiedDiff(input.file, input.before, input.after);
  return {
    ok: true,
    diff: {
      file: input.file,
      source,
      changes,
      outlines: outlines(before, after),
      assumptions: assumptions(after, input),
      sentence:
        changes.length === 0
          ? `${input.file} reads the same physically after this change: ${source.additions} line(s) added and ${source.deletions} removed, and no link, joint, inertia or frame moved`
          : `${changes.length} physical change(s) beside ${source.additions} added and ${source.deletions} removed line(s) in ${input.file}`,
    },
  };
}
