/**
 * The evaluation, fixed before it runs and read back from the seal.
 *
 * This is the one discipline the product cannot be flexible about. A success predicate chosen after
 * the results is not a predicate, it is a caption; a sample trimmed after a number came out is the
 * lie this whole build exists to catch. So the design is written to disk at step five, sealed with a
 * digest of its own body, and step seven reads the seal from that file rather than from the caller's
 * memory. A design edited between the two steps fails its own digest, a scene that no longer matches
 * the sealed plan hash fails the same check, and either one refuses the evaluation instead of
 * scoring it.
 *
 * The held-out draw is a draw, not a re-run of the training scenes: each episode is a fresh scene
 * from the same declared ranges at a seed the training draw never used, and one episode is one
 * scene, which is what makes the cluster-robust interval's cluster a scene rather than a costume.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { generateDemonstrations, type GeneratedEpisode } from '../generate/index.ts';
import { hashBytes } from '../hashing/blake3.ts';
import { clusterWilson, fisher, holm, newcombe, power, wilson } from '../stats/index.ts';
import { canonicalJson } from '../claim/index.ts';
import { stableJson, type ScenePlan } from '../../shared/scene.ts';
import type { EvaluationDesign } from '../../shared/design.ts';
import type { ExperimentComparison, ExperimentRate } from '../../shared/experiment.ts';

/** The file the design is sealed into, beside the run's other evidence. */
export const SEAL_FILE = 'design.sealed.json';

/** One frame of a failed episode, kept so the failure can be shown rather than summarised. */
export interface HeldOutFrame {
  readonly cup: readonly [number, number, number];
  readonly drawer: number;
  readonly state: readonly number[];
}

/** A held-out episode: one scene, one outcome, and why it was not run when it was not. */
export interface HeldOutEpisode {
  readonly index: number;
  /** The scene's own identity: the seed the draw came from. One scene is one cluster. */
  readonly scene: number;
  readonly success: boolean;
  /** Null when the episode ran; a sentence when the generator refused the draw. */
  readonly notRun: string | null;
  readonly cupStart: readonly [number, number, number];
  readonly finalCup: readonly [number, number, number];
  readonly drawerOpen: number;
  /**
   * The ready pose this scene's episode started from.
   *
   * It travels so a *policy* can be driven on the same scene the scripted controller was scored on:
   * a held-out draw that could only be re-run by the scripted plan would be a sample no trained arm
   * could ever be measured against, which is the opposite of what a held-out draw is for.
   */
  readonly start: readonly number[];
  /**
   * A failed episode's frames, kept so the failure step can name the frame it goes wrong at.
   * Absent for a success, because a successful episode's frames are not evidence of anything.
   */
  readonly frames: readonly HeldOutFrame[] | null;
}

export interface DesignSeal {
  readonly version: 1;
  readonly sealedAt: string;
  readonly design: EvaluationDesign;
  /** The predicate, in the scene's own words, with the plan hash that fixes the scene it refers to. */
  readonly predicate: {
    readonly kind: string;
    readonly object: string;
    readonly planHash: string;
    readonly sentence: string;
  };
  readonly sample: { readonly id: string; readonly version: string; readonly scenes: number; readonly episodes: number };
  /** The family of comparisons, named before any p-value existed. */
  readonly family: string;
  /** The digest of this object without this field. */
  readonly digest: string;
}

/** The digest of a seal's body: everything but `digest`, in canonical order. */
export async function sealDigest(seal: Omit<DesignSeal, 'digest'>): Promise<string> {
  return hashBytes(new TextEncoder().encode(canonicalJson(seal)));
}

/**
 * The design, written before anything is trained.
 *
 * `resolvesPoints` is computed rather than declared: the smallest difference between the baseline's
 * training-draw rate and a held-out rate that this many episodes could resolve at 80% power. A
 * declared number would be a wish; this one is the arithmetic, and the evaluation prints it so a
 * reader knows what a null result could and could not have seen.
 */
