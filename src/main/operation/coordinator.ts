/**
 * One investigation, several jobs.
 *
 * A single loop is the right shape for a question one reader can answer. An investigation is not
 * that: the dataset lane, the simulation lane, the measurement lane and the patch lane read different
 * records, and one model holding all four briefs spends its context switching between them. So the
 * coordinator starts each job as its own run, with its own remit and its own record, and merges the
 * outcomes in the order it planned them.
 *
 * What it must never do is multiply the bound. Every lane draws rounds, calls and wall-clock time
 * from **one** `RunBudget`; a stop on the parent reaches every child through the signal they were
 * started with; and a lane that finishes first does not move another lane's place in the merge. Those
 * three facts are the whole of the coordination, and each has a test that would fail if it were
 * merely a comment.
 */
import { randomUUID } from 'node:crypto';
import type { ProjectPolicy } from '../../shared/ai.ts';
import type { TranscriptEntry } from '../../shared/code.ts';
import type {
  OperationLaneResult,
  OperationRoleId,
  OperationRun,
  OperationRunState,
} from '../../shared/operation.ts';
import { OPERATION_LIMITS, RUN_END_KIND, RUN_START_KIND, laneResultsOf } from '../../shared/operation.ts';
import type { TranscriptStore } from '../transcript/index.ts';
import { RunBudget } from './budget.ts';
import { OPERATION_ROLES, LANES_MAX, LANES_PARALLEL, roleOf, toolsForRole } from './roles.ts';
import { readOperationRun, startOperationRun, type OperationRunDeps } from './runtime.ts';
import type { AgentTool } from './tools.ts';

/** The coordinated investigation's own ceilings. The rounds are shared, not per lane. */
export const COORDINATED_LIMITS = {
  /** Tool calls across every lane. */
  calls: 16,
  /** Wall-clock milliseconds for the whole investigation. */
  ms: 5 * 60_000,
} as const;

export interface CoordinatedStartRequest {
  readonly prompt: string;
  readonly root: string | null;
  /** The lanes, in the order their outcomes must merge; at most `LANES_MAX`, no repeats. */
  readonly roles: readonly OperationRoleId[];
  /** Two lanes at a time rather than one. The merge order is the plan's either way. */
  readonly parallel?: boolean;
  readonly history?: Parameters<typeof startOperationRun>[0]['history'];
  readonly mode?: Parameters<typeof startOperationRun>[0]['mode'];
  readonly rules?: string | null;
  readonly approvals?: 'ask' | 'auto';
}

export interface CoordinatedRun extends OperationRun {
  readonly lanes: readonly OperationLaneResult[];
}

export interface StartedCoordinatedRun {
  readonly id: string;
  readonly done: Promise<CoordinatedRun>;
  /** Stops every lane, including one that has not started yet. */
  cancel(): void;
  /** Stops one lane by its place in the plan; `false` when that lane already ended. */
  cancelLane(index: number): boolean;
}

/** The model and record a coordinated run needs; the same deps a single run takes. */
export type CoordinatorDeps = OperationRunDeps & {
  readonly transcript: TranscriptStore;
  readonly policy: ProjectPolicy;
  readonly tools: readonly AgentTool[];
};

function sentenceFor(state: OperationRunState, lanes: readonly OperationLaneResult[]): string {
  const answered = lanes.filter((lane) => lane.state === 'answered').length;
  const capped = lanes.filter((lane) => lane.state === 'capped').length;
  const cancelled = lanes.filter((lane) => lane.state === 'cancelled').length;
  const failed = lanes.filter((lane) => lane.state === 'failed').length;
  const counted = [
    `${String(answered)} of ${String(lanes.length)} lanes answered`,
    capped === 0 ? null : `${String(capped)} capped`,
    cancelled === 0 ? null : `${String(cancelled)} stopped`,
    failed === 0 ? null : `${String(failed)} failed`,
  ].filter((one): one is string => one !== null);
  const start = state === 'cancelled' ? 'the investigation was stopped' : 'the investigation finished';
  const linked = lanes.every((lane) => lane.runId !== '');
  return `${start}: ${counted.join(', ')}; ${linked ? "every lane's own record is linked from this one" : 'a lane stopped before it ran has no record of its own'}`;
}

/** The parent's rows: a header with the plan, and one end row carrying the merged outcomes. */
export function readCoordinatedRun(transcript: TranscriptStore, runId: string): CoordinatedRun | null {
  const run = readOperationRun(transcript, runId);
  if (run === null) return null;
  const ends = run.entries.filter((entry) => entry.kind === RUN_END_KIND);
  const last = ends[ends.length - 1];
  const lanes = last === undefined ? [] : laneResultsOf(last);
  return { ...run, lanes };
}

