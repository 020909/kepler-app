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
 *
 * Two more rules arrived with the polish, and both are here rather than in the panel:
 *
 * - The metric a sweep ranks by is one of a **catalog**, and its direction is the catalog's, not a
 *   choice made per sweep. `coverage` is measured by driving the checkpoint and is better high;
 *   `loss` is reported by the fit's own training history and is better low. Coverage is not special
 *   and nothing here assumes it.
 * - A trial is **pruned** only from a probe it reported itself, at the step the definition names and
 *   against the incumbent that was winning when it was asked. A trial with no probe is undecided,
 *   never pruned, because a prune is a claim about a measurement and not a hope about a trend.
 */
import type { FitRequest } from '../main/fit/index.ts';
import type { SequenceState } from './seq.ts';

/** Which way is better. `none` is a statement, not a default: it means the metric cannot be compared. */
export type MetricDirection = 'higher' | 'lower' | 'none';

export interface SweepMetric {
  /** The field a run reports, in the words the record uses: `coverage`. */
  readonly name: string;
  readonly direction: MetricDirection;
}

/** Where a metric's number comes from, which decides whether it has intermediate probes at all. */
export type MetricSource = 'measured' | 'reported';

export interface MetricChoice extends SweepMetric {
  readonly source: MetricSource;
  /** What reading the number means, in the words a person reads beside the choice. */
  readonly note: string;
}

/**
 * The metrics this build can rank a sweep by.
 *
 * A catalog rather than a free text field, because the direction belongs to the quantity: a sweep
 * that let a person type `loss` and choose "higher is better" would compare runs by whichever arrow
 * was on screen. Anything not listed is refused by name.
 */
export const SWEEP_METRICS: readonly MetricChoice[] = [
  {
    name: 'coverage',
    direction: 'higher',
    source: 'measured',
    note: 'the mean coverage the checkpoint scored over the episodes it drove',
  },
  {
    name: 'loss',
    direction: 'lower',
    source: 'reported',
    note: 'the last training loss the fit recorded in its own checkpoint history',
  },
];

/** The catalog entry for a name, or null when this build cannot read that metric. */
export function metricChoice(name: string): MetricChoice | null {
  return SWEEP_METRICS.find((choice) => choice.name === name) ?? null;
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

/**
 * When a trial is abandoned because it already lost.
 *
 * `at` is the step of the trial's own report the rule reads, and `below-incumbent` means the probe
 * at that step is already worse than the run it was trying to beat. The rule is stated as a step and
 * an incumbent rather than as a patience counter because those are the two facts a reader needs to
 * check the call afterwards.
 */
export interface SweepPrune {
  readonly kind: 'below-incumbent';
  readonly at: number;
}

export interface SweepDefinition {
  readonly id: string;
  readonly name: string;
  /** The attempt a sweep starts from: every field the runs do not vary. */
  readonly base: FitRequest;
  readonly knobs: readonly SweepKnob[];
  readonly metric: SweepMetric;
  readonly stop: SweepStop;
  /** The pruning rule, or null when this sweep lets every trial run to the end. */
  readonly prune?: SweepPrune | null;
  readonly createdAt: string;
}

/**
 * The pairs one run contributed: episodes its checkpoint and its baseline arm both finished,
 * counted by which of the two scored higher.
 *
 * These are what the sequential stop reads. A run whose two arms finished no shared episode
 * answers nothing about a difference between them, and says so with null rather than with three
 * zeroes, because a zero is a measurement.
 */
export interface SweepPairs {
  readonly wins: number;
  readonly losses: number;
  readonly ties: number;
}

/** One run of a sweep: an ordinary attempt, with the values it was given and what came back. */
/** One intermediate measurement the trial reported about itself, at the step it reported it at. */
export interface SweepProbe {
  readonly step: number;
  readonly value: number;
}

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
  /**
   * The intermediate measurements the run reported about itself, in the order it reported them.
   * Null when it reported none — a run whose result is one number at the end has nothing to prune on.
   */
  readonly probes: readonly SweepProbe[] | null;

  /** The paired episodes this run contributed, or null when it measured no shared episode. */
  readonly paired: SweepPairs | null;
}