export async function sealDesign(options: {
  readonly plan: ScenePlan;
  readonly planHash: string;
  readonly heldOut: number;
  readonly seed: number;
  readonly baselineRate: number;
  readonly family: string;
  readonly sealedAt?: string;
}): Promise<DesignSeal> {
  const design = await designFor(options);
  const body: Omit<DesignSeal, 'digest'> = {
    version: 1,
    sealedAt: options.sealedAt ?? new Date().toISOString(),
    design,
    predicate: {
      kind: options.plan.task?.success.kind ?? 'none',
      object: options.plan.task?.success.object ?? '',
      planHash: options.planHash,
      sentence:
        options.plan.task === null
          ? 'this scene names no task, so there is nothing to score'
          : options.plan.task.success.kind === 'inside'
            ? `success is the object's centroid inside ${options.plan.task.success.object}'s interior with the jaws open, read at the last frame`
            : `success is the object within ${options.plan.task.success.toleranceM} m of where it started`,
    },
    sample: {
      id: `heldout-${options.planHash.slice(0, 12)}`,
      version: String(options.seed),
      scenes: options.heldOut,
      episodes: options.heldOut,
    },
    family: options.family,
  };
  return { ...body, digest: await sealDigest(body) };
}

/** The eight fields, computed from the run's own numbers rather than typed. */
async function designFor(options: {
  readonly plan: ScenePlan;
  readonly planHash: string;
  readonly heldOut: number;
  readonly seed: number;
  readonly baselineRate: number;
}): Promise<EvaluationDesign> {
  /**
   * A baseline at 100% has no headroom, so no difference is resolvable at any n: the power of a test
   * against a perfect arm is the chance of seeing a rare failure, not the chance of detecting a
   * difference. Zero is the honest number there, and the design step says why.
   */
  const baseline = options.baselineRate;
  const resolvable = baseline >= 0.999 || baseline <= 0.001 ? 0 : await smallestDifference(baseline, options.heldOut);
  /** A difference this many episodes cannot see is a zero rather than a NaN in a document a reader parses. */
  const resolvesPoints = Number.isFinite(resolvable) ? resolvable : 0;
  return {
    sample: { id: `heldout-${options.planHash.slice(0, 12)}`, version: String(options.seed) },
    pairing: 'unpaired',
    perArm: options.heldOut,
    statistic: 'Wilson 95',
    strata: [
      { name: 'cup x', levels: 10 },
      { name: 'cup y', levels: 10 },
    ],
    resolvesPoints,
    unit: 'episode',
    nesting: 'scene',
  };
}

/**
 * The smallest difference this many episodes could see.
 *
 * Bisection over a coarse grid of differences, because the sidecar's power answer is a simulation of
 * a normal approximation and a grid searched to two decimal places of a percentage point is more
 * precision than 200 episodes can carry. Returns null when even a 50-point difference would not be
 * resolvable, which is a sentence rather than a number.
 */
async function smallestDifference(baseline: number, n: number): Promise<number> {
  const seen = async (difference: number): Promise<number> => {
    const other = Math.min(0.999, Math.max(0.001, baseline + difference));
    const answer = await power(baseline, other, n);
    return answer.power;
  };
  let low = 0.02;
  let high = 0.5;
  if ((await seen(high)) < 0.8) return Number.NaN;
  if ((await seen(low)) >= 0.8) return low * 100;
  for (let step = 0; step < 7; step += 1) {
    const middle = (low + high) / 2;
    if ((await seen(middle)) >= 0.8) high = middle;
    else low = middle;
  }
  return Math.round(high * 1000) / 10;
}

export type SealReading =
  | { readonly ok: true; readonly seal: DesignSeal }
  | { readonly ok: false; readonly sentence: string };