export function startCoordinatedRun(request: CoordinatedStartRequest, deps: CoordinatorDeps): StartedCoordinatedRun {
  const roles = request.roles;
  if (roles.length === 0) throw new Error('a coordinated run needs at least one lane');
  if (roles.length > LANES_MAX) throw new Error(`a coordinated run takes at most ${String(LANES_MAX)} lanes`);
  if (new Set(roles).size !== roles.length) throw new Error('a coordinated run cannot plan the same lane twice');
  for (const role of roles) if (!(role in OPERATION_ROLES)) throw new Error(`there is no lane called ${String(role)}`);

  const id = `c-${randomUUID()}`;
  const controller = new AbortController();
  const now = deps.now ?? ((): Date => new Date());
  const producer = 'typed-operation' as const;
  const append = (kind: Parameters<TranscriptStore['append']>[0]['kind'], say: string, data: Record<string, unknown> = {}): TranscriptEntry => {
    const entry = deps.transcript.append({ runId: id, kind, say, data, at: now().toISOString() });
    deps.onEntry?.(entry);
    return entry;
  };

  const parallel = request.parallel === true;
  append(RUN_START_KIND, `investigation started: ${request.prompt}`, {
    prompt: request.prompt,
    root: request.root,
    provider: deps.provider?.name ?? 'none',
    model: deps.provider?.model ?? 'none',
    producer,
    claimable: true,
    ceiling: deps.policy.ceiling,
    lanes: [...roles],
    parallel,
  });

  /**
   * One pool for the whole investigation. The rounds are not split per lane: a lane that needs the
   * pool's last round may take it, and a lane that finds the pool empty ends with the pool's own
   * sentence. Splitting the rounds as well would make the pool unable to bind first, so the pool is
   * the only iteration ceiling and `tests/operation-coordinator.test.ts` fails if it is removed.
   */
  const totalRounds = deps.limits?.iterations ?? OPERATION_LIMITS.iterations;
  const budget = new RunBudget({
    iterations: totalRounds,
    calls: COORDINATED_LIMITS.calls,
    ms: COORDINATED_LIMITS.ms,
    ...(deps.millis === undefined ? {} : { now: deps.millis }),
  });
  const results: (OperationLaneResult | null)[] = roles.map(() => null);
  const handles = new Map<number, ReturnType<typeof startOperationRun>>();
  /** Lanes stopped while they were still queued; a running lane is stopped through its handle. */
  const stopped = new Set<number>();

  const runLane = async (index: number): Promise<void> => {
    const roleId = roles[index]!;
    const role = roleOf(roleId);
    if (controller.signal.aborted || stopped.has(index)) {
      results[index] = {
        index,
        role: roleId,
        runId: '',
        state: 'cancelled',
        answer: 'the investigation was stopped before this lane ran',
        calls: 0,
        allows: [...role.allows],
      };
      return;
    }
    const laneTools = toolsForRole(role, deps.tools);
    const handle = startOperationRun(
      {
        prompt: `${request.prompt}\n\n## Your lane: ${role.title}\n\n${role.brief}`,
        root: request.root,
        runId: `${id}:lane-${String(index)}`,
        ...(request.history === undefined ? {} : { history: request.history }),
        ...(request.mode === undefined ? {} : { mode: request.mode }),
        ...(request.rules === undefined ? {} : { rules: request.rules }),
        ...(request.approvals === undefined ? {} : { approvals: request.approvals }),
      },
      {
        provider: deps.provider,
        tools: laneTools,
        transcript: deps.transcript,
        policy: deps.policy,
        budget,
        signal: controller.signal,
        role,
        laneIndex: index,
        ...(deps.limits === undefined ? {} : { limits: deps.limits }),
        ...(deps.onEntry === undefined ? {} : { onEntry: deps.onEntry }),
        ...(deps.approve === undefined ? {} : { approve: deps.approve }),
        ...(deps.onDelta === undefined ? {} : { onDelta: deps.onDelta }),
        ...(deps.onThinking === undefined ? {} : { onThinking: deps.onThinking }),
      },
    );
    handles.set(index, handle);
    const lane = await handle.done;
    const last = lane.entries.filter((entry) => entry.kind === RUN_END_KIND).at(-1);
    results[index] = {
      index,
      role: roleId,
      runId: handle.id,
      state: lane.state,
      answer: last?.say ?? '',
      calls: lane.entries.filter((entry) => entry.kind === 'operation').length,
      allows: [...role.allows],
    };
    handles.delete(index);
  };

  const done = (async (): Promise<CoordinatedRun> => {
    const wave = parallel ? LANES_PARALLEL : 1;
    for (let at = 0; at < roles.length; at += wave) {
      const group = Array.from({ length: Math.min(wave, roles.length - at) }, (_unused, offset) => at + offset);
      await Promise.all(group.map(runLane));
    }
    const lanes = results.map(
      (one, index): OperationLaneResult =>
        one ?? {
          index,
          role: roles[index]!,
          runId: '',
          state: 'cancelled',
          answer: 'the investigation ended before this lane ran',
          calls: 0,
          allows: [...roleOf(roles[index]!).allows],
        },
    );
    const cancelled = controller.signal.aborted || lanes.every((lane) => lane.state === 'cancelled');
    const answered = lanes.some((lane) => lane.state === 'answered');
    const failed = lanes.every((lane) => lane.state === 'failed');
    const state: OperationRunState = cancelled ? 'cancelled' : answered ? 'answered' : failed ? 'failed' : 'capped';
    append(RUN_END_KIND, sentenceFor(state, lanes), { state, lanes, parallel });
    const run = readCoordinatedRun(deps.transcript, id);
    if (run === null) throw new Error(`the record lost the investigation ${id}`);
    return run;
  })().catch((error: unknown): CoordinatedRun => {
    const detail = error instanceof Error ? error.message : String(error);
    append(RUN_END_KIND, `the coordinator itself failed: ${detail}`, { state: 'failed', lanes: results.filter((one) => one !== null) });
    const run = readCoordinatedRun(deps.transcript, id);
    if (run !== null) return run;
    throw error;
  });

  return {
    id,
    done,
    cancel: () => {
      if (!controller.signal.aborted) controller.abort();
    },
    cancelLane: (index: number): boolean => {
      if (!Number.isInteger(index) || index < 0 || index >= roles.length) return false;
      if (results[index] !== null) return false;
      const handle = handles.get(index);
      if (handle !== undefined) {
        handle.cancel();
        return true;
      }
      /** A queued lane has no handle yet; it must not start after its Stop was pressed. */
      stopped.add(index);
      return true;
    },
  };
}

