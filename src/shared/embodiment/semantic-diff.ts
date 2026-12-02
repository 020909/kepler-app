import type { AssumedNumber } from '../scene.ts';
import type { Convention, Embodiment } from './types.ts';

/**
 * The semantic snapshot of a URDF, before or after Xacro expansion.
 *
 * A text diff cannot tell a renamed joint from a joint whose limit moved, and a face-value change
 * that nobody stated is exactly the kind of silent correction this build refuses. The snapshot keeps
 * the units, frames, joint limits, collision provenance, assumptions and readings a person would
 * read; the diff compares those, not the XML.
 */
export interface SemanticSnapshot {
  /** Every convention, in a stable order. */
  readonly units: readonly string[];
  /** Every link, joint, tool and sensor frame. */
  readonly frames: readonly string[];
  /** Every joint's limit signature, keyed by joint name. */
  readonly limits: Readonly<Record<string, string>>;
  /** Every collision shape's provenance, keyed by link name. */
  readonly collisions: Readonly<Record<string, string>>;
  /** The assumptions a plan made, keyed by object and field. */
  readonly assumptions: Readonly<Record<string, string>>;
  /** The readings a plan stated, in order. */
  readonly readings: readonly string[];
}

export type SemanticChangeKind = 'unit' | 'frame' | 'limit' | 'collision' | 'assumption' | 'reading';

/** One semantic difference, and whether a stated correction covers it. */
export interface SemanticChange {
  /** A stable key a correction can name. */
  readonly key: string;
  /** The kind of fact that changed. */
  readonly kind: SemanticChangeKind;
  /** The before value, as a person reads it. */
  readonly before: string | null;
  /** The after value, as a person reads it. */
  readonly after: string | null;
  /** The correction the person stated, or null. */
  readonly correction: string | null;
  /** True when the change is a face-value change with no correction. */
  readonly blocking: boolean;
}

export interface SemanticDiff {
  /** Every difference, in a stable order. */
  readonly changes: readonly SemanticChange[];
  /** True when at least one change is blocking. */
  readonly blocked: boolean;
  /** The keys of every blocking change. */
  readonly blockedBy: readonly string[];
  /** The corrections supplied to this diff. */
  readonly corrections: Readonly<Record<string, string>>;
}

function conventionLine(convention: Convention): string {
  return [
    `scope=${convention.scope}`,
    `stream=${convention.stream ?? ''}`,
    `up=${convention.upAxis}`,
    `handedness=${convention.handedness}`,
    `quaternion=${convention.quaternionOrder}`,
    `angle=${convention.angleUnit}`,
    `length=${convention.lengthUnit}`,
    `time=${convention.timeUnit}`,
    `camera=${convention.cameraFrame ?? ''}`,
  ].join(' ');
}

function limitLine(limit: { readonly lower: number | null; readonly upper: number | null; readonly effort: number | null; readonly velocity: number | null }): string {
  return `lower=${limit.lower ?? 'null'} upper=${limit.upper ?? 'null'} effort=${limit.effort ?? 'null'} velocity=${limit.velocity ?? 'null'}`;
}

function collisionLine(embodiment: Embodiment, link: string): string {
  const shapes = embodiment.links.find((candidate) => candidate.name === link)?.collisions ?? [];
  return shapes
    .map((shape) => `${shape.name}:${shape.geometry.kind === 'mesh' ? shape.geometry.file : shape.geometry.kind}:${shape.origin.translation.map((part) => part.toFixed(4)).join(',')}:${shape.provenance.file}:${'line' in shape.provenance ? shape.provenance.line : ''}`)
    .sort()
    .join('|');
}

function assumptionKey(assumption: AssumedNumber): string {
  return `${assumption.object}.${assumption.field}`;
}

function assumptionLine(assumption: AssumedNumber): string {
  return `${assumption.value} ${assumption.unit}`;
}