/** The seal, read back from disk and checked against the digest written into the record. */
export async function readSeal(file: string, expectedDigest: string | null, planHash: string): Promise<SealReading> {
  let parsed: DesignSeal;
  try {
    parsed = JSON.parse(await readFile(file, 'utf8')) as DesignSeal;
  } catch (error) {
    return { ok: false, sentence: `the design is not readable at ${file}: ${error instanceof Error ? error.message : String(error)}` };
  }
  const { digest, ...body } = parsed;
  const recomputed = await sealDigest(body);
  if (recomputed !== digest) {
    return {
      ok: false,
      sentence: 'the design on disk is not the design that was sealed: its digest disagrees with its own body, so the evaluation it describes was written after something changed',
    };
  }
  if (expectedDigest !== null && digest !== expectedDigest) {
    return {
      ok: false,
      sentence: 'the sealed design on disk is not the one this run sealed earlier: the record holds a different digest, so the predicate was replaced between the seal and the evaluation',
    };
  }
  if (parsed.predicate.planHash !== planHash) {
    return {
      ok: false,
      sentence: `the sealed design names the scene ${parsed.predicate.planHash}, and this run is evaluating ${planHash}: the predicate belongs to a different scene`,
    };
  }
  return { ok: true, seal: parsed };
}

export async function writeSeal(folder: string, seal: DesignSeal): Promise<string> {
  const file = `${folder}/${SEAL_FILE}`;
  await writeFile(file, `${JSON.stringify(seal, null, 2)}\n`);
  return file;
}

/**
 * The held-out draw.
 *
 * Blocks rather than one call, because the generator refuses a whole run when a single draw lands
 * outside the arm's reach: a block that throws is retried one episode at a time, and an episode that
 * still will not build is reported as not run with its reason. A refusal is never turned into a
 * failure, because a failure is a fact about the policy and a refusal is a fact about the draw.
 */
/** One generated episode as the evaluation's row. Frames are kept only when the episode failed. */
function heldOutOf(episode: GeneratedEpisode, index: number, scene: number): HeldOutEpisode {
  const last = episode.frames[episode.frames.length - 1];
  return {
    index,
    scene,
    success: episode.success,
    notRun: null,
    cupStart: [episode.cupStart[0], episode.cupStart[1], episode.cupStart[2]],
    finalCup: last === undefined ? [0, 0, 0] : [last.cup[0], last.cup[1], last.cup[2]],
    drawerOpen: episode.drawerOpen,
    start: [...episode.start],
    frames: episode.success
      ? null
      : episode.frames.map((frame) => ({
          cup: [frame.cup[0], frame.cup[1], frame.cup[2]],
          drawer: frame.drawer,
          state: [...frame.state],
        })),
  };
}

export function drawHeldOut(options: {
  readonly plan: ScenePlan;
  readonly scenes: number;
  readonly seed: number;
}): { readonly episodes: readonly HeldOutEpisode[]; readonly notRun: readonly string[] } {
  const episodes: HeldOutEpisode[] = [];
  const notRun: string[] = [];
  const block = 10;
  for (let start = 0; start < options.scenes; start += block) {
    const size = Math.min(block, options.scenes - start);
    const blockSeed = options.seed + start * 7919;
    let drawn: readonly GeneratedEpisode[] | null = null;
    try {
      drawn = generateDemonstrations({ plan: options.plan, episodes: size, seed: blockSeed }).episodes;
    } catch {
      for (let index = 0; index < size; index += 1) {
        try {
          const one = generateDemonstrations({ plan: options.plan, episodes: 1, seed: blockSeed + index * 104_729 });
          const episode = one.episodes[0];
          if (episode !== undefined) {
            episodes.push(heldOutOf(episode, start + index, blockSeed + index * 104_729));
          }
        } catch (single) {
          const why = single instanceof Error ? single.message : String(single);
          episodes.push({
            index: start + index,
            scene: blockSeed + index * 104_729,
            success: false,
            notRun: why,
            cupStart: [0, 0, 0],
            finalCup: [0, 0, 0],
            drawerOpen: 0,
            start: [],
            frames: null,
          });
          notRun.push(`episode ${start + index}: ${why}`);
        }
      }
      continue;
    }
    drawn.forEach((episode, offset) => {
      episodes.push(heldOutOf(episode, start + offset, blockSeed + offset));
    });
  }
  return { episodes, notRun };
}

