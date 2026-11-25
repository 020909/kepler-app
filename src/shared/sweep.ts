/**
 * A sweep: one question asked N times with one knob moved, and the arithmetic that decides what it
 * answered.
 *
 * A sweep is a **definition** rather than a cache of runs. It names the attempt it starts from, the
 * knobs and the values they take, the metric and which way is better, and the rule that stops it
 * early — because a sweep that only existed as the rows it produced could not be edited, re-run, or
 * read later by somebody who wanted to know what was asked.
 *
 * Three honesty rules live here rather than in a surface, because a surface cannot enforce them:
 *
 * - A metric with no direction is **refused** for comparison. "Whichever is bigger" is an assumption
 *   about whether coverage or loss is the number, and the record states which it is or says nothing.
 * - A run that failed is a **failed row**, never a missing one: a sweep that quietly loses its
 *   failures reports the best of the survivors as if it were the best of the attempts.
 * - A sweep states the **GPU sessions it spent**, because it is the one object in this product that
 *   spends a person's quota N times without being asked N times.
 */
import type { FitRequest } from '../main/fit/index.ts';

/** Which way is better. `none` is a statement, not a default: it means the metric cannot be compared. */
export type MetricDirection = 'higher' | 'lower' | 'none';

export interface SweepMetric {
  /** The field a run reports, in the words the record uses: `coverage`. */
  readonly name: string;
  readonly direction: MetricDirection;
}

/** A knob and the values to try. Values are numbers, because a sweep compares runs, not shapes. */
export interface SweepKnob {
  readonly name: SweepKnobName;
  readonly values: readonly number[];
}

/** The knobs a fit request actually has. A knob that is not one of these would be a wish. */
export type SweepKnobName = 'episodes' | 'epochs';

export const SWEEP_KNOBS: readonly SweepKnobName[] = ['episodes', 'epochs'];

/** When to stop asking. `all` asks everything the knobs expand to, which the cap still bounds. */
export type SweepStop =
  | { readonly kind: 'all' }
  | { readonly kind: 'max-runs'; readonly runs: number }
  | { readonly kind: 'until-worse-than-best'; readonly by: number };

export interface SweepDefinition {
  readonly id: string;
  readonly name: string;
  /** The attempt a sweep starts from: every field the runs do not vary. */
  readonly base: FitRequest;
  readonly knobs: readonly SweepKnob[];
  readonly metric: SweepMetric;
  readonly stop: SweepStop;
  readonly createdAt: string;
}

/** One run of a sweep: an ordinary attempt, with the values it was given and what came back. */
export interface SweepRun {
  readonly attemptId: string;
  /** The knob values this run was asked for, so the row says what it was without the definition. */
  readonly values: Readonly<Record<string, number>>;
  readonly state: string;
  /** The metric as measured, or null when the run produced nothing to compare. */
  readonly metric: number | null;
  /** Why the run stopped, failed or was not scored, in the sentence a person reads. */
  readonly reason: string | null;
  readonly recordedAt: string;
  /** True when this run was submitted to a GPU, so the count in the record is the quota spent. */
  readonly gpu: boolean;
}

export interface SweepRecord {
  readonly definition: SweepDefinition;
  readonly runs: readonly SweepRun[];
  /** Why the sweep stopped before its last plan, when it did. Null when it asked every plan. */
  readonly stoppedEarly: string | null;
}

/** Hard cap on plans, so a definition with three knobs and ten values each stays a sweep. */
export const MAX_PLANS = 24;

/**
 * Every combination the knobs name, in the order the definition lists them.
 *
 * The cap is not a silent truncation: exceeding it is a refusal naming the count, because a sweep
 * that ran 24 of 1000 runs and said "done" would be the worst kind of quiet.
 */
export function expand(definition: SweepDefinition): Record<string, number>[] {
  const plans: Record<string, number>[] = [{}];
  for (const knob of definition.knobs) {
    if (knob.values.length === 0) {
      throw new Error(`the knob ${knob.name} lists no values, so this sweep would ask nothing`);
    }
    const next: Record<string, number>[] = [];
    for (const plan of plans) {
      for (const value of knob.values) next.push({ ...plan, [knob.name]: value });
    }
    plans.length = 0;
    plans.push(...next);
  }
  if (plans.length > MAX_PLANS) {
    throw new Error(
      `these knobs expand to ${plans.length} runs and a sweep asks at most ${MAX_PLANS}: narrow the values rather than spending somebody's quota on a number nobody read`,
    );
  }
  return plans;
}

