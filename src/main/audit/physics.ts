/**
 * The physics audit: three ways a simulator, rather than a policy, can be why an episode failed.
 *
 * Each check is arithmetic over the step log, so a reader can open the frame and see the same
 * numbers. None of them is a pass mark: a check that cannot see a fault says so in its own words.
 *
 * - **solver-ejection** — a body moved further in one 1/600 s substep than dynamics allow while one
 *   of its contacts was deeper than the tolerance. The solver resolved a penetration by moving the
 *   body; the policy did not put it there.
 * - **spawned-inside-support** — the cup began the episode already inside the table, the tray or the
 *   floor. Nothing the policy does can recover a start the scene handed it.
 * - **stuck-to-gripper** — the jaws were commanded open, and the cup stayed in contact with a jaw
 *   face for several frames anyway. A hand that will not let go is the simulator's, not the policy's.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { PhysicsLogRow } from '../generate/physics.ts';
import type { PhysicsAudit, PhysicsFlag } from '../../shared/physics-audit.ts';

/** A contact deeper than this is a penetration the solver is resolving, not a resting touch. */
export const EJECTION_DEPTH_M = 0.002;
/** A body that moves this far in one substep without a command is being moved by the solver. */
export const EJECTION_MOVE_M = 0.003;
/** A cup that starts this far inside its support was spawned there, not placed there. */
export const SPAWN_DEPTH_M = 0.001;
/** Near the published 1.745 rad opening: the jaws are being commanded to let go. */
export const JAW_OPEN_COMMAND = 1.4;
/** A jaw contact this many frames after the open command is a hand that did not let go. */
export const STUCK_FRAMES = 5;

const SUPPORTS = /^(table|drawer|tray|floor)/;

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
          detail: `${row.phase} episode ${row.episode}, frame ${row.frame}: the simulator moved ${event.body} ${(event.distanceM * 1000).toFixed(1)} mm in one substep out of ${event.withBody ?? 'another body'} (penetration ${(Math.abs(event.penetrationM) * 1000).toFixed(1)} mm)`,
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
          detail: `${row.phase} episode ${row.episode}, frame ${row.frame}: the solver reported ${WARNING_NAMES[warning] ?? `warning ${warning}`}, so its constraint buffer was exhausted and a body can be ejected rather than resolved`,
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
          detail: `${current.phase} episode ${current.episode}, frame ${current.frame}: the cup moved ${(current.maxSubstepMoveM * 1000).toFixed(1)} mm in one substep while ${(Math.abs(depth) * 1000).toFixed(1)} mm inside ${body ?? 'a body'} (normal force ${force.toFixed(1)} N; ${(frameMove * 1000).toFixed(1)} mm over the frame)`,
          evidence: { substepMoveM: current.maxSubstepMoveM, penetrationM: current.maxContactDepthM, frameMoveM: frameMove, body, normalForceN: force, source: 'step-arithmetic' },
        };
      }
    }

    if (found !== null) flags.push(found);
  }
  return flags;
}

/** The cup starting inside the table, the tray or the floor, one flag per episode. */
export function spawnedInsideSupport(rows: readonly PhysicsLogRow[]): PhysicsFlag[] {
  const flags: PhysicsFlag[] = [];
  for (const list of group(rows).values()) {
    const reset = list.find((row) => row.frame === -1);
    if (reset === undefined) continue;
    const inside = reset.contacts.find((contact) => contact.dist <= -SPAWN_DEPTH_M && (SUPPORTS.test(contact.bodyA) || SUPPORTS.test(contact.bodyB)));
    if (inside === undefined) continue;
    const body = SUPPORTS.test(inside.bodyA) ? inside.bodyA : inside.bodyB;
    flags.push({
      check: 'spawned-inside-support',
      phase: reset.phase,
      episode: reset.episode,
      frame: -1,
      detail: `${reset.phase} episode ${reset.episode} began with the cup ${(Math.abs(inside.dist) * 1000).toFixed(1)} mm inside ${body}, so the first frame is already a penetration the policy did not cause`,
      evidence: { penetrationM: inside.dist, body, geomA: inside.geomA, geomB: inside.geomB, source: 'reset-contacts' },
    });
  }
  return flags;
}

/**
 * A cup that follows the tool after the jaws were commanded open.
 *
 * Contact alone is not the signal: a cup released into a narrow tray can brush an open jaw for a few
 * frames, and calling that a simulator fault would put a policy's failure in the simulator's column.
 * The signal is motion — the tool retreats and the cup goes with it, staying at the same small
 * distance — which is a hand that did not let go.
 */
