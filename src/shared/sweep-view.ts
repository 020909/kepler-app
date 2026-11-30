/**
 * A sweep as a person types it and as the surface says it back.
 *
 * The definition is five fields and two knob ranges, and every refusal here is a sentence naming
 * the field, because the alternative — a button that does nothing — teaches a person that the
 * sweep is broken rather than that a range is empty.
 *
 * Two sentences exist because this is the one object in the product that spends a person's quota N
 * times without asking N times:
 *
 * - `spendLine` states the GPU sessions the definition will spend **before** it runs, from the
 *   definition's own arithmetic (`expand` and `runLimit`), not from a number a surface guessed.
 * - `runLine` states what each run measured, or says in words that it measured nothing. A run with
 *   no metric is a failed row rather than a zero, because a zero is a measurement and absence is
 *   not.
 *
 * Nothing here recomputes a winner the record already states: `winnerOf` is the record's own
 * arithmetic, and a surface that filtered runs itself would be a second opinion about the record.
 */
import type { FitRequest } from '../main/fit/index.ts';
import { formatHours, quotaLine, type QuotaWindow } from './quota.ts';
import {
  SWEEP_KNOBS,
  SWEEP_METRICS,
  metricChoice,
  type MetricDirection,
  type SweepPruned,
  type SweepPrune,
  comparisonRefusal,
  expand,
  runLimit,
  winnerOf,
  type SweepDefinition,
  type SweepKnob,
  type SweepKnobName,
  type SweepRecord,
  type SweepRun,
  type SweepStop,
} from './sweep.ts';

/** The stop rules a person can choose, in the order the editor lists them. */
export const SWEEP_STOP_KINDS = ['all', 'max-runs', 'until-worse-than-best'] as const;

export type SweepStopKind = (typeof SWEEP_STOP_KINDS)[number];

/**
 * A definition as a person edits it: every number is a string, because a field being half typed is
 * a state a form has to live with, and a refusal has to quote what it saw.
 */
export interface SweepEditor {
  /** Empty while the definition is new; the id is minted from the name when it is saved. */
  readonly id: string;
  readonly name: string;
  readonly takes: string;
  readonly episodes: string;
  readonly epochs: string;
  readonly slug: string;
  readonly gpu: boolean;
  /** The values the episodes knob tries, comma separated. Empty leaves episodes alone. */
  readonly episodeValues: string;
  /** The values the epochs knob tries, comma separated. Empty leaves epochs alone. */
  readonly epochValues: string;
  readonly metric: string;
  /** Kept beside the name so a metric this build cannot read keeps the direction it was saved with. */
  readonly direction: MetricDirection;
  readonly stop: SweepStopKind;
  /** The cap in runs, or the distance below the best that stops the sweep. */
  readonly stopValue: string;
  /** The step a probe is read at, or empty for a sweep that prunes nothing. */
  readonly pruneAt: string;
}

export const EMPTY_SWEEP: SweepEditor = {
  id: '',
  name: '',
  takes: '',
  episodes: '',
  epochs: '',
  slug: '',
  gpu: false,
  episodeValues: '',
  epochValues: '',
  metric: 'coverage',
  direction: 'higher',
  stop: 'all',
  stopValue: '',
  pruneAt: '',
};

function list(values: readonly number[]): string {
  return values.join(', ');
}

/** A saved definition, back in the form a person edits. */
export function editorFrom(definition: SweepDefinition): SweepEditor {
  const knob = (name: SweepKnobName): string =>
    list(definition.knobs.find((one) => one.name === name)?.values ?? []);
  const stop = definition.stop;
  return {
    id: definition.id,
    name: definition.name,
    takes: definition.base.takes,
    episodes: `${definition.base.episodes}`,
    epochs: `${definition.base.epochs}`,
    slug: definition.base.slug,
    gpu: definition.base.gpu,
    episodeValues: knob('episodes'),
    epochValues: knob('epochs'),
    metric: definition.metric.name,
    direction: definition.metric.direction,
    pruneAt: (definition.prune ?? null) === null ? '' : `${definition.prune?.at}`,
    stop: stop.kind,
    stopValue:
      stop.kind === 'max-runs'
        ? `${stop.runs}`
        : stop.kind === 'until-worse-than-best'
          ? `${stop.by}`
          : '',
  };
}