/** Build the snapshot a diff reads. */
export function semanticSnapshot(input: {
  readonly embodiment: Embodiment;
  readonly assumptions?: readonly AssumedNumber[];
  readonly readings?: readonly string[];
}): SemanticSnapshot {
  const frames = new Set<string>();
  for (const link of input.embodiment.links) frames.add(link.name);
  for (const joint of input.embodiment.joints) {
    frames.add(joint.parent);
    frames.add(joint.child);
  }
  for (const tool of input.embodiment.tools) frames.add(tool.frame);
  for (const sensor of input.embodiment.sensors) frames.add(sensor.frame);
  const limits: Record<string, string> = {};
  for (const joint of input.embodiment.joints) {
    if (joint.limits !== null) limits[joint.name] = limitLine(joint.limits);
  }
  const collisions: Record<string, string> = {};
  for (const link of input.embodiment.links) {
    const line = collisionLine(input.embodiment, link.name);
    // A link with no collision data is not a changed face value; a collision that appears or changes
    // is. Keeping the empty entry would make every new frame look like a collision edit.
    if (line !== '') collisions[link.name] = line;
  }
  const assumptions: Record<string, string> = {};
  for (const assumption of input.assumptions ?? []) assumptions[assumptionKey(assumption)] = assumptionLine(assumption);
  return {
    units: input.embodiment.conventions.map(conventionLine).sort(),
    frames: [...frames].sort(),
    limits,
    collisions,
    assumptions,
    readings: [...(input.readings ?? [])],
  };
}

function compareMaps(input: {
  readonly kind: SemanticChangeKind;
  readonly prefix: string;
  readonly before: Readonly<Record<string, string>>;
  readonly after: Readonly<Record<string, string>>;
  readonly corrections: Readonly<Record<string, string>>;
}): readonly SemanticChange[] {
  const keys = new Set([...Object.keys(input.before), ...Object.keys(input.after)]);
  const changes: SemanticChange[] = [];
  for (const key of [...keys].sort()) {
    const before = input.before[key] ?? null;
    const after = input.after[key] ?? null;
    if (before === after) continue;
    const correction = input.corrections[`${input.prefix}:${key}`] ?? null;
    changes.push({
      key: `${input.prefix}:${key}`,
      kind: input.kind,
      before,
      after,
      correction,
      blocking: correction === null || correction.trim() === '',
    });
  }
  return changes;
}

/** Compare two snapshots; a changed value blocks unless the corrections name its key. */
/** The gate a load must pass: a blocked diff names the values that need a stated correction. */
export function loadGate(diff: SemanticDiff): { readonly ok: boolean; readonly sentence: string } {
  return diff.blocked
    ? { ok: false, sentence: `the expanded file changed ${diff.blockedBy.join(', ')} without a stated correction` }
    : { ok: true, sentence: 'the expanded file changes no face value without a correction' };
}

export function diffSemantics(
  before: SemanticSnapshot,
  after: SemanticSnapshot,
  corrections: Readonly<Record<string, string>> = {},
): SemanticDiff {
  const changes: SemanticChange[] = [];
  const unitKey = (line: string): string => line.split(' ').slice(0, 2).join(' ');
  const unitBefore = new Map(before.units.map((line) => [unitKey(line), line]));
  const unitAfter = new Map(after.units.map((line) => [unitKey(line), line]));
  for (const key of [...new Set([...unitBefore.keys(), ...unitAfter.keys()])].sort()) {
    const old = unitBefore.get(key) ?? null;
    const next = unitAfter.get(key) ?? null;
    if (old === next) continue;
    const correction = corrections[`unit:${key}`] ?? null;
    changes.push({ key: `unit:${key}`, kind: 'unit', before: old, after: next, correction, blocking: correction === null || correction.trim() === '' });
  }
  const frameBefore = new Set(before.frames);
  const frameAfter = new Set(after.frames);
  for (const frame of [...new Set([...frameBefore, ...frameAfter])].sort()) {
    if (frameBefore.has(frame) === frameAfter.has(frame)) continue;
    changes.push({
      key: `frame:${frame}`,
      kind: 'frame',
      before: frameBefore.has(frame) ? 'present' : null,
      after: frameAfter.has(frame) ? 'present' : null,
      correction: corrections[`frame:${frame}`] ?? null,
      // A frame appearing or disappearing is structural; it is reported, not a silent face-value edit.
      blocking: false,
    });
  }
  changes.push(...compareMaps({ kind: 'limit', prefix: 'limit', before: before.limits, after: after.limits, corrections }));
  changes.push(...compareMaps({ kind: 'collision', prefix: 'collision', before: before.collisions, after: after.collisions, corrections }));
  changes.push(...compareMaps({ kind: 'assumption', prefix: 'assumption', before: before.assumptions, after: after.assumptions, corrections }));
  if (before.readings.join('\n') !== after.readings.join('\n')) {
    const correction = corrections['reading:plan'] ?? null;
    changes.push({
      key: 'reading:plan',
      kind: 'reading',
      before: before.readings.join('\n'),
      after: after.readings.join('\n'),
      correction,
      blocking: correction === null || correction.trim() === '',
    });
  }
  const blockedBy = changes.filter((change) => change.blocking).map((change) => change.key);
  return { changes, blocked: blockedBy.length > 0, blockedBy, corrections };
}