export function stuckToGripper(rows: readonly PhysicsLogRow[]): PhysicsFlag[] {
  const flags: PhysicsFlag[] = [];
  for (const list of group(rows).values()) {
    let closed = false;
    let follow = 0;
    let firstOpen: PhysicsLogRow | null = null;
    let previous: PhysicsLogRow | null = null;
    for (const row of list) {
      if (row.frame < 0) {
        previous = row;
        continue;
      }
      const jaw = row.action[5] ?? 0;
      if (jaw <= 0.2) {
        closed = true;
        follow = 0;
        firstOpen = null;
        previous = row;
        continue;
      }
      if (!closed || jaw < JAW_OPEN_COMMAND) {
        previous = row;
        continue;
      }
      if (firstOpen === null) firstOpen = row;
      if (previous !== null) {
        const toolMove = distance(row.tool, previous.tool);
        const cupMove = distance(row.cup, previous.cup);
        const gap = distance(row.cup, row.tool);
        if (toolMove >= 0.002 && gap <= 0.09 && cupMove >= 0.5 * toolMove) follow += 1;
        else follow = 0;
      }
      if (follow >= STUCK_FRAMES) {
        flags.push({
          check: 'stuck-to-gripper',
          phase: row.phase,
          episode: row.episode,
          frame: firstOpen.frame,
          detail: `${row.phase} episode ${row.episode}: the jaws were commanded open at frame ${firstOpen.frame} and the cup followed the tool for ${follow} frames, staying ${(distance(row.cup, row.tool) * 1000).toFixed(0)} mm from it (frame ${row.frame}), so the hand did not let go`,
          evidence: { firstOpenFrame: firstOpen.frame, lastFrame: row.frame, followFrames: follow, gapM: distance(row.cup, row.tool), jawCommand: jaw, source: 'follows-tool-after-open' },
        });
        break;
      }
      previous = row;
    }
  }
  return flags;
}

interface ReadRows {
  readonly rows: PhysicsLogRow[];
  readonly files: number;
  /** The episode's own outcome, from its header line. Absent in logs written before outcomes. */
  readonly outcomes: ReadonlyMap<string, boolean>;
}

async function readRows(folder: string): Promise<ReadRows> {
  const names = await readdir(folder).catch(() => [] as string[]);
  const files = names.filter((name) => name.endsWith('.jsonl')).sort();
  const rows: PhysicsLogRow[] = [];
  const outcomes = new Map<string, boolean>();
  for (const name of files) {
    const text = await readFile(path.join(folder, name), 'utf8');
    for (const line of text.split('\n')) {
      if (line.trim() === '') continue;
      const parsed = JSON.parse(line) as PhysicsLogRow & { readonly kind?: string; readonly succeeded?: boolean };
      if (parsed.kind === 'episode') {
        outcomes.set(`${parsed.phase}:${parsed.episode}`, parsed.succeeded === true);
        continue;
      }
      rows.push(parsed);
    }
  }
  return { rows, files: files.length, outcomes };
}

/** A flag counts only when the episode actually failed: a successful run has no failure to blame. */
function failedOnly(flags: readonly PhysicsFlag[], outcomes: ReadonlyMap<string, boolean>): PhysicsFlag[] {
  return flags.filter((flag) => outcomes.get(`${flag.phase}:${flag.episode}`) !== true);
}

/** Every step log under a run's physics folder, checked by all three audits. */
export async function auditPhysics(folder: string): Promise<PhysicsAudit> {
  const { rows, files, outcomes } = await readRows(folder);
  if (files === 0) {
    return { checked: 0, flags: [], sentence: 'no physics step log was written, so no physics audit was run' };
  }
  const ejections = failedOnly(solverEjections(rows), outcomes);
  const spawned = failedOnly(spawnedInsideSupport(rows), outcomes);
  const stuck = failedOnly(stuckToGripper(rows), outcomes);
  const flags = [...ejections, ...spawned, ...stuck];
  const episodes = group(rows).size;
  const failed = [...outcomes.values()].filter((ok) => !ok).length;
  const frames = rows.filter((row) => row.frame >= 0).length;
  const sentence =
    failed === 0
      ? `no failures to audit in ${episodes} physics episodes (${frames} frames): all ${episodes} succeeded`
      : flags.length === 0
        ? `no simulator fault in ${failed} failed episode${failed === 1 ? '' : 's'} of ${episodes} (${frames} frames): 0 ejections, 0 spawned inside a support, 0 stuck to the gripper, so those failures are the policy's`
        : `${flags.length} simulator fault${flags.length === 1 ? '' : 's'} in ${failed} failed episode${failed === 1 ? '' : 's'} of ${episodes} (${frames} frames): ${ejections.length} ejection${ejections.length === 1 ? '' : 's'}, ${spawned.length} spawned inside a support, ${stuck.length} stuck to the gripper; the first is ${flags[0]?.detail ?? 'unnamed'}`;
  return { checked: episodes, flags, sentence };
}

/** The old name, kept so a caller that only wants the ejection count does not have to change. */
export async function auditSolverEjection(folder: string): Promise<PhysicsAudit> {
  const { rows, files, outcomes } = await readRows(folder);
  if (files === 0) {
    return { checked: 0, flags: [], sentence: 'no physics step log was written, so no solver ejection was looked for' };
  }
  const flags = failedOnly(solverEjections(rows), outcomes);
  const episodes = group(rows).size;
  return {
    checked: episodes,
    flags,
    sentence:
      flags.length === 0
        ? `no solver ejection in ${episodes} physics episodes`
        : `${flags.length} of ${episodes} physics episodes show the solver moving a body out of another; the first is ${flags[0]?.detail ?? 'unnamed'}`,
  };
}