/** `sweep-coverage-knob-2026-11-25t2041`, stable enough to read and unique enough to keep. */
export function sweepId(name: string, stamp: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/g, '');
  return `sweep-${slug === '' ? 'definition' : slug}-${stamp.toLowerCase().replace(/[^a-z0-9]+/g, '')}`;
}

/** A whole number above zero, or null when the field says something else. */
function whole(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value > 0 ? value : null;
}

/**
 * The values a knob field names, or the sentence saying which piece is not a value.
 *
 * An empty field is not a failure: it means this knob does not move, and `definitionFrom` refuses
 * only when every knob is empty.
 */
function valuesOf(name: SweepKnobName, text: string): { values: number[] } | { refusal: string } {
  const pieces = text
    .split(',')
    .map((piece) => piece.trim())
    .filter((piece) => piece !== '');
  const values: number[] = [];
  for (const piece of pieces) {
    const value = whole(piece);
    if (value === null) {
      return {
        refusal: `the ${name} knob says ${JSON.stringify(piece)}, and a knob takes whole numbers above zero: a run at ${JSON.stringify(piece)} would ask for something a fit cannot do`,
      };
    }
    if (!values.includes(value)) values.push(value);
  }
  return { values };
}

function stopped(editor: SweepEditor): { stop: SweepStop } | { refusal: string } {
  if (editor.stop === 'all') return { stop: { kind: 'all' } };
  if (editor.stop === 'max-runs') {
    const runs = whole(editor.stopValue);
    if (runs === null) {
      return {
        refusal: `the cap says ${JSON.stringify(editor.stopValue)}, and a sweep stops after a whole number of runs above zero: leave it empty to ask every question instead`,
      };
    }
    return { stop: { kind: 'max-runs', runs } };
  }
  const by = Number(editor.stopValue.trim());
  if (editor.stopValue.trim() === '' || !Number.isFinite(by) || by <= 0) {
    return {
      refusal: `the distance says ${JSON.stringify(editor.stopValue)}, and "until worse than the best" needs a distance above zero, because a distance of zero stops after every run`,
    };
  }
  return { stop: { kind: 'until-worse-than-best', by } };
}

/**
 * The pruning rule this editor describes, or the sentence saying which field is not a step.
 *
 * A step is a whole number from one, because step zero is the state before the trial has reported
 * anything and a rule that reads it would prune every trial on its first breath.
 */
function pruned(editor: SweepEditor): { rule: SweepPrune | null } | { refusal: string } {
  const text = editor.pruneAt.trim();
  if (text === '') return { rule: null };
  const at = whole(text);
  if (at === null) {
    return {
      refusal: `the pruning step says ${JSON.stringify(editor.pruneAt)}, and a probe is read at a whole numbered step from one: leave it empty to let every trial run to its metric`,
    };
  }
  return { rule: { kind: 'below-incumbent', at } };
}

/**
 * The definition this editor describes, or the first sentence saying why it describes none.
 *
 * The order of the checks is the order of the form, so the sentence a person reads is about the
 * field nearest the top that needs them.
 */
