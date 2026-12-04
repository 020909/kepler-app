/**
 * Simulator faults, separated from the model's failures (K31 Task 1.6, PushT first).
 *
 * The job writes one audit log per episode (`audit/<label>/pusht-<seed>.jsonl`, by
 * `sim/kepler_audit_pusht.py`). This reads them and flags the episodes where the simulator moved the
 * T on its own:
 *
 *   spawn-overlap  the agent was placed inside the T at reset (gap under the agent's radius by more
 *                  than a pixel), so the solver shoved the block on the first step;
 *   teleport       the T moved more than 20 px in one step while the agent touched it at neither end.
 *
 * The score is then shown twice, as scored and without the flagged episodes, and never only without
 * them. A benchmark with no audit (LIBERO in M1) says the check was not run, never "0 faults".
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export const AGENT_RADIUS_PX = 15;
/** How far inside the T the agent must start to count as spawned overlapping. */
export const OVERLAP_DEPTH_PX = 1;
/** One control step's block travel with no contact that counts as a teleport. */
export const TELEPORT_PX = 20;

export type FaultKind = 'spawn-overlap' | 'teleport';

export interface SimFault {
  readonly seed: number;
  readonly kind: FaultKind;
  /** The step it happened at; 0 is the reset. */
  readonly step: number;
  readonly sentence: string;
}

export interface SimFaultAudit {
  /** False when the run has no audit logs for this model, so nothing was checked. */
  readonly checked: boolean;
  /** Episodes with an audit log. */
  readonly episodes: number;
  /** One entry per flagged episode (its first fault). */
  readonly faults: readonly SimFault[];
  readonly line: string;
  readonly sentence: string;
}

interface AuditLine {
  readonly t: 'reset' | 'step';
  readonly seed?: number | null;
  readonly i?: number;
  readonly gap?: number;
  readonly moved?: number;
  readonly contact?: boolean;
}

/** The first fault in one episode's log, or null. Exported for the synthetic-log tests. */
export function firstFault(lines: readonly AuditLine[], seed: number): SimFault | null {
  for (const line of lines) {
    if (line.t === 'reset' && typeof line.gap === 'number' && line.gap < AGENT_RADIUS_PX - OVERLAP_DEPTH_PX) {
      return {
        seed,
        kind: 'spawn-overlap',
        step: 0,
        sentence: `Seed ${String(seed)}: the agent was placed ${(AGENT_RADIUS_PX - line.gap).toFixed(1)} px inside the T at reset, so the simulator pushed the block before the policy acted.`,
      };
    }
    if (line.t === 'step' && line.contact === false && typeof line.moved === 'number' && line.moved > TELEPORT_PX) {
      return {
        seed,
        kind: 'teleport',
        step: line.i ?? 0,
        sentence: `Seed ${String(seed)}: the T jumped ${line.moved.toFixed(0)} px at step ${String(line.i ?? 0)} with the agent not touching it.`,
      };
    }
  }
  return null;
}

export async function auditSimFaults(folder: string, label = 'a'): Promise<SimFaultAudit> {
  const directory = path.join(folder, 'audit', label);
  const names = (await readdir(directory).catch(() => [] as string[])).filter((name) => /^pusht-\d+\.jsonl$/.test(name));
  if (names.length === 0) {
    return {
      checked: false,
      episodes: 0,
      faults: [],
      line: 'Simulator check not run',
      sentence: 'This benchmark has no simulator audit in this build, so faults in the simulator are not separated from the model’s failures.',
    };
  }
  const faults: SimFault[] = [];
  for (const name of names) {
    const seed = Number(/^pusht-(\d+)\.jsonl$/.exec(name)![1]);
    const text = await readFile(path.join(directory, name), 'utf8');
    const lines = text
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line) as AuditLine);
    const fault = firstFault(lines, seed);
    if (fault !== null) faults.push(fault);
  }
  faults.sort((a, b) => a.seed - b.seed);
  const counts = (['spawn-overlap', 'teleport'] as const)
    .map((kind) => [kind, faults.filter((fault) => fault.kind === kind).length] as const)
    .filter(([, count]) => count > 0)
    .map(([kind, count]) => `${String(count)} ${kind === 'spawn-overlap' ? 'spawned inside the T' : 'teleported'}`);
  return {
    checked: true,
    episodes: names.length,
    faults,
    line: faults.length === 0 ? 'No simulator faults' : `${String(faults.length)} simulator fault${faults.length === 1 ? '' : 's'}`,
    sentence:
      faults.length === 0
        ? `Kepler checked all ${String(names.length)} episodes for the simulator moving the T on its own and found none.`
        : `In ${String(faults.length)} of ${String(names.length)} episodes the simulator moved the T on its own (${counts.join(', ')}); those episodes are shown separately and the score is given both with and without them.`,
  };
}

/** The score with the flagged episodes removed, beside the score as run. Never only the filtered one. */
export function withoutFaults(
  rows: readonly { readonly seed: number | null; readonly success: boolean }[],
  audit: SimFaultAudit,
): { successes: number; episodes: number; removed: number; removedFailures: number } | null {
  if (!audit.checked || audit.faults.length === 0) return null;
  const flagged = new Set(audit.faults.map((fault) => fault.seed));
  const kept = rows.filter((row) => row.seed === null || !flagged.has(row.seed));
  const removed = rows.length - kept.length;
  const removedFailures = rows.filter((row) => row.seed !== null && flagged.has(row.seed) && !row.success).length;
  return { successes: kept.filter((row) => row.success).length, episodes: kept.length, removed, removedFailures };
}
