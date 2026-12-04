/**
 * One call from a sentence to a signed claim.
 *
 * This is the composition, and the composition is the product: every piece below already exists —
 * the resolver, the reachability refusal, the scene compiler, the demonstration generator, the
 * design card, the Kaggle launcher, the statistics sidecar, the claim writer and the bundle writer —
 * and what nobody had joined is the order they have to run in for the answer to be trustworthy.
 *
 * The order is not a preference. Possibility comes before spending, because a cup wider than the jaw
 * is a fact available in the first second. The design comes before training, because a predicate
 * written after the result is a caption. The evaluation comes before the claim, and the claim names
 * the environment, because a simulated number that reads as a hardware one is the failure this
 * whole build exists to prevent.
 *
 * And each step may refuse. A refusal is a sentence naming what is missing and where to put it, and
 * the run carries on to the steps that can still honestly answer — a fine-tune that cannot be
 * submitted leaves the untrained baseline as the first result, with an interval that says what it
 * is. What the run never does is pretend a step happened.
 */
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, loadavg, cpus, arch, platform, totalmem } from 'node:os';
import path from 'node:path';
import { compileScene } from '../../shared/scene-compile.ts';
import { assumptionsLine, resolveAssumptions, stableJson, type ScenePlan } from '../../shared/scene.ts';
import type {
  ExperimentClaim,
  ExperimentRequest,
  ExperimentResult,
  ExperimentSpec,
  ExperimentStep,
  FailureGroup,
  StepName,
  Trial,
} from '../../shared/experiment.ts';
import { SO101_JOINTS, SO101_PROXIES } from '../../shared/embodiment/so101.ts';
import { writeBundle } from '../bundle/index.ts';
import { writeClaim } from '../claim/index.ts';
import { canonicalJson } from '../claim/index.ts';
import { canDrive, readPolicy, rollOut, type PolicyEpisode, type PolicyScene } from './policy.ts';
import { fitLocally, readCheckpointAnswer, trainOnKaggle, type LocalFitPort, type TrainingAnswer, type TrainingPort } from './train.ts';
import { signingKey } from '../envelope/index.ts';
import { hashBytes } from '../hashing/blake3.ts';
import { findVerifier, verifierOpinion } from '../verifier/index.ts';
import { generateDemonstrations, GENERATOR, CONTROLLER, type GenerationReport } from '../generate/index.ts';
import { generatePhysicalDemonstrations, rollOutPlanPhysically, rollOutPhysics, PhysicsSession, type PhysicsReport } from '../generate/physics.ts';
import { PHYSICS, physicsLine } from '../../shared/physics.ts';
import { resolvePhysicsInterpreter } from '../env/index.ts';
import { writeGeneratedDataset } from '../lerobot/write.ts';
import { parseSentence } from './parse.ts';
import { checkPlan, pickedObject } from './reach.ts';
import { compare, drawHeldOut, rateOf, readSeal, referenceRoot, sealDesign, writeSeal, type HeldOutEpisode, type DesignSeal } from './evaluate.ts';
import { wilson } from '../../shared/stats.ts';
import { groupFailures, writeFailureViews } from './failures.ts';
import { StepLog } from '../audit/step-log.ts';
import { pairedOf, type PairArm } from './paired.ts';
import { auditPhysics } from '../audit/physics.ts';

/** The wall clock the product promises for a first result, and the number the run is judged against. */
export const FIRST_RESULT_BUDGET_MS = 10 * 60 * 1000;

/** Somewhere to put the record. The application passes its transcript; a command passes a file. */
export interface ExperimentRecord {
  append(row: { readonly kind: 'run-start' | 'operation' | 'refusal' | 'run-end'; readonly say: string; readonly data?: Readonly<Record<string, unknown>> }): void;
}

export interface ExperimentDeps {
  readonly record?: ExperimentRecord;
  /**
   * Each row as the run pushes it, before the run is over.
   *
   * A surface mounts on this rather than on the finished trial, because nine rows that appear when
   * the run ends are a log rather than a run being watched. The row a surface receives here is the
   * same row object the trial carries, so the window and the record cannot disagree.
   */
  readonly onStep?: (row: ExperimentStep) => void;
  /**
   * Stop, pressed by the person. The run checks it at every step boundary and throws there, so a
   * stopped run never writes a claim about work it did not finish.
   */
  readonly signal?: AbortSignal;
  /** The instant the run claims to have started, for a test that needs the same bytes twice. */
  readonly now?: () => Date;
  /** The verifier a stranger runs, which this run calls on the bundle it just wrote. */
  readonly verifier?: string | null;
  /**
   * The training step, when the caller wants to own it.
   *
   * The default is the real one — upload, submit, poll, collect — and a test injects a port that
   * answers without a network. There is no third behaviour: a run either has a checkpoint it can
   * name the origin of or it evaluates the untrained baseline and says so.
   */
  readonly training?: TrainingPort;
  /**
   * The fit on this machine, when the free tier refuses.
   *
   * The default runs `sim/train.py` in the interpreter the request names; a test injects a port that
   * answers without torch. It is only reached when a fit interpreter is named, so a run with no
   * python that can read the dataset evaluates the untrained baseline and says so.
   */
  readonly localFit?: LocalFitPort;
  /** The root holding `sim/`, for the kernel's two scripts. Defaults to the working directory. */
  readonly simRoot?: string;
}

const digestOf = async (value: unknown): Promise<string> => `blake3-${await hashBytes(new TextEncoder().encode(canonicalJson(value)))}`;

/** A step's row, timed from the instant it began. */
function step(name: StepName, status: ExperimentStep['status'], sentence: string, startedAt: number, data: Record<string, unknown> = {}): ExperimentStep {
  return { step: name, status, sentence, ms: Math.round(performance.now() - startedAt), data };
}

/**
 * The first two steps, on their own.
 *
 * These are the only two steps that can answer without spending anything, so they are the only two
 * a surface may ask for before it starts a run: a cup wider than the jaw is a fact available in the
 * first second, and a product that discovers it after two hundred demonstrations has spent the
 * person's ten minutes on a task it could have refused. `runExperiment` calls this rather than
 * repeating it, which is what stops the answer given here and the answer given later from being two
 * different answers to one sentence.
 *
 * Nothing is written: no folder, no scene, no dataset.
 */