export function definitionFrom(
  editor: SweepEditor,
  createdAt: string,
): { definition: SweepDefinition } | { refusal: string } {
  if (editor.name.trim() === '') {
    return { refusal: 'a sweep needs a name, so that the runs it leaves behind can be found again' };
  }
  if (editor.takes.trim() === '') {
    return {
      refusal: 'a sweep needs the folder its base fit reads takes from, and this one names none: every run starts from that folder',
    };
  }
  const episodes = whole(editor.episodes);
  if (episodes === null) {
    return {
      refusal: `the base episodes say ${JSON.stringify(editor.episodes)}, and a fit needs a whole number above zero`,
    };
  }
  const epochs = whole(editor.epochs);
  if (epochs === null) {
    return {
      refusal: `the base epochs say ${JSON.stringify(editor.epochs)}, and a fit needs a whole number above zero`,
    };
  }
  const slug = editor.slug.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(slug)) {
    return {
      refusal: `the kernel has to be a slug like owner/name, because that is what decides where each run goes; this says ${JSON.stringify(editor.slug)}`,
    };
  }
  const metric = editor.metric.trim();
  if (metric === '') {
    return {
      refusal: 'a sweep needs the metric its runs report, and this one names none: without it there is nothing to compare',
    };
  }
  const choice = metricChoice(metric);
  if (choice === null && editor.direction === 'none') {
    return {
      refusal: `this build reads ${SWEEP_METRICS.map((one) => one.name).join(' and ')} from a run, and ${metric} is not one of them: a sweep cannot rank by a number nobody computes`,
    };
  }
  const prune = pruned(editor);
  if ('refusal' in prune) return { refusal: prune.refusal };
  const knobs: SweepKnob[] = [];
  for (const name of SWEEP_KNOBS) {
    const text = name === 'episodes' ? editor.episodeValues : editor.epochValues;
    const read = valuesOf(name, text);
    if ('refusal' in read) return { refusal: read.refusal };
    if (read.values.length > 0) knobs.push({ name, values: read.values });
  }
  if (knobs.length === 0) {
    return {
      refusal:
        'this sweep moves no knob, so every run would ask the same question: give episodes or epochs a value to try',
    };
  }
  const stop = stopped(editor);
  if ('refusal' in stop) return { refusal: stop.refusal };
  const base: FitRequest = { takes: editor.takes.trim(), episodes, epochs, slug, gpu: editor.gpu };
  const definition: SweepDefinition = {
    id: editor.id === '' ? sweepId(editor.name, createdAt) : editor.id,
    name: editor.name.trim(),
    base,
    knobs,
    metric: choice !== null ? { name: choice.name, direction: choice.direction } : { name: metric, direction: editor.direction },
    stop: stop.stop,
    prune: prune.rule,
    createdAt,
  };
  return { definition };
}

/** `episodes 10, epochs 3`, the label a plan or a run carries. */
export function planLabel(values: Readonly<Record<string, number>>): string {
  const parts = SWEEP_KNOBS.filter((name) => values[name] !== undefined).map(
    (name) => `${name} ${values[name]}`,
  );
  return parts.length === 0 ? 'at the base values' : parts.join(', ');
}

/** The last two segments of a folder, so a sentence names the folder and not the whole path. */
function shortPath(path: string): string {
  const parts = path.split('/').filter((part) => part !== '');
  return parts.length === 0 ? path : parts.slice(-2).join('/');
}

/** `the base fit: 20 episodes over 10 epochs from kepler-datasets/libero to lerobot/act, on a GPU`. */
export function baseLine(definition: SweepDefinition): string {
  const { base } = definition;
  const episodes = `${base.episodes} ${base.episodes === 1 ? 'episode' : 'episodes'}`;
  const epochs = `${base.epochs} ${base.epochs === 1 ? 'epoch' : 'epochs'}`;
  const target = base.gpu ? 'on a GPU, which spends quota' : 'on the CPU';
  return `the base fit: ${episodes} over ${epochs} from ${shortPath(base.takes)} to ${base.slug}, ${target}`;
}

/** `moving episodes over 10, 20 and epochs over 33`. */
export function knobLine(definition: SweepDefinition): string {
  if (definition.knobs.length === 0) {
    return 'no knob moves, so every run would ask the same question';
  }
  const moving = definition.knobs.map((knob) => `${knob.name} over ${list(knob.values)}`);
  return `moving ${moving.join(' and ')}`;
}

/**
 * The questions this definition asks, or the sentence saying it asks none.
 *
 * Long expansions are cut after four plans and counted, because twenty four plans spelled out is a
 * paragraph nobody reads instead of a number somebody checks.
 */