export interface SweepRecord {
  readonly definition: SweepDefinition;
  readonly runs: readonly SweepRun[];
  /** Why the sweep stopped before its last plan, when it did. Null when it asked every plan. */
  readonly stoppedEarly: string | null;
  /** The confidence sequence's reading after the last run, or null when no pair has been counted. */
  readonly sequence: SequenceState | null;
  /** Why no boundary was read, when one should have been: a missing sidecar says so here. */
  readonly sequenceAbsence: string | null;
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

/** The probe a pruning rule reads, or null when the trial never reported that step. */
export function probeAt(run: SweepRun, at: number): SweepProbe | null {
  return run.probes?.find((probe) => probe.step === at) ?? null;
}

/** A trial the record proves had already lost, and the three facts that prove it. */
export interface SweepPruned {
  readonly step: number;
  readonly value: number;
  readonly incumbent: string;
  readonly incumbentValue: number;
}

/**
 * Whether this trial was already lost by the step the definition names.
 *
 * Only a probe the trial reported can prune it, and only against a metric the trial reports while it
 * fits: a number measured once at the end has no intermediate step, so a coverage sweep is
 * undecided by construction rather than pruned by a guess. Null is "no claim", which is the answer
 * for a trial that reported nothing, a sweep with no rule, and a run that is tied with the incumbent.
 */
export function prunedOf(
  definition: SweepDefinition,
  run: SweepRun,
  incumbent: SweepRun | null,
): SweepPruned | null {
  const rule = definition.prune ?? null;
  if (rule === null || incumbent === null || incumbent.metric === null) return null;
  if (metricChoice(definition.metric.name)?.source !== 'reported') return null;
  const probe = probeAt(run, rule.at);
  if (probe === null) return null;
  const direction = definition.metric.direction;
  if (beats(direction, probe.value, incumbent.metric) || probe.value === incumbent.metric) return null;
  return { step: probe.step, value: probe.value, incumbent: incumbent.attemptId, incumbentValue: incumbent.metric };
}

/**
 * Every trial's prune state, each read against the run that was winning when it was asked.
 *
 * The order of the rows is the order of the sweep, so an incumbent is always a run that finished
 * earlier: a trial cannot be pruned by a run that came after it.
 */
export function pruneStates(
  definition: SweepDefinition,
  runs: readonly SweepRun[],
): ReadonlyMap<string, SweepPruned> {
  const states = new Map<string, SweepPruned>();
  let incumbent: (SweepRun & { metric: number }) | null = null;
  for (const run of runs) {
    const pruned = prunedOf(definition, run, incumbent);
    if (pruned !== null) {
      states.set(run.attemptId, pruned);
      continue;
    }
    if (run.metric === null || definition.metric.direction === 'none') continue;
    if (incumbent === null || beats(definition.metric.direction, run.metric, incumbent.metric)) {
      incumbent = run as SweepRun & { metric: number };
    }
  }
  return states;
}

/**
 * The best run that produced a metric, or null when nothing did.
 *
 * A pruned trial is not the winner and is not compared: its own report already said it had lost, and
 * ranking it would be the sweep promoting a run it had abandoned.
 */
export function winnerOf(definition: SweepDefinition, runs: readonly SweepRun[]): SweepRun | null {
  if (definition.metric.direction === 'none') return null;
  const pruned = pruneStates(definition, runs);
  let best: (SweepRun & { metric: number }) | null = null;
  for (const run of runs) {
    if (run.metric === null || pruned.has(run.attemptId)) continue;
    if (best === null || beats(definition.metric.direction, run.metric, best.metric)) {
      best = run as SweepRun & { metric: number };
    }
  }
  return best;
}

/**
 * The pairs the definition's plans could contribute, which is the denominator a boundary is a
 * fraction of.
 *
 * It is an upper bound and named as one: every plan's episodes are counted, and the pairs that
 * arrive as ties are dropped as they arrive, so a sweep can end with fewer pairs than this.
 */
export function pairBudget(definition: SweepDefinition): number {
  const plans = expand(definition);
  const limit = runLimit(definition, plans.length);
  return plans
    .slice(0, limit)
    .reduce((total, plan) => total + requestFor(definition, plan).episodes, 0);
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
 * The sequence is consulted before the two rules a definition carries, because it is the rule
 * that makes stopping early safe: it is valid at every pair count, so a sweep stopped by it is a
 * sweep whose claim survives having been stopped. A definition that asks every question is not
 * cut short by it — that definition asked for the whole grid — and its boundary is still read
 * and shown.
 *
 * The `until-worse-than-best` rule is stated as a distance from the best run rather than as a run
 * count, because "worse than the best by this much" is the reason a person actually has in mind, and
 * a rule that cannot say why it stopped is a rule nobody can audit. The cap stays as the budget a
 * definition set, and the sentence names whichever rule fired.
 */
export function stopReason(
  definition: SweepDefinition,
  runs: readonly SweepRun[],
  sequence: SequenceState | null,
  asked: number,
  limit: number,
): string | null {
  if (asked >= limit) {
    return definition.stop.kind === 'max-runs' ? `the cap of ${limit} runs` : null;
  }
  if (sequence !== null && sequence.decided && sequence.crossedAt !== null && definition.stop.kind !== 'all') {
    const side = sequence.side === 'behind' ? 'below' : 'above';
    return `the betting confidence sequence crossed at ${sequence.crossedAt} of ${sequence.budget} pairs with the rate ${side} one half`;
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