export type SentenceReading =
  | {
      readonly ok: true;
      readonly spec: ExperimentSpec;
      readonly plan: ScenePlan;
      readonly rows: readonly ExperimentStep[];
      readonly sentence: string;
    }
  | {
      readonly ok: false;
      readonly spec: ExperimentSpec;
      readonly refused: 'parse' | 'reachability';
      readonly rows: readonly ExperimentStep[];
      readonly sentence: string;
    };

export function readSentence(sentence: string): SentenceReading {
  const parseStarted = performance.now();
  const parsed = parseSentence(sentence);
  if (!parsed.ok) {
    return { ok: false, spec: parsed.spec, refused: 'parse', rows: [step('parse', 'refused', parsed.sentence, parseStarted)], sentence: parsed.sentence };
  }
  const spec = parsed.spec;
  const planned = step(
    'parse',
    'ran',
    `${spec.task} · ${spec.objects.join(', ')} · ${spec.assumed.length} assumed numbers · ${spec.readings.length} readings`,
    parseStarted,
    { task: spec.task, objects: spec.objects, assumed: spec.assumed, readings: spec.readings },
  );

  const reachStarted = performance.now();
  const reach = checkPlan(parsed.plan);
  if (reach.refused !== null) {
    return {
      ok: false,
      spec,
      refused: 'reachability',
      rows: [planned, step('reachability', 'refused', reach.refused.sentence, reachStarted, { code: reach.refused.code, readings: reach.readings })],
      sentence: reach.refused.sentence,
    };
  }
  return {
    ok: true,
    spec,
    plan: parsed.plan,
    rows: [planned, step('reachability', 'ran', reach.sentence, reachStarted, { readings: reach.readings })],
    sentence: reach.sentence,
  };
}

/**
 * The run.
 *
 * Every step appends one row to the record before its result is used, because an action that cannot
 * be shown did not happen — and a person replaying this run reads the same nine rows it printed.
 */