export function askLine(definition: SweepDefinition): string {
  let plans: Record<string, number>[];
  try {
    plans = expand(definition);
  } catch (error) {
    return `nothing will be asked: ${error instanceof Error ? error.message : String(error)}`;
  }
  const limit = runLimit(definition, plans.length);
  const named = plans.slice(0, 4).map((plan) => planLabel(plan));
  const rest = plans.length - named.length;
  const shown = rest > 0 ? `${named.join(' · ')} · and ${rest} more` : named.join(' · ');
  const asked = limit < plans.length ? `${limit} of ${plans.length}` : `${plans.length}`;
  return `${asked} ${limit === 1 ? 'run' : 'runs'}: ${shown}`;
}

/**
 * What this definition will spend, stated before it runs.
 *
 * The count is the definition's own: the plans the knobs expand to, cut by the stop rule, and each
 * one a submit to the kernel the base names. A sweep that spends nothing says so, because "no GPU
 * sessions" is a fact a person is entitled to read rather than infer from silence.
 */
export function spendLine(definition: SweepDefinition, quota?: QuotaWindow | null): string {
  let plans: number;
  try {
    plans = expand(definition).length;
  } catch (error) {
    return `nothing will be spent: ${error instanceof Error ? error.message : String(error)}`;
  }
  const limit = runLimit(definition, plans);
  const runs = `${limit} ${limit === 1 ? 'run' : 'runs'}`;
  /** A stopping rule that consults the boundary can end the sweep before the last plan. */
  const earlier =
    definition.stop.kind === 'all' ? '' : '; the boundary may stop it earlier and spend less';
  if (!definition.base.gpu) {
    return `${runs} on the CPU, so no GPU sessions: the base fit asks for none`;
  }
  const sessions = `${limit} GPU ${limit === 1 ? 'session' : 'sessions'}`;
  /**
   * Hours, not sessions, when the budget is known. Kaggle spends while a session is open, so the
   * number a person needs before pressing run is the week's remaining hours and when it comes back.
   */
  if (quota !== undefined && quota !== null) {
    const hours = `${formatHours(limit * quota.hoursPerRun)} h`;
    return `${runs}, each a submit to ${definition.base.slug}: ${sessions}, about ${hours} of a week where ${quotaLine(quota)}${earlier}`;
  }
  return `${runs}, each a submit to ${definition.base.slug}: ${sessions} of your quota, spent without being asked again${earlier}`;
}