/** The request one run makes: the base with the plan's knobs applied. */
export function requestFor(definition: SweepDefinition, plan: Readonly<Record<string, number>>): FitRequest {
  const episodes = plan['episodes'];
  const epochs = plan['epochs'];
  return {
    ...definition.base,
    episodes: episodes ?? definition.base.episodes,
    epochs: epochs ?? definition.base.epochs,
  };
}

/**
 * Whether the comparison can be made at all.
 *
 * A sweep whose metric has no direction is refused by naming what would fix it: the record has to say
 * whether `coverage` is better high or low before two runs of it mean anything.
 */
export function comparisonRefusal(definition: SweepDefinition): string | null {
  if (definition.metric.direction === 'none') {
    return `the metric ${definition.metric.name} has no direction, so no run of this sweep can be called better than another: say whether ${definition.metric.name} is better higher or lower`;
  }
  if (definition.knobs.length === 0) {
    return 'this sweep moves no knob, so every run would ask the same question';
  }
  return null;
}

/** Whether a measured number beats the best so far, under the metric's direction. */
export function beats(direction: MetricDirection, candidate: number, best: number): boolean {
  if (direction === 'none') return false;
  return direction === 'higher' ? candidate > best : candidate < best;
}

/** The best run that produced a metric, or null when nothing did. */
export function winnerOf(definition: SweepDefinition, runs: readonly SweepRun[]): SweepRun | null {
  const measured = runs.filter((run): run is SweepRun & { metric: number } => run.metric !== null);
  if (measured.length === 0 || definition.metric.direction === 'none') return null;
  return measured.reduce((best, run) =>
    beats(definition.metric.direction, run.metric, best.metric) ? run : best,
  );
}

/** How many runs a sweep may make, from its stop rule and its plans. */
export function runLimit(definition: SweepDefinition, plans: number): number {
  if (definition.stop.kind === 'max-runs') return Math.min(plans, Math.max(1, definition.stop.runs));
  return plans;
}

/** The GPU sessions the runs so far have spent, which is the number a sweep owes the record. */
export function gpuSessions(runs: readonly SweepRun[]): number {
  return runs.filter((run) => run.gpu).length;
}

/** `2 of 3 runs · best 0.0570 at episodes 10 · 2 GPU sessions · stopped at the cap`. */
export function sweepSentence(record: SweepRecord): string {
  const { definition, runs } = record;
  const measured = runs.filter((run) => run.metric !== null).length;
  const failed = runs.filter((run) => run.metric === null).length;
  const gpu = gpuSessions(runs);
  const parts: string[] = [`${runs.length} of ${expand(definition).length} runs`];
  const winner = winnerOf(definition, runs);
  if (winner !== null) {
    const at = Object.entries(winner.values)
      .map(([name, value]) => `${name} ${value}`)
      .join(', ');
    parts.push(`best ${winner.metric!.toFixed(4)} at ${at === '' ? 'the base' : at}`);
  } else if (definition.metric.direction === 'none') {
    parts.push(`no winner: ${definition.metric.name} has no direction`);
  } else if (runs.length > 0) {
    parts.push(`no winner: ${failed} of ${runs.length} runs reported no ${definition.metric.name}`);
  }
  if (failed > 0 && measured > 0) parts.push(`${failed} failed and are rows rather than gaps`);
  parts.push(`${gpu} ${gpu === 1 ? 'GPU session' : 'GPU sessions'}`);
  if (record.stoppedEarly !== null) parts.push(`stopped early: ${record.stoppedEarly}`);
  return parts.join(' · ');
}

/**
 * Why a sweep should stop, given what has been measured so far.
 *
 * The `until-worse-than-best` rule is stated as a distance from the best run rather than as a run
 * count, because "worse than the best by this much" is the reason a person actually has in mind, and
 * a rule that cannot say why it stopped is a rule nobody can audit.
 */
export function stopReason(
  definition: SweepDefinition,
  runs: readonly SweepRun[],
  asked: number,
  limit: number,
): string | null {
  if (asked >= limit) {
    return definition.stop.kind === 'max-runs' ? `the cap of ${limit} runs` : null;
  }
  if (definition.stop.kind === 'until-worse-than-best') {
    const best = winnerOf(definition, runs);
    const last = runs[runs.length - 1];
    if (best !== null && last !== undefined && last.metric !== null && last !== best) {
      const gap = definition.metric.direction === 'higher' ? best.metric! - last.metric : last.metric - best.metric!;
      if (gap >= definition.stop.by) {
        return `the last run came in ${gap.toFixed(4)} worse than the best, past the ${definition.stop.by.toFixed(4)} this sweep allows`;
      }
    }
  }
  return null;
}
