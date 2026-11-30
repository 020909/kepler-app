/**
 * What a run will cost in each world, measured on this machine before a person chooses.
 *
 * The two modes are not two settings, they are two trades: kinematic plays the plan back and answers
 * in about half a minute, physics steps every frame and answers in about two. A surface that offers
 * the choice without the number is asking a person to find out by waiting, so this module runs **one
 * episode of each phase** through the same code the run will use and multiplies by the counts.
 *
 * It is also the refusal. The physics probe is a real stepped episode through `sim/physics.py`, so a
 * machine with no simulator, a wheel that will not import or a scene MuJoCo will not compile comes
 * back as a sentence here — before the surface starts anything — rather than as a run that quietly
 * did the kinematic thing instead.
 */
import { cpus, loadavg } from 'node:os';
import type { ScenePlan } from '../../shared/scene.ts';
import type { ExperimentMode, ExperimentModeCost } from '../../shared/experiment.ts';
import { generateDemonstrations } from '../generate/index.ts';
import { PhysicsSession, generatePhysicalDemonstrations, rollOutPlanPhysically } from '../generate/physics.ts';
import { SO101_GRIPPER_OPEN } from '../generate/index.ts';
import { drawHeldOut } from './evaluate.ts';
import { resolvePhysicsInterpreter } from '../env/index.ts';
import { PHYSICS } from '../../shared/physics.ts';

/** How many episodes a cost is quoted for when the caller names none, matching the run's default. */
const DEFAULT_EPISODES = 200;

/**
 * One phase's measured cost, and the sentence that says where the number came from.
 *
 * Nothing here is a constant from a previous machine: the per-episode millisecond count is timed
 * now, and the basis says how many episodes it was timed over.
 */
export async function measureMode(options: {
  readonly mode: ExperimentMode;
  readonly plan: ScenePlan;
  readonly episodes?: number;
  readonly heldOut?: number;
  readonly profile: string;
  readonly python?: string | null;
  readonly simRoot: string;
}): Promise<ExperimentModeCost> {
  const episodes = options.episodes ?? DEFAULT_EPISODES;
  const heldOut = options.heldOut ?? episodes;
  const machine = `${cpus().length} cores, load ${(loadavg()[0] ?? 0).toFixed(2)}`;

  if (options.mode === 'kinematic') {
    const started = performance.now();
    generateDemonstrations({ plan: options.plan, episodes: 1, seed: 7 });
    const perEpisode = performance.now() - started;

    /**
     * The held-out draw is timed through its own function rather than approximated from the
     * demonstration cost: it draws scenes in blocks of ten with their own seeds, and on this machine
     * that is several times what one demonstration costs. An estimate assembled from the cheaper
     * phase understated a run by five times when this module was first written.
     */
    const sample = Math.min(20, Math.max(2, heldOut));
    const drawing = performance.now();
    drawHeldOut({ plan: options.plan, scenes: sample, seed: 7 + 1_000_003 });
    const perScene = (performance.now() - drawing) / sample;

    const expectedMs = Math.round(perEpisode * episodes + perScene * heldOut);
    return {
      mode: 'kinematic',
      expectedMs,
      perEpisodeMs: Math.round(perEpisode * 10) / 10,
      basis: `one demonstration planned in ${(perEpisode / 1000).toFixed(2)} s and one held-out scene drawn in ${(perScene / 1000).toFixed(2)} s here, times ${episodes} and ${heldOut}, on ${machine}`,
      refusal: null,
    };
  }

  let session: PhysicsSession | null = null;
  try {
    const interpreter = await resolvePhysicsInterpreter({ profile: options.profile, configured: options.python ?? null, root: options.simRoot });
    session = new PhysicsSession({ python: interpreter, simRoot: options.simRoot });
    const probed = await session.probe();

    const started = performance.now();
    const report = await generatePhysicalDemonstrations({ plan: options.plan, episodes: 1, seed: 7, session });
    const perDemo = performance.now() - started;

    const scene = report.episodes[0];
    if (scene === undefined) throw new Error('the probe episode produced nothing to measure');
    const evaluation = performance.now();
    await rollOutPlanPhysically({
      plan: options.plan,
      scenes: [{ index: scene.index, scene: 0, cupStart: scene.cupStart, drawerOpen: scene.drawerOpen, start: [...scene.start.slice(0, 5), SO101_GRIPPER_OPEN] }],
      seed: 7,
      session,
    });
    const perEval = performance.now() - evaluation;

    const expectedMs = Math.round(perDemo * episodes + perEval * heldOut);
    return {
      mode: 'physics',
      expectedMs,
      perEpisodeMs: Math.round(perDemo * 10) / 10,
      basis: `MuJoCo ${probed.version} stepped one demonstration in ${(perDemo / 1000).toFixed(2)} s and one held-out scene in ${(perEval / 1000).toFixed(2)} s here, on ${machine}`,
      refusal: null,
    };
  } catch (error) {
    return {
      mode: 'physics',
      expectedMs: null,
      perEpisodeMs: null,
      basis: 'no estimate: the simulator has not been shown to step on this machine',
      refusal: `physics cannot start on this machine: ${error instanceof Error ? error.message : String(error)}`,
    };
  } finally {
    await session?.close().catch(() => undefined);
  }
}

/** The declared physics a run will use, so a surface can print it beside the mode it is offering. */
export function physicsDeclarationLine(): string {
  return `dt ${(PHYSICS.timestepS * 1000).toFixed(2)} ms · friction ${PHYSICS.frictionRange.low}–${PHYSICS.frictionRange.high} · cup mass ×${PHYSICS.cupMassScaleRange.low}–${PHYSICS.cupMassScaleRange.high} · gain ${PHYSICS.gainRange.low}–${PHYSICS.gainRange.high} N m/rad`;
}