/** Why this definition cannot be compared or run at all, or null when it can. */
export function runRefusal(definition: SweepDefinition): string | null {
  const refusal = comparisonRefusal(definition);
  if (refusal !== null) return refusal;
  try {
    expand(definition);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return null;
}

/** `asks every question the knobs name` or `stops after 3 runs, and these knobs name 8`. */
export function stopLine(definition: SweepDefinition): string {
  const stop = definition.stop;
  if (stop.kind === 'until-worse-than-best') {
    return `stops when a run comes in ${stop.by} below the best, or when the paired boundary crosses`;
  }
  let plans: number | null;
  try {
    plans = expand(definition).length;
  } catch {
    plans = null;
  }
  if (stop.kind === 'max-runs') {
    return plans !== null && stop.runs < plans
      ? `stops after ${stop.runs} ${stop.runs === 1 ? 'run' : 'runs'}, and these knobs name ${plans}, or earlier if the paired boundary crosses`
      : `stops after ${stop.runs} ${stop.runs === 1 ? 'run' : 'runs'} at most, or earlier if the paired boundary crosses`;
  }
  return plans === null
    ? 'asks every question the knobs name'
    : `asks every question the knobs name, ${plans} of them`;
}

/** `episodes 10, epochs 3` for the values a run was given, without the definition. */
export function runValues(run: SweepRun): string {
  return planLabel(run.values);
}

/**
 * What a row measured, or the sentence saying it measured nothing.
 *
 * A missing value is never a zero. A run whose checkpoint did not appear reports the reason the
 * record gives, and a run with no reason at all says so rather than being drawn as a blank column.
 */
export function runLine(definition: SweepDefinition, run: SweepRun): string {
  const name = definition.metric.name;
  if (run.metric !== null) return `${name} ${run.metric.toFixed(4)}`;
  const reason = run.reason === null || run.reason.trim() === '' ? 'no reason recorded' : run.reason;
  return `${name} was not measured: ${reason}`;
}

/** The winner in one sentence, or why there is nothing to promote. */
export function winnerLine(definition: SweepDefinition, runs: readonly SweepRun[]): string | null {
  if (runs.length === 0) return null;
  const winner = winnerOf(definition, runs);
  if (winner === null) {
    return definition.metric.direction === 'none'
      ? `no winner: ${definition.metric.name} has no direction, so no run can be better than another`
      : `no winner: none of the ${runs.length} ${runs.length === 1 ? 'run' : 'runs'} measured ${definition.metric.name}`;
  }
  return `the best of these runs is ${runValues(winner)} at ${winner.metric!.toFixed(4)}`;
}

/** The winner of a record, for a surface that has one: the record's own arithmetic, not a re-read. */
export function winnerOfRecord(record: SweepRecord): SweepRun | null {
  return winnerOf(record.definition, record.runs);
}

/**
 * Which metric the sweep ranked by and which way, in the words the surface prints.
 *
 * The direction is the metric's own, from the catalog, so the sentence and the ranking cannot
 * disagree: a person reading "lower is better" beside a loss sweep is reading the same fact the
 * winner was chosen by.
 */
export function metricLine(definition: SweepDefinition): string {
  const choice = metricChoice(definition.metric.name);
  if (choice === null) {
    return `ranked by ${definition.metric.name}, which this build cannot read: this sweep can be saved and cannot be compared`;
  }
  const way = choice.direction === 'higher' ? 'higher is better' : 'lower is better';
  return `ranked by ${choice.name}, ${way} \u00b7 ${choice.note}`;
}

/**
 * What the pruning rule does, or why it cannot do anything here.
 *
 * A metric measured once at the end has no step to read, and the sentence says so instead of
 * letting a sweep carry a rule that would silently never fire.
 */
export function pruneLine(definition: SweepDefinition): string {
  const rule = definition.prune ?? null;
  if (rule === null) return 'prunes nothing: every trial runs to its own metric';
  const choice = metricChoice(definition.metric.name);
  const at = `step ${rule.at}`;
  if (choice === null || choice.source !== 'reported') {
    return `prunes at ${at}, and ${definition.metric.name} is measured once at the end: no trial has a probe to read there, so nothing will be pruned`;
  }
  return `prunes a trial at ${at} when its ${choice.name} there already sits below the incumbent`;
}

/**
 * A pruned trial in one sentence: the step, the probe, and the run it had already lost to.
 *
 * Every number here came from the record — the probe from the trial's own report and the incumbent's
 * value from its row — which is what makes the pruning a measurement rather than a suspicion.
 */
export function prunedLine(pruned: SweepPruned, metric: string): string {
  return `pruned at step ${pruned.step}: ${metric} ${pruned.value.toFixed(4)} against ${pruned.incumbentValue.toFixed(4)} at ${pruned.incumbent}`;
}

/** The GPU sessions a record has spent so far, in words rather than a bare number. */
export function spentLine(record: SweepRecord, quota?: QuotaWindow | null): string {
  const gpu = record.runs.filter((run) => run.gpu).length;
  if (record.runs.length === 0) return 'nothing has run yet, so nothing has been spent';
  const sessions = `${gpu} ${gpu === 1 ? 'GPU session' : 'GPU sessions'}`;
  const spent = gpu === 0 ? 'no GPU session has been spent: every run went to the CPU' : `${sessions} spent so far`;
  return quota === undefined || quota === null ? spent : `${spent} \u00b7 ${quotaLine(quota)}`;
}