/** The rate, and the interval computed over scenes rather than over episodes. */
export async function rateOf(episodes: readonly HeldOutEpisode[], nesting: 'scene'): Promise<ExperimentRate> {
  const ran = episodes.filter((episode) => episode.notRun === null);
  const successes = ran.filter((episode) => episode.success).length;
  const plain = await wilson(successes, Math.max(1, ran.length));
  const clusters = new Map<number, { successes: number; trials: number }>();
  for (const episode of ran) {
    const cluster = clusters.get(episode.scene) ?? { successes: 0, trials: 0 };
    cluster.trials += 1;
    cluster.successes += episode.success ? 1 : 0;
    clusters.set(episode.scene, cluster);
  }
  const clustered = await clusterWilson({
    unit: 'episode',
    nesting,
    clusters: [...clusters.entries()].map(([scene, counts]) => ({ label: String(scene), ...counts })),
  });
  return {
    successes,
    trials: ran.length,
    rate: ran.length === 0 ? 0 : successes / ran.length,
    low: plain.low,
    high: plain.high,
    confidence: plain.confidence,
    method: plain.method,
    clustered:
      clustered.refusal !== null || clustered.low === null || clustered.high === null
        ? null
        : {
            low: clustered.low,
            high: clustered.high,
            method: clustered.method,
            clusters: clustered.clusters,
            effective: clustered.effective ?? clustered.episodes,
            designEffect: clustered.designEffect ?? 0,
            icc: clustered.icc ?? 0,
          },
  };
}

/**
 * The comparisons this run made, corrected across the family it declared before they existed.
 *
 * There is one comparison when no model was trained — the held-out rate against the same controller's
 * rate on the draw it was generated from — and that comparison is a real one: it is the check that the
 * evaluation is not scoring the scenes the generator was fitted to. A family of one is not corrected,
 * and Holm's own answer says so rather than printing a p that looks adjusted.
 */
export async function compare(
  heldOut: ExperimentRate,
  training: { readonly successes: number; readonly trials: number; readonly rate: number },
  family: string,
): Promise<readonly ExperimentComparison[]> {
  if (training.trials === 0 || heldOut.trials === 0) return [];
  const difference = await newcombe(
    { successes: heldOut.successes, trials: heldOut.trials },
    { successes: training.successes, trials: training.trials },
  );
  const p = await fisher(
    { successes: heldOut.successes, trials: heldOut.trials },
    { successes: training.successes, trials: training.trials },
  );
  const label = 'held-out draw against the demonstration draw, same scripted controller';
  const familyAnswer = await holm({ family, tests: [{ label, p: p.p }] });
  const member = familyAnswer.tests[0];
  return [
    {
      label,
      difference: difference.difference,
      low: difference.low,
      high: difference.high,
      method: difference.method,
      p: p.p,
      pMethod: p.method,
      corrected: member?.adjusted ?? member?.raw ?? p.p,
      survives: member?.rejected ?? false,
    },
  ];
}

/**
 * The held-out episodes' identity, which is what the number was measured over.
 *
 * Ordered by the draw rather than by outcome, so two runs that scored the same episodes in a
 * different order are two different reference sets, and a set that gained an episode cannot hash
 * equal to the one the claim pinned.
 */
export async function referenceRoot(episodes: readonly HeldOutEpisode[]): Promise<string> {
  const body = stableJson(episodes.map((episode) => ({ index: episode.index, scene: episode.scene, success: episode.success, notRun: episode.notRun })));
  return `blake3-${await hashBytes(new TextEncoder().encode(body))}`;
}
