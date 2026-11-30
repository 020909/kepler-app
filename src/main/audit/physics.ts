/**
 * The solver-ejection check.
 *
 * A physics episode can fail because the policy let go of the cup, or because the solver pushed the
 * cup out of the drawer it was already inside. Those are different facts about the world, and only
 * the second one is the simulator's fault — which is the distinction this product exists to record.
 *
 * The check is arithmetic over the step log: a frame where the cup moved further than the dynamics
 * allow while one of its contacts was deeper than the tolerance is the solver resolving a
 * penetration by moving a body, not a body moving on its own. The backend records the same event at
 * the substep it happened; this reads both and reports the first one per episode.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { PhysicsLogRow } from '../generate/physics.ts';
import type { PhysicsAudit, PhysicsFlag } from '../../shared/physics-audit.ts';

/** A contact deeper than this is a penetration the solver is resolving, not a resting touch. */
export const EJECTION_DEPTH_M = 0.002;
/** A body that moves this far in one frame without a command is being moved by the solver. */
export const EJECTION_MOVE_M = 0.003;

const WARNING_NAMES = [
  'inertia',
  'contact-full',
  'constraint-full',
  'geometric-full',
  'bad-position',
  'bad-velocity',
  'bad-acceleration',
  'user',
] as const;

function distance(a: readonly number[], b: readonly number[]): number {
  return Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
}

function depthOf(row: PhysicsLogRow): { depth: number; body: string | null; force: number } {
  let depth = 0;
  let body: string | null = null;
  let force = 0;
  for (const contact of row.contacts) {
    if (contact.dist < depth) {
      depth = contact.dist;
      body = contact.bodyA === 'cup' ? contact.bodyB : contact.bodyA;
    }
    force = Math.max(force, contact.force[0] ?? 0);
  }
  return { depth, body, force };
}

function group(rows: readonly PhysicsLogRow[]): Map<string, PhysicsLogRow[]> {
  const groups = new Map<string, PhysicsLogRow[]>();
  for (const row of rows) {
    const key = `${row.phase}:${row.episode}`;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  for (const list of groups.values()) list.sort((a, b) => a.frame - b.frame);
  return groups;
}

/** The first ejection in each episode, or none. Pure, so a test can hand it a synthetic log. */
export function solverEjections(rows: readonly PhysicsLogRow[]): PhysicsFlag[] {
  const flags: PhysicsFlag[] = [];
  for (const list of group(rows).values()) {
    const first = list[0];
    if (first === undefined) continue;
    if (!list.some((row) => row.frame >= 0)) continue;
    let found: PhysicsFlag | null = null;

    for (const row of list) {
      if (found !== null) break;
      const event = row.events[0];
      if (event !== undefined) {
        found = {
          check: 'solver-ejection',
          phase: row.phase,
          episode: row.episode,
          frame: row.frame,
          detail: `episode ${row.episode}, frame ${row.frame}: the simulator moved ${event.body} ${(event.distanceM * 1000).toFixed(1)} mm in one substep out of ${event.withBody ?? 'another body'} (penetration ${(Math.abs(event.penetrationM) * 1000).toFixed(1)} mm)`,
          evidence: { ...event, source: 'backend-event' },
        };
        break;
      }
      const warning = row.solver.warningsDelta.findIndex((count, index) => count > 0 && index <= 3);
      if (warning !== -1) {
        found = {
          check: 'solver-ejection',
          phase: row.phase,
          episode: row.episode,
          frame: row.frame,
          detail: `episode ${row.episode}, frame ${row.frame}: the solver reported ${WARNING_NAMES[warning] ?? `warning ${warning}`}, so its constraint buffer was exhausted and a body can be ejected rather than resolved`,
          evidence: { warning, warningsDelta: row.solver.warningsDelta, ncon: row.solver.ncon, nefc: row.solver.nefc, source: 'solver-warning' },
        };
        break;
      }
    }

    for (let index = 1; index < list.length && found === null; index += 1) {
      const previous = list[index - 1];
      const current = list[index];
      if (previous === undefined || current === undefined) continue;
      const frameMove = distance(current.cup, previous.cup);
      const { depth, body, force } = depthOf(current);
      /**
       * The substep, not the frame. A cup released 25 mm above a tray legitimately falls 10 mm in a
       * frame, and flagging that would call every release a simulator fault; the same fall is half a
       * millimetre in a substep. Only a move that is large for one substep is the solver's.
       */
      if (current.maxSubstepMoveM >= EJECTION_MOVE_M && current.maxContactDepthM <= -EJECTION_DEPTH_M) {
        found = {
          check: 'solver-ejection',
          phase: current.phase,
          episode: current.episode,
          frame: current.frame,
          detail: `episode ${current.episode}, frame ${current.frame}: the cup moved ${(current.maxSubstepMoveM * 1000).toFixed(1)} mm in one substep while ${(Math.abs(depth) * 1000).toFixed(1)} mm inside ${body ?? 'a body'} (normal force ${force.toFixed(1)} N; ${(frameMove * 1000).toFixed(1)} mm over the frame)`,
          evidence: { substepMoveM: current.maxSubstepMoveM, penetrationM: current.maxContactDepthM, frameMoveM: frameMove, body, normalForceN: force, source: 'step-arithmetic' },
        };
      }
    }

    if (found !== null) flags.push(found);
  }
  return flags;
}

/** Every step log under a run's physics folder, checked. */
export async function auditSolverEjection(folder: string): Promise<PhysicsAudit> {
  const names = await readdir(folder).catch(() => [] as string[]);
  const files = names.filter((name) => name.endsWith('.jsonl')).sort();
  if (files.length === 0) {
    return { checked: 0, flags: [], sentence: 'no physics step log was written, so no solver ejection was looked for' };
  }
  const rows: PhysicsLogRow[] = [];
  for (const name of files) {
    const text = await readFile(path.join(folder, name), 'utf8');
    for (const line of text.split('\n')) {
      if (line.trim() === '') continue;
      rows.push(JSON.parse(line) as PhysicsLogRow);
    }
  }
  const flags = solverEjections(rows);
  const episodes = group(rows).size;
  const frames = rows.filter((row) => row.frame >= 0).length;
  const sentence =
    flags.length === 0
      ? `no solver ejection in ${episodes} physics episodes (${frames} frames): the simulator did not move a body out of another, so any failure here is the policy's`
      : `${flags.length} of ${episodes} physics episodes show the solver moving a body out of another (${frames} frames checked); the first is ${flags[0]?.detail ?? 'unnamed'}`;
  return { checked: episodes, flags, sentence };
}