export async function runExperiment(request: ExperimentRequest, deps: ExperimentDeps = {}): Promise<Trial> {
  const startedAt = deps.now?.() ?? new Date();
  const begun = performance.now();
  const runId = `experiment-${startedAt.toISOString().replace(/[:.]/g, '-')}`;
  const folder = path.resolve(request.folder);
  const episodes = request.episodes ?? 200;
  const heldOut = request.heldOut ?? 200;
  const seed = request.seed ?? 7;
  /** Which world the run measures in. Kinematic is the default and stays the default. */
  const mode = request.mode ?? 'kinematic';
  const profile = request.profile ?? path.join(homedir(), '.kepler');
  /** The interpreter the fit runs in: named by the request, else by the environment, else none. */
  const fitPython = request.fitPython ?? process.env['KEPLER_FIT_PYTHON'] ?? null;
  const record = deps.record ?? null;
  const steps: ExperimentStep[] = [];
  let stoppedAt: StepName | null = null;

  await mkdir(folder, { recursive: true });
  /** A reused folder must not audit the previous run's logs as if they were this run's. */
  if (mode === 'physics') await rm(path.join(folder, 'physics'), { recursive: true, force: true });
  /** The step log is only written when a simulator is stepped; kinematic has no contacts to read. */
  const stepLog = mode === 'physics' ? new StepLog(path.join(folder, 'physics')) : null;
  record?.append({ kind: 'run-start', say: `run ${runId}: "${request.sentence.trim()}"`, data: { folder, episodes, heldOut, seed } });

  const push = (row: ExperimentStep): void => {
    if (deps.signal?.aborted === true) throw new Error('stopped: the run was stopped before it finished, so no claim was written');
    // A step's outcome replaces the row that step was reporting while it ran, so a trial carries one
    // row per step and the reading of it does not depend on which of the two a reader found first.
    const seen = steps.findIndex((existing) => existing.step === row.step && existing.status === 'working');
    if (seen < 0) steps.push(row);
    else steps[seen] = row;
    record?.append({ kind: row.status === 'refused' ? 'refusal' : 'operation', say: `${row.step} · ${row.sentence}`, data: { ...row.data, step: row.step, status: row.status, ms: row.ms } });
    deps.onStep?.(row);
  };

  /**
   * What a long step says while it is still running.
   *
   * The one step here whose length nothing in this build controls is the environment a physics run
   * steps in, which a first launch builds with `pip`. Without this the panel showed the step before
   * it for the whole install: two of nine, twelve minutes, no word about why.
   */
  let announcedAt = 0;
  const announce = (sentence: string): void => {
    const now = performance.now();
    if (now - announcedAt < 400) return;
    announcedAt = now;
    push(step('demonstrate', 'working', sentence, demoStarted, { environment: true }));
  };

  const finish = (spec: Trial['spec'], result: ExperimentResult | null, failures: readonly FailureGroup[], claim: ExperimentClaim | null, said: string): Trial => {
    const load = loadavg().map((value) => Math.round(value * 100) / 100);
    const cores = cpus().length;
    const judged = (load[0] ?? 0) <= cores;
    const trial: Trial = {
      version: 1,
      runId,
      startedAt: startedAt.toISOString(),
      spec,
      steps,
      result,
      failures,
      claim,
      stoppedAt,
      sentence: said,
      wallClock: {
        ms: Math.round(performance.now() - begun),
        load,
        cores,
        judged,
        note: judged
          ? `the machine was below its ${cores} cores, so the duration is judged`
          : `the load was ${(load[0] ?? 0).toFixed(2)} on ${cores} cores, so the duration is printed not judged`,
      },
      folder,
    };
    record?.append({ kind: 'run-end', say: trial.sentence, data: { wallClock: trial.wallClock, stoppedAt } });
    return trial;
  };

  // --- 1 and 2. the sentence, and whether it is possible -------------------------------------
  // The same reading a surface asks for before it starts a run: one implementation, so the refusal
  // a person sees in the first second is the refusal the run would have produced.
  const read = readSentence(request.sentence);
  for (const row of read.rows) push(row);
  if (!read.ok) {
    stoppedAt = read.refused;
    return finish(read.spec, null, [], null, read.sentence);
  }
  const spec = read.spec;
  const plan: ScenePlan = read.plan;

  // --- 3. the scene -------------------------------------------------------------------------
  const sceneStarted = performance.now();
  const arm = { joints: SO101_JOINTS, proxies: SO101_PROXIES, base: plan.robot.base };
  const compiled = compileScene(plan, arm);
  const planHash = await digestOf(plan);
  const mjcfHash = await digestOf(compiled.xml);
  await writeFile(path.join(folder, 'scene.mjcf'), compiled.xml);
  await writeFile(path.join(folder, 'scene.plan.json'), `${JSON.stringify(plan, null, 2)}\n`);
  const assumed = resolveAssumptions(plan);
  push(
    step(
      'scene',
      'ran',
      `scene.mjcf written · ${compiled.bodies.length} bodies · ${compiled.xml.length} bytes · ${assumptionsLine(assumed)}${compiled.warnings.length === 0 ? '' : ` · warning: ${compiled.warnings.join('; ')}`}`,
      sceneStarted,
      { planHash, mjcfHash, bodies: compiled.bodies.length, assumed: assumed.map((entry) => ({ what: entry.what, value: entry.value, unit: entry.unit })), warnings: compiled.warnings },
    ),
  );

  // --- 4. the demonstrations ----------------------------------------------------------------
  const demoStarted = performance.now();
  let generated: GenerationReport;
  /**
   * The physics session, when the run asked for it.
   *
   * It is opened here because this is the first step that steps anything, and it is held for the
   * evaluation: the same scene, the same backend, one process. A run whose backend cannot be reached
   * refuses at this step with the sentence naming the interpreter, rather than reporting a physics
   * number it never measured.
   */
  let physical: PhysicsReport | null = null;
  let session: PhysicsSession | null = null;
  if (mode === 'physics') {
    try {
      const interpreter = await resolvePhysicsInterpreter({
        profile,
        configured: request.python ?? null,
        root: deps.simRoot ?? process.cwd(),
        ...(request.environmentTimeoutMs === undefined ? {} : { timeoutMs: request.environmentTimeoutMs }),
        report: (progress) => {
          announce(
            progress.kind === 'failed'
              ? `building the simulator environment · ${progress.reason}`
              : progress.kind === 'done'
                ? `building the simulator environment · ready at ${progress.python}`
                : `building the simulator environment · ${progress.text}`,
          );
        },
      });
      session = new PhysicsSession({ python: interpreter, simRoot: deps.simRoot ?? process.cwd() });
      const probed = await session.probe();
      physical = await generatePhysicalDemonstrations({
        plan,
        episodes,
        seed,
        session,
        ...(stepLog === null ? {} : { onFrame: (row) => stepLog.add(row) }),
        // Stepping two hundred demonstrations is a couple of minutes with nothing else to say for
        // itself, so the row says where it has got to rather than leaving a clock as the only sign.
        onEpisode: (phase, episode, succeeded) => {
          stepLog?.endEpisode(phase, episode, succeeded);
          if (episode % 25 === 0) announce(`stepped ${String(episode)} of ${String(episodes)} demonstrations in physics · ${String(probed.version)}`);
        },
      });
      generated = physical.kinematic;
      record?.append({ kind: 'operation', say: `physics ${probed.version} on ${probed.python}`, data: { physics: physical.timing } });
    } catch (error) {
      await session?.close().catch(() => undefined);
      stoppedAt = 'demonstrate';
      const sentence = `physics mode refused: ${error instanceof Error ? error.message : String(error)}`;
      push(step('demonstrate', 'refused', sentence, demoStarted));
      return finish(spec, null, [], null, sentence);
    }
  } else {
    try {
      generated = generateDemonstrations({ plan, episodes, seed });
    } catch (error) {
      stoppedAt = 'demonstrate';
      const sentence = `this scene cannot generate demonstrations: ${error instanceof Error ? error.message : String(error)}`;
      push(step('demonstrate', 'refused', sentence, demoStarted));
      return finish(spec, null, [], null, sentence);
    }
  }
  const demonstrated = physical === null ? generated.episodes : physical.episodes;
  const provenance = {
    kind: 'generated' as const,
    generator: GENERATOR,
    generatorVersion: 1,
    sampling: physical === null ? ('scripted-kinematic' as const) : ('physics' as const),
    controller: CONTROLLER,
    seed,
    episodes: demonstrated.length,
    state: physical === null
      ? 'six joint angles and the jaw, in radians; there are no images and no contact in this dataset, and the motion is a kinematic carry rather than a physical grasp'
      : `six joint angles and the jaw, in radians, read out of MuJoCo after each ${(1 / 30).toFixed(4)} s frame; the object's pose is the simulator's own, so an episode whose grasp failed left the cup on the table, and the physical parameters each episode drew are carried beside the range they came from`,
    scene: { sentence: plan.sentence, planHash, mjcfHash, assumed, warnings: compiled.warnings },
    variation: [...generated.coverage, ...(physical === null ? [] : physical.coverage)]
      .filter((coverage) => coverage.axis.unit !== 'stratum')
      .map((coverage) => ({
        name: coverage.axis.name,
        unit: coverage.axis.unit,
        low: coverage.axis.low,
        high: coverage.axis.high,
        observedLow: coverage.observedLow,
        observedHigh: coverage.observedHigh,
        strataHit: coverage.strataHit,
        strata: coverage.strata,
      })),
    success: physical === null ? generated.success : physical.success,
    reach: generated.reach,
    physics:
      physical === null
        ? null
        : {
            simulator: 'MuJoCo',
            declared: physical.declared,
            draws: physical.episodes.map((episode) => ({ index: episode.index, ...episode.draw })),
            graspFailures: physical.graspFailures,
          },
  };
  const datasetFolder = path.join(folder, 'dataset');
  await writeGeneratedDataset({
    root: datasetFolder,
    robotType: 'so101',
    task: plan.sentence,
    fps: 30,
    jointNames: SO101_JOINTS.map((joint) => joint.name),
    episodes: demonstrated.map((episode) => ({
      index: episode.index,
      timestamps: episode.frames.map((frame) => frame.timestamp),
      states: episode.frames.map((frame) => frame.state),
      actions: episode.frames.map((frame) => frame.action),
      cup: episode.frames.map((frame) => frame.cup),
      drawer: episode.frames.map((frame) => frame.drawer),
      success: episode.frames.map((frame) => frame.success),
    })),
    provenance,
  });
  const covered = generated.coverage.map((coverage) => `${coverage.axis.name} ${coverage.strataHit} of ${coverage.strata}`).join(', ');
  const demonstratedSuccess = physical === null ? generated.success : physical.success;
  const physicsSentence =
    physical === null
      ? ''
      : ` · ${physicsLine()} · stepped ${physical.timing.perEpisodeMs} ms per episode over ${physical.timing.steps} steps (${(physical.timing.wallMs / 1000).toFixed(1)} s wall, load ${(physical.timing.load[0] ?? 0).toFixed(2)} on ${physical.timing.cores} cores) · ${physical.graspFailures} of ${physical.episodes.length} grasps failed to lift the cup`;
  push(
    step(
      'demonstrate',
      'ran',
      `${demonstrated.length} demonstrations, ${demonstratedSuccess.succeeded} of them succeeding at the scene's own predicate · generated by ${GENERATOR} with ${CONTROLLER}, seed ${seed} · variation: ${covered}${generated.warnings.length === 0 ? '' : ` · ${generated.warnings.join('; ')}`}${physicsSentence}`,
      demoStarted,
      { dataset: datasetFolder, generated: provenance, refusedDraws: generated.refused, ...(physical === null ? {} : { physics: physical.timing, graspFailures: physical.graspFailures }) },
    ),
  );

  // --- 5. the evaluation, fixed before training ---------------------------------------------
  const designStarted = performance.now();
  const trainingDraw = { successes: demonstratedSuccess.succeeded, trials: demonstratedSuccess.total, rate: demonstratedSuccess.total === 0 ? 0 : demonstratedSuccess.succeeded / demonstratedSuccess.total };
  const family = 'this run: the held-out draw against the demonstration draw, same scripted controller (1 test)';
  const seal: DesignSeal = await sealDesign({ plan, planHash, heldOut, seed: seed + 1_000_003, baselineRate: trainingDraw.rate, family });
  const sealFile = await writeSeal(folder, seal);
  const seconds = Math.round((performance.now() - begun) / 1000);
  push(
    step(
      'design',
      'ran',
      `sealed before training: ${seal.sample.episodes} held-out scenes nested in scenes, unit episode, ${seal.design.statistic}, unpaired, ${seal.design.resolvesPoints === 0 ? (trainingDraw.rate >= 0.999 ? 'resolves no difference because the baseline drew every demonstration, so the held-out check has no headroom' : 'resolves no difference this many episodes could see') : `resolves ${seal.design.resolvesPoints.toFixed(1)} points at 80% power`} · predicate "${seal.predicate.sentence}" · seal ${seal.digest.slice(0, 20)}… at ${seconds} s`,
      designStarted,
      { seal: sealFile, digest: seal.digest, design: seal.design, predicate: seal.predicate, family },
    ),
  );

  // --- 6. training ----------------------------------------------------------------------------
  const trainStarted = performance.now();
  const training = await attemptTraining({
    profile,
    plan,
    planHash,
    folder,
    seed,
    episodes,
    /** The recorded recipe is four hundred: forty on a T4 reached 0.006 loss and 0 of 200 scenes. */
    epochs: request.epochs ?? 400,
    /** Empty means "this account's kernel": the trainer resolves it from the credential. */
    kernel: request.kernel ?? '',
    elapsedMs: performance.now() - begun,
    train: deps.training ?? trainOnKaggle,
    checkpoint: request.checkpoint ?? null,
    fit: fitPython === null ? null : { python: fitPython, local: deps.localFit ?? fitLocally },
    simRoot: deps.simRoot ?? process.cwd(),
  });
  push(step('train', training.status, training.sentence, trainStarted, training.data));

  // --- 7. the evaluation ----------------------------------------------------------------------
  const evalStarted = performance.now();
  const sealed = await readSeal(sealFile, seal.digest, planHash);
  if (!sealed.ok) {
    stoppedAt = 'evaluate';
    await session?.close();
    session = null;
    push(step('evaluate', 'refused', sealed.sentence, evalStarted));
    return finish(spec, null, [], null, sealed.sentence);
  }
  const drawStarted = performance.now();
  const held = drawHeldOut({ plan: plan, scenes: heldOut, seed: seed + 1_000_003 });
  /**
   * The arm that is scored.
   *
   * When a checkpoint came home the held-out scenes are driven by **it**, closed loop, and the number
   * is the trained policy's. When one did not, the same scenes are scored with the scripted controller
   * that produced the demonstrations, and the metric says `untrained baseline` rather than letting a
   * scripted number stand in for a learned one.
   */
  const scenes: PolicyScene[] = held.episodes
    .filter((episode) => episode.notRun === null && episode.start.length > 0)
    .map((episode) => ({ index: episode.index, scene: episode.scene, cupStart: episode.cupStart, drawerOpen: episode.drawerOpen, start: episode.start }));
  /**
   * Whether this run promised learned weights, and can use them.
   *
   * A run that named a checkpoint, or whose training step reported one, has promised a policy's
   * number. From that promise on, every path that cannot produce the policy refuses the evaluation:
   * absent weights, an unreadable record, an observation the rollout cannot build, a width that
   * disagrees. The scripted controller is the honest answer only when nothing was trained — and then
   * the metric, the policy record and the surface all say `untrained baseline`, which is a label and
   * not a fallback. A run that scored the plan after promising a policy would be the one lie this
   * build exists to prevent.
   */
  const promised = request.checkpoint !== undefined || training.status === 'ran';
  const refuseEvaluation = async (sentence: string): Promise<Trial> => {
    stoppedAt = 'evaluate';
    await session?.close();
    session = null;
    push(step('evaluate', 'refused', sentence, evalStarted));
    return finish(spec, null, [], null, sentence);
  };
  if (promised && training.checkpointText === null) {
    return await refuseEvaluation(`the run was asked to evaluate learned weights and no checkpoint arrived: ${training.sentence}`);
  }
  const reading = training.checkpointText === null ? null : readPolicy(training.checkpointText);
  if (reading !== null && !reading.ok) return await refuseEvaluation(reading.sentence);
  if (reading !== null && reading.ok && scenes.length > 0) {
    const usable = canDrive(reading.policy, scenes[0] as PolicyScene);
    if (!usable.ok) return await refuseEvaluation(usable.sentence);
  }
  /**
   * Which arm is stepped on the sealed scenes.
   *
   * In kinematic mode this is `rollOut`, unchanged. In physics mode both arms go through the
   * simulator: a checkpoint is a closed loop of its own outputs, and with no checkpoint the scripted
   * plan is executed on scenes it was not fitted to — which is the untrained baseline in a world that
   * can drop the cup, rather than the plan's own intent read back to it.
   */
  let rolled: PolicyEpisode[] | null = null;
  /** The scripted arm on the same scenes, when a trained arm also ran. */
  let baselineEpisodes: readonly PairArm[] | null = null;
  if (mode === 'physics' && session !== null && scenes.length > 0) {
    if (reading !== null && reading.ok) {
      baselineEpisodes = await rollOutPlanPhysically({
        plan,
        scenes,
        seed: seed + 1_000_003,
        session,
        ...(stepLog === null ? {} : { onFrame: (row) => stepLog.add(row), onEpisode: (phase, episode, succeeded) => stepLog.endEpisode(phase, episode, succeeded) }),
      });
      rolled = await rollOutPhysics({
        plan,
        policy: reading.policy,
        scenes,
        seed: seed + 1_000_003,
        session,
        ...(stepLog === null ? {} : { onFrame: (row) => stepLog.add(row), onEpisode: (phase, episode, succeeded) => stepLog.endEpisode(phase, episode, succeeded) }),
      });
    } else {
      rolled = await rollOutPlanPhysically({
        plan,
        scenes,
        seed: seed + 1_000_003,
        session,
        ...(stepLog === null ? {} : { onFrame: (row) => stepLog.add(row), onEpisode: (phase, episode, succeeded) => stepLog.endEpisode(phase, episode, succeeded) }),
      });
    }
  } else if (reading !== null && reading.ok && scenes.length > 0) {
    rolled = rollOut({ plan, policy: reading.policy, scenes });
    baselineEpisodes = held.episodes;
  }
  const paired = baselineEpisodes !== null && rolled !== null ? await pairedOf(baselineEpisodes, rolled) : null;
  const evaluated = rolled ?? held.episodes;
  const trained = rolled !== null && reading !== null && reading.ok;
  await session?.close();
  session = null;
  const logFailures = stepLog === null ? [] : await stepLog.flush();
  const readAudit = stepLog === null
    ? null
    : await auditPhysics(path.join(folder, 'physics')).catch((error: unknown) => ({
        checked: 0,
        flags: [],
        sentence: `the physics step log could not be read, so no audit was run: ${error instanceof Error ? error.message : String(error)}`,
      }));
  const audit = readAudit === null || logFailures.length === 0
    ? readAudit
    : {
        ...readAudit,
        sentence: `${readAudit.sentence} · ${logFailures.length} step log${logFailures.length === 1 ? '' : 's'} could not be written (${logFailures[0] ?? 'no reason'}), so this audit is incomplete`,
      };
  const rate = await rateOf(evaluated, 'scene');
  const comparisons = await compare(rate, trainingDraw, family);
  const drawMs = Math.round(performance.now() - drawStarted);
  const clustered = rate.clustered;
  const notRun = evaluated.filter((episode) => episode.notRun !== null).length;
  const hardware = training.run === null ? null : (typeof training.run['card'] === 'string' ? (training.run['card'] as string) : `${String(training.run['device'] ?? 'a device')} (${String(training.run['backend'] ?? 'unknown')})`);
  const result: ExperimentResult = {
    metric: trained
      ? `held-out success rate of the trained policy${reading !== null && reading.ok ? ` (${reading.policy.backend} on ${reading.policy.card ?? reading.policy.device})` : ''}, rolled out closed loop on the sealed generated scenes${physical === null ? '' : ', stepped in MuJoCo'}`
      : physical === null
        ? 'held-out success rate of the scripted controller, which is the untrained baseline: no learned weights were evaluated'
        : 'held-out success rate of the scripted controller stepped in MuJoCo on the sealed scenes, which is the untrained baseline: no learned weights were evaluated, and the scenes and the demonstrations it was fitted on are both generated by this run',
    audit,
    paired,
    rate,
    policy: trained
      ? { name: training.policyName, kind: 'trained', checkpoint: training.checkpointHash }
      : { name: `${GENERATOR} ${CONTROLLER} (untrained baseline)`, kind: 'untrained-baseline', checkpoint: null },
    environment:
      physical === null
        ? {
            kind: 'kinematic-simulation',
            simulator: `${GENERATOR} version 1`,
            models: trained
              ? 'a fitted joint-space policy driving the SO-101 chain one frame at a time, with the grasped object carried when its own jaw is closed: the scene is still kinematic, so the number says what the learned policy does inside it and not what a physical arm would do'
              : 'a scripted joint-space spline solved against the SO-101 chain, with the grasped object carried kinematically: no contact, no friction, no physics stepping, and no images',
            physicsStepped: false,
            hardware,
          }
        : {
            kind: 'physics-simulation',
            simulator: `MuJoCo, stepping scene.mjcf at ${(PHYSICS.timestepS * 1000).toFixed(3)} ms per step, ${PHYSICS.substepsPerFrame} steps per written frame`,
            models: trained
              ? 'a fitted joint-space policy commanding a position servo per joint inside MuJoCo, with the jaw closing on the cup through contact and friction: what an episode shows is what the simulator did, so a policy that cannot see the object slip does not get told about it'
              : 'the scripted joint-space spline commanding a position servo per joint inside MuJoCo, with a two-finger jaw closing on the cup through contact and friction: the plan is the same plan the kinematic mode plays back, and the cup moves only because a hand is holding it',
            physicsStepped: true,
            hardware,
          },
    mode,
    heldOut: { scenes: new Set(evaluated.map((episode) => episode.scene)).size, episodes: evaluated.length, notRun },
    trainingDraw,
    comparisons,
    family,
  };
  push(
    step(
      'evaluate',
      'ran',
      `${rate.successes} of ${rate.trials} held-out episodes succeeded: ${(rate.rate * 100).toFixed(1)}% [${(rate.low * 100).toFixed(1)}, ${(rate.high * 100).toFixed(1)}] Wilson 95 · over ${clustered?.clusters ?? 0} scenes ${clustered === null ? 'no cluster interval' : `${(clustered.low * 100).toFixed(1)}–${(clustered.high * 100).toFixed(1)}`} · design effect ${clustered === null ? 'n/a' : clustered.designEffect.toFixed(2)} · ${drawMs} ms for the draw`,
      evalStarted,
      { rate, comparisons, notRun: held.notRun, paired },
    ),
  );

  // --- 8. the failures -------------------------------------------------------------------------
  const failureStarted = performance.now();
  const failures = groupFailures(plan, evaluated);
  const views = await writeFailureViews(folder, plan, failures, evaluated);
  const top = failures[0];
  push(
    step(
      'failures',
      'ran',
      failures.length === 0
        ? 'no failure to explain: every held-out episode met the predicate'
        : `${failures.length} cause${failures.length === 1 ? '' : 's'} among ${failures.reduce((sum, group) => sum + group.count, 0)} failures · the largest is ${top?.count} (${((top?.shareOfFailures ?? 0) * 100).toFixed(0)}%): ${top?.cause} · episode ${top?.example.episode}, frame ${top?.example.frame}, ${top?.example.joint} at ${top?.example.jointValue.toFixed(2)}${views.length === 0 ? '' : ` · drawn at ${views[0]}`}`,
      failureStarted,
      { failures, views, audit },
    ),
  );

  // --- 9. the claim ----------------------------------------------------------------------------
  const claimStarted = performance.now();
  const claim = await fileClaim({
    request,
    folder,
    spec,
    plan,
    planHash,
    result,
    rate,
    training,
    heldOutEpisodes: evaluated,
    seal,
    presence: request.presence,
    verifier: deps.verifier === undefined ? findVerifier() : deps.verifier,
    startedAt,
  });
  push(step('claim', claim.verified ? 'ran' : 'refused', claim.sentence, claimStarted, { claim }));

  const band = `${(rate.rate * 100).toFixed(1)}% [${(rate.low * 100).toFixed(1)}, ${(rate.high * 100).toFixed(1)}] over ${rate.trials} held-out episodes`;
  const said = claim.verified
    ? `${band}, and the claim verifies with no Kepler installed`
    : `${band}. The claim is written and the run stops at the signature: ${claim.sentence}`;
  return finish(spec, result, failures, claim, said);
}

