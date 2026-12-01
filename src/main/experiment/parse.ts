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
import { planFromSentence, resolveAssumptions, validatePlan, type ScenePlan, type SceneSizeWord, type SceneVocabulary } from '../../shared/scene.ts';
import { DESK_V1 } from '../../shared/embodiment/desk-v1.ts';
import type { ExperimentSpec, StatedAssumption } from '../../shared/experiment.ts';

export type Parsed =
  | { readonly ok: true; readonly spec: ExperimentSpec; readonly plan: ScenePlan }
  | { readonly ok: false; readonly spec: ExperimentSpec; readonly sentence: string };


/** The noun a size word sized, with the reading that says the word and the number. */
function sizedObject(plan: ScenePlan, size: SceneSizeWord, label: string, sentence: string): ScenePlan {
  const target = plan.objects.find((object) => object.id === size.noun);
  if (target === undefined) return plan;
  const objects = plan.objects.map((object) =>
    object.id === size.noun ? { ...object, radius: size.radiusM, label: `the ${size.word} ${label}` } : object,
  );
  const assumed = plan.assumed.map((entry) =>
    entry.object === size.noun && entry.field === 'radius'
      ? { ...entry, because: `the sentence says "${size.word}", so the ${label} is ${(size.radiusM * 2000).toFixed(0)} mm across; the sentence did not measure it` }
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
export function parseSentence(sentence: string, vocabulary: SceneVocabulary = DESK_V1): Parsed {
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
  for (const { pattern, noun, said } of vocabulary.aliases) {
    if (!pattern.test(resolved)) continue;
    resolved = resolved.replace(pattern, noun);
    readings.push(`the sentence says "${said}" and this build has no ${said}: it has a ${noun}, so the ${noun} is what "${said}" was read as`);
  }

  const reading = planFromSentence(resolved, vocabulary);
  if (reading.plan === null) {
    return {
      ok: false,
      spec: { sentence: text, task: 'none', objects: reading.found, missing: reading.missing, arm: 'SO-101', assumed: [], readings },
      sentence: reading.refusal?.sentence ?? `this sentence could not become a scene: ${reading.sentence}`,
    };
  }

  let plan = reading.plan;
  const size = vocabulary.sizeWords.find(({ pattern }) => pattern.test(text));
  if (size !== undefined) {
    const sizedNoun = vocabulary.nouns.find((noun) => noun.id === size.noun);
    const target = plan.objects.find((object) => object.id === size.noun);
    if (sizedNoun !== undefined && target !== undefined) {
      plan = sizedObject(plan, size, sizedNoun.label, resolved);
      readings.push(
        `the sentence calls the ${sizedNoun.label} "${size.word}", so it is ${(size.radiusM * 2000).toFixed(0)} mm across and ${target.height ?? 0} m tall; no dimension was measured`,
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
