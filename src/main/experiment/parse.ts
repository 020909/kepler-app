/**
 * The sentence, read into the spec the rest of the run is about.
 *
 * Three rules govern this file and all three are about honesty rather than about parsing.
 *
 * **An ambiguity is a stated reading, never a silent choice.** `put it in the box` names a box, and
 * this build has no box: it has a drawer and a tray. `pick up the cup` names no goal at all. Each
 * fork the sentence leaves open is written into `readings` in words a person can disagree with, and
 * the run proceeds on the reading it stated rather than on one it kept quiet.
 *
 * **A size word the resolver does not know is still the sentence's word.** `the wide cup` is a cup
 * 80 mm across, and the run says so — which is what makes the reachability refusal possible at step
 * two: the jaw opens 50 mm, and the sentence that asks for a wide cup is answered in the first
 * second rather than after two hundred demonstrations of a cup that would never be held.
 *
 * **A noun this build cannot build is a refusal at step one.** The resolver answers `this sentence
 * names no object I can build: I know a table, a drawer, a cup, a cube and a tray`, and that sentence
 * is the whole of the run's answer.
 */
import { planFromSentence, resolveAssumptions, validatePlan, type ScenePlan } from '../../shared/scene.ts';
import type { ExperimentSpec, StatedAssumption } from '../../shared/experiment.ts';

export type Parsed =
  | { readonly ok: true; readonly spec: ExperimentSpec; readonly plan: ScenePlan }
  | { readonly ok: false; readonly spec: ExperimentSpec; readonly sentence: string };

/** What a person calls an open container, and the noun this build builds for it. */
const CONTAINER_ALIASES: readonly [RegExp, string, string][] = [
  [/\bbox\b/gi, 'tray', 'box'],
  [/\bbin\b/gi, 'tray', 'bin'],
  [/\bbasket\b/gi, 'tray', 'basket'],
];

/** The radius a size word asks for, against the resolver's own 22 mm cup. */
const CUP_RADIUS: readonly [RegExp, number, string][] = [
  [/\b(wide|large|big|broad|fat)\b/i, 0.04, 'wide'],
  [/\b(small|narrow|thin|little)\b/i, 0.018, 'small'],
];

/** `cup radius 0.022 m` reads as `cup radius 0.022 m`; a cup a person sized by a word says so. */
function sizedCup(plan: ScenePlan, word: string, radius: number, sentence: string): ScenePlan {
  const cup = plan.objects.find((object) => object.id === 'cup');
  if (cup === undefined) return plan;
  const objects = plan.objects.map((object) =>
    object.id === 'cup' ? { ...object, radius, label: `the ${word} cup` } : object,
  );
  const assumed = plan.assumed.map((entry) =>
    entry.object === 'cup' && entry.field === 'radius'
      ? { ...entry, because: `the sentence says "${word}", so the cup is ${(radius * 2000).toFixed(0)} mm across; the sentence did not measure it` }
      : entry,
  );
  return { ...plan, sentence, objects, assumed };
}

/**
 * The sentence, as a spec and a plan.
 *
 * The plan is the resolver's, adjusted only where the sentence said something the resolver's
 * vocabulary has no word for, and every adjustment is a reading the person reads back.
 */
export function parseSentence(sentence: string): Parsed {
  const text = sentence.trim();
  const readings: string[] = [];

  if (text === '') {
    return {
      ok: false,
      spec: { sentence: text, task: 'none', objects: [], missing: [], arm: 'SO-101', assumed: [], readings },
      sentence: 'this sentence is empty, so there is no task in it',
    };
  }

  /** What the resolver is given: the person's sentence with this build's own nouns in place. */
  let resolved = text;
  for (const [pattern, noun, said] of CONTAINER_ALIASES) {
    if (!pattern.test(resolved)) continue;
    resolved = resolved.replace(pattern, noun);
    readings.push(`the sentence says "${said}" and this build has no ${said}: it has a ${noun}, so the ${noun} is what "${said}" was read as`);
  }

  const reading = planFromSentence(resolved);
  if (reading.plan === null) {
    return {
      ok: false,
      spec: { sentence: text, task: 'none', objects: reading.found, missing: reading.missing, arm: 'SO-101', assumed: [], readings },
      sentence: reading.refusal?.sentence ?? `this sentence could not become a scene: ${reading.sentence}`,
    };
  }

  let plan = reading.plan;
  const size = CUP_RADIUS.find(([pattern]) => pattern.test(text));
  if (size !== undefined && plan.objects.some((object) => object.id === 'cup')) {
    const [, radius, word] = size;
    plan = sizedCup(plan, word, radius, resolved);
    readings.push(
      `the sentence calls the cup "${word}", so it is ${(radius * 2000).toFixed(0)} mm across and ${(plan.objects.find((object) => object.id === 'cup')?.height ?? 0.06)} m tall; no dimension was measured`,
    );
    const refusal = validatePlan(plan);
    if (refusal !== null) {
      return {
        ok: false,
        spec: { sentence: text, task: 'none', objects: reading.found, missing: reading.missing, arm: 'SO-101', assumed: [], readings },
        sentence: refusal.sentence,
      };
    }
  }

  const assumed: StatedAssumption[] = resolveAssumptions(plan).map((entry) => ({
    what: entry.what,
    value: Number.isFinite(entry.value) ? entry.value : null,
    unit: entry.unit === 'unitless' ? null : entry.unit,
    because: entry.because,
  }));

  const task = plan.task;
  if (task === null) {
    return {
      ok: false,
      spec: { sentence: text, task: 'none', objects: reading.found, missing: [], arm: 'SO-101', assumed, readings },
      sentence:
        'this sentence names objects but asks nothing to be done with them: say what to pick up and, if there is one, what to put it in',
    };
  }

  const container = task.success.kind === 'inside' ? plan.objects.find((object) => object.id === task.success.object) : undefined;
  if (container !== undefined) {
    readings.push(
      `the goal is the object's centroid inside the ${container.label}'s interior, with the jaws open at the release: the scene's own predicate, stated before anything ran`,
    );
  } else {
    readings.push(
      'the sentence names no place to put the object, so the task is to lift it and hold it: success is the object within 30 mm of where it started, with the jaws closed',
    );
  }

  const spec: ExperimentSpec = {
    sentence: text,
    task: task.success.kind === 'inside' ? 'pick-and-place' : 'pick',
    objects: reading.found,
    missing: reading.missing,
    arm: 'SO-101',
    assumed,
    readings,
  };
  return { ok: true, spec, plan };
}