/**
 * The training step: the generated dataset goes up, a free-tier GPU fits it, the weights come home.
 *
 * Three facts are checked in the order a person would fix them. A run that has already spent the
 * product's ten-minute first-result promise does not start a job it cannot wait for. A machine with no
 * credential cannot submit anything, and the sentence names all three places a credential can come
 * from. And the quota is read from this book before a session is opened, because the free tier is a
 * budget and a budget the product does not count is a budget the product spends.
 *
 * What the run does with a refusal is the interesting part: it evaluates anyway, and the number it
 * reports is the untrained baseline's, labelled as such in the metric, the policy and the claim.
 */
async function attemptTraining(options: {
  readonly profile: string;
  readonly plan: ScenePlan;
  readonly planHash: string;
  readonly folder: string;
  readonly seed: number;
  readonly episodes: number;
  readonly epochs: number;
  readonly kernel: string;
  readonly elapsedMs: number;
  readonly train: TrainingPort;
  readonly checkpoint: string | null;
  readonly fit: { readonly python: string; readonly local: LocalFitPort } | null;
  readonly simRoot: string;
}): Promise<TrainingAnswer> {
  /** A checkpoint the caller already has is the run's weights: there is nothing to train and nothing to submit. */
  if (options.checkpoint !== null) return await readCheckpointAnswer(options.checkpoint);

  const elapsed = Math.round(options.elapsedMs / 1000);
  let remote: TrainingAnswer;
  if (options.elapsedMs >= FIRST_RESULT_BUDGET_MS) {
    remote = {
      status: 'refused',
      sentence: `the free-tier fit was not started: ${elapsed} s had already passed and the product's promise is a first result inside ten minutes`,
      data: { reason: 'budget', elapsedMs: Math.round(options.elapsedMs) },
      policyName: 'no checkpoint',
      checkpointHash: null,
      checkpointText: null,
      run: null,
      hours: null,
    };
  } else {
    try {
      remote = await options.train({
        plan: options.plan,
        folder: options.folder,
        kernelSlug: options.kernel,
        /**
         * One dataset per run, not a new version of one name.
         *
         * Kaggle mounts the version a kernel's dataset source was first attached to: a second run
         * that adds version 117 of one slug still trains on version 1, so the fit silently read four
         * episodes instead of two hundred. A fresh slug has one version and no history to be pinned
         * to, which is what makes the dataset that travels the dataset this run generated.
         */
        datasetSlug: `kepler-gen-${options.planHash.slice(0, 8)}-${options.seed}-${Date.now().toString(36).slice(-6)}`,
        epochs: options.epochs,
        episodes: options.episodes,
        seed: options.seed,
        profile: options.profile,
        simRoot: options.simRoot,
        planHash: options.planHash,
      });
    } catch (error) {
      const said = error instanceof Error ? error.message : String(error);
      remote = {
        status: 'refused',
        sentence: `the free-tier fit did not run: the submission raised ${said}`,
        data: { reason: 'threw', detail: said },
        policyName: 'no checkpoint',
        checkpointHash: null,
        checkpointText: null,
        run: null,
        hours: null,
      };
    }
  }
  if (remote.status === 'ran') return remote;

  /**
   * The free tier refused. The fit this machine can still do is the run's own dataset on its own CPU,
   * in a process the caller named — and it is attempted rather than assumed, so the sentence the
   * train row carries is the one the fit printed rather than a promise that one would have worked.
   */
  if (options.fit === null) {
    return {
      ...remote,
      sentence: `${remote.sentence}. No fit on this machine was attempted because no interpreter for one was named: set KEPLER_FIT_PYTHON or pass --fit-python, or the evaluation below is the untrained baseline's, and its interval says so`,
      data: { ...remote.data, localFit: 'not attempted: no fit interpreter was named' },
    };
  }
  const local = await options.fit.local({
    dataset: path.join(options.folder, 'dataset'),
    folder: options.folder,
    python: options.fit.python,
    simRoot: options.simRoot,
    epochs: options.epochs,
    hidden: 128,
    seed: options.seed,
  });
  if (local.status === 'ran') {
    return {
      ...local,
      sentence: `${local.sentence} · the free tier refused first: ${remote.sentence}`,
      data: { ...local.data, freeTier: remote.data },
    };
  }
  return {
    ...local,
    sentence: `training did not run on either path. ${remote.sentence}. On this machine: ${local.sentence}`,
    data: { ...local.data, freeTier: remote.data },
  };
}

/**
 * The claim, written, bundled and checked by the stranger's verifier.
 *
 * Seven pins, and the run states where each came from: the policy is the controller's identity, the
 * checkpoint is the same controller's definition when nothing was trained — and the evidence file
 * says in words that it is not learned weights, because a pin whose name implies weights would be
 * the most expensive kind of quiet lie.
 */
async function fileClaim(options: {
  readonly request: ExperimentRequest;
  readonly folder: string;
  readonly spec: Trial['spec'];
  readonly plan: ScenePlan;
  readonly planHash: string;
  readonly result: ExperimentResult;
  readonly rate: ExperimentResult['rate'];
  readonly training: TrainingAnswer;
  readonly heldOutEpisodes: readonly HeldOutEpisode[];
  readonly seal: DesignSeal;
  readonly presence: { readonly present: boolean; readonly how: string };
  readonly verifier: string | null;
  readonly startedAt: Date;
}): Promise<ExperimentClaim> {
  const { rate, training, folder } = options;
  const policyRecord = {
    name: options.result.policy.name,
    kind: options.result.policy.kind,
    controller: CONTROLLER,
    generator: GENERATOR,
    environment: options.result.environment,
  };
  const controllerRecord = {
    controller: CONTROLLER,
    generator: GENERATOR,
    planHash: options.planHash,
    // The sampler is the environment's own answer rather than a second flag that could disagree.
    sampling: options.result.environment.physicsStepped ? 'physics' : 'scripted-kinematic',
    note: 'this is the controller definition that produced both the demonstrations and the held-out outcomes; it is not a set of learned weights, and no model was trained in this run',
  };
  const rigRecord = {
    kind: 'simulated',
    simulator: options.result.environment.simulator,
    physicsStepped: options.result.environment.physicsStepped,
    platform: platform(),
    arch: arch(),
    cpus: cpus().length,
    memoryBytes: totalmem(),
    node: process.version,
    machine: 'the laptop the run was executed on',
  };
  const referenceSetRoot = await referenceRoot(options.heldOutEpisodes);
  const evidence = {
    version: 1,
    run: options.spec.sentence,
    spec: options.spec,
    plan: options.plan,
    planHash: options.planHash,
    designSeal: options.seal,
    designSealDigest: options.seal.digest,
    result: options.result,
    episodes: options.heldOutEpisodes.map((episode) => ({ index: episode.index, scene: episode.scene, success: episode.success, notRun: episode.notRun })),
    environment: options.result.environment,
    rig: rigRecord,
    policy: policyRecord,
    training: { status: training.status, sentence: training.sentence },
    measuredAt: options.startedAt.toISOString(),
  };
  const evidenceFile = path.join(folder, 'result.json');
  const bytes = new TextEncoder().encode(`${JSON.stringify(evidence, null, 2)}\n`);
  await writeFile(evidenceFile, bytes);

  /** The recompute: the number is counted again from the evidence rather than taken from memory. */
  const rescored = (JSON.parse(new TextDecoder().decode(bytes)) as { episodes: readonly { success: boolean; notRun: string | null }[] }).episodes.filter(
    (episode) => episode.notRun === null,
  );
  const recomputed = rescored.length === 0 ? 0 : rescored.filter((episode) => episode.success).length / rescored.length;
  /** The interval is a number too; a rate that agrees while its bounds do not is not the same result. */
  const interval = rescored.length === 0 ? null : wilson(rescored.filter((episode) => episode.success).length, rescored.length);
  const intervalAgrees =
    interval !== null && Math.abs(interval.low - rate.low) <= 1e-9 && Math.abs(interval.high - rate.high) <= 1e-9;

  const written = await writeClaim({
    policyHash: await digestOf(policyRecord),
    checkpointHash: training.checkpointHash ?? (await digestOf(controllerRecord)),
    referenceSetRoot,
    evidenceHash: await digestOf(JSON.parse(new TextDecoder().decode(bytes)) as unknown),
    number: {
      metric: options.result.metric,
      successes: rate.successes,
      trials: rate.trials,
      rate: rate.rate,
      low: rate.low,
      high: rate.high,
      confidence: rate.confidence,
      method: rate.method,
      reported: rate.rate,
      recomputed,
      agrees: Math.abs(rate.rate - recomputed) <= 1e-9 && intervalAgrees,
    },
    design: {
      pairing: options.seal.design.pairing,
      stopping: 'fixed-horizon',
      strata: options.seal.design.strata.length,
      preregistered: true,
    },
    rigDigest: await digestOf(rigRecord),
    assistedBy: null,
    proposals: [],
    into: path.join(folder, 'claims'),
    writtenAt: options.startedAt.toISOString(),
  });

  if (written.refused || written.path === null) {
    return {
      id: written.claim.id,
      status: written.claim.status,
      pins: written.claim.pins.length,
      missing: written.claim.missing,
      path: '',
      ledger: written.ledger,
      bundle: null,
      verify: null,
      verified: false,
      presence: { present: options.presence.present, how: options.presence.how },
      sentence: `no claim was written: ${written.claim.incompleteReason ?? 'the writer refused it without a reason'}`,
    };
  }

  /**
   * The step logs the audit blamed, beside the claim that quotes them.
   *
   * A flag names a frame and a force; the file it was read from is what lets a stranger recompute
   * that flag instead of taking this run's word for it. Only flagged episodes travel: a full run's
   * logs are tens of megabytes and the other episodes are not evidence for anything the claim says.
   */
  const flaggedLogs: string[] = [];
  for (const flag of options.result.audit?.flags ?? []) {
    const file = path.join(folder, 'physics', `${flag.phase}-${String(flag.episode).padStart(4, '0')}.jsonl`);
    if ((await stat(file).catch(() => null))?.isFile() === true && !flaggedLogs.includes(file)) flaggedLogs.push(file);
  }
  const bundleFolder = path.join(folder, 'bundle');
  const signing = await signingKey();
  let bundle: string | null = null;
  let verify: string | null = null;
  let verified = false;
  let sentence: string;
  try {
    const made = await writeBundle({
      claim: written.claim,
      evidence: [evidenceFile, path.join(folder, 'design.sealed.json'), path.join(folder, 'scene.plan.json'), ...flaggedLogs],
      egress: [],
      into: bundleFolder,
      ai: 'off',
      key: signing.key,
      human: options.presence,
      signedAt: options.startedAt.toISOString(),
    });
    bundle = made.directory;
    if (options.verifier === null) {
      sentence = `the claim is written at ${written.path} and the bundle at ${bundle}, and this machine has no verifier to check it with`;
    } else {
      const opinion = await verifierOpinion(options.verifier, made.directory);
      verify = opinion.verdict;
      verified = /verdict\s+ok$/.test(verify ?? '');
      sentence =
        opinion.refused !== null
          ? `the claim is written at ${written.path} and its bundle at ${bundle}, and this machine cannot run the verifier that would check it: ${opinion.refused}`
          : verified
            ? `the claim is written at ${written.path} and its bundle verifies: ${verify}`
            : `the claim is written at ${written.path}, and the bundle does not verify: ${verify ?? 'the verifier printed no verdict'}`;
    }
  } catch (error) {
    sentence = `the claim is written at ${written.path} and was not bundled: ${error instanceof Error ? error.message : String(error)}`;
  }

  return {
    id: written.claim.id,
    status: written.claim.status,
    pins: written.claim.pins.length,
    missing: written.claim.missing,
    path: written.path,
    ledger: written.ledger,
    bundle,
    verify,
    verified,
    presence: { present: options.presence.present, how: options.presence.how },
    sentence,
  };
}

/**
 * Signing a claim a run already wrote, with a person at the machine.
 *
 * This is the other half of the refusal at step nine. A headless run cannot authorise a signature and
 * says so; the claim document it wrote is complete and its evidence is on disk, so the only thing
 * missing is the person. This function adds exactly that and nothing else: the same bundle writer,
 * the same evidence, the same verifier — which is what lets the number be signed tomorrow without
 * re-running a single episode.
 */
export async function signTrial(options: {
  readonly folder: string;
  readonly presence: { readonly present: boolean; readonly how: string };
  readonly verifier: string | null;
}): Promise<{ readonly verified: boolean; readonly verify: string | null; readonly bundle: string | null; readonly sentence: string }> {
  const folder = path.resolve(options.folder);
  const ledger = path.join(folder, 'claims');
  const entries = await readdir(ledger).catch(() => [] as string[]);
  const file = entries.filter((name) => name.endsWith('.json') && name !== 'ledger.jsonl').sort().pop();
  if (file === undefined) {
    return { verified: false, verify: null, bundle: null, sentence: `there is no claim in ${ledger} to sign: run the experiment first` };
  }
  if (!options.presence.present) {
    return { verified: false, verify: null, bundle: null, sentence: `nobody was at the machine, so nothing was signed: ${options.presence.how}` };
  }
  const claim = JSON.parse(await readFile(path.join(ledger, file), 'utf8')) as Parameters<typeof writeBundle>[0]['claim'];
  const evidence = ['result.json', 'design.sealed.json', 'scene.plan.json'].map((name) => path.join(folder, name));
  const signing = await signingKey();
  const made = await writeBundle({
    claim,
    evidence,
    egress: [],
    into: path.join(folder, 'bundle'),
    ai: 'off',
    key: signing.key,
    human: options.presence,
  });
  if (options.verifier === null) {
    return { verified: false, verify: null, bundle: made.directory, sentence: `signed by ${options.presence.how}, and this machine has no verifier to check it with` };
  }
  const opinion = await verifierOpinion(options.verifier, made.directory);
  const verify = opinion.verdict;
  const verified = /verdict\s+ok$/.test(verify ?? '');
  return {
    verified,
    verify,
    bundle: made.directory,
    sentence:
      opinion.refused !== null
        ? `signed by ${options.presence.how}, and this machine cannot run the verifier that would check it: ${opinion.refused}`
        : verified
          ? `signed by ${options.presence.how} and verified: ${verify}`
          : `signed, and the verifier refused it: ${verify ?? 'no verdict printed'}`,
  };
}

/** The scene a run compiled, for a caller that wants to look at it without re-parsing the sentence. */
export async function readScene(folder: string): Promise<ScenePlan> {
  return JSON.parse(await readFile(path.join(folder, 'scene.plan.json'), 'utf8')) as ScenePlan;
}

/** The trial as the record holds it, beside the evidence it names. */
export async function writeTrial(folder: string, trial: Trial): Promise<string> {
  const file = path.join(folder, 'trial.json');
  await writeFile(file, `${JSON.stringify(trial, null, 2)}\n`);
  return file;
}

export { pickedObject, stableJson };
