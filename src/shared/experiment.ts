/**
 * One sentence, nine steps, one claim — the vocabulary of the loop.
 *
 * The product's centre is a single call: type what you want, and the machine parses it, refuses it
 * if the arm cannot do it, builds a scene, generates demonstrations, fixes the evaluation before
 * anything is trained, trains, evaluates, finds the failures and hands back a signed claim. Every
 * part of that already exists in this build; what did not exist is the thing that composes them in
 * order and stops honestly at the first step that cannot run.
 *
 * Three facts are structural rather than conventional, and they are why this vocabulary is typed:
 *
 * **A step is in one of three states, and there is no fourth.** `ran`, `refused` and `skipped` —
 * a step that could not run says so in a sentence naming what to add and where, and the run stops
 * or degrades to what it can still answer. There is no "assumed ok", because a fabricated step taken
 * to reach the end is the one failure this product exists to make impossible.
 *
 * **An assumption is a listed line, never a quiet choice.** A sentence does not say the cup's height,
 * so the run says it assumed 60 mm, in the same list a person reads before anything is generated.
 *
 * **The result is either a number with its design or no number at all.** The design is sealed before
 * the evaluation and the evaluation reads the seal from disk, so a predicate written after the result
 * cannot exist: `ExperimentSeal` carries the digest that has to match, and the composer refuses a
 * design whose seal no longer agrees with the scene it is evaluating.
 */

/**
 * Which world the loop measures in.
 *
 * `kinematic` plays the plan back and carries the object at the tool, so nothing can fail.
 * `physics` steps the same plan in a simulator, so the object only moves because contact moved it
 * and an episode can fail. It is a field on the request and on the result, never a hidden flag: the
 * claim a run writes names its sampler, and a number whose world is not on it is a number about
 * nothing.
 */
export type ExperimentMode = 'kinematic' | 'physics';

/** What one mode would cost, measured on this machine, with the sentence saying what was timed. */
export interface ExperimentModeCost {
  readonly mode: ExperimentMode;
  /** Milliseconds the whole run would take, or null when the mode cannot run here at all. */
  readonly expectedMs: number | null;
  /** The per-episode cost that was timed, or null. */
  readonly perEpisodeMs: number | null;
  /** What was measured, in one sentence: how many episodes, how long, on how many cores. */
  readonly basis: string;
  /** The sentence refusing this mode on this machine, or null when it can run. */
  readonly refusal: string | null;
}

/** What a surface asks before it offers a mode: the sentence it would run. */
export interface ExperimentModeRequest {
  readonly mode: ExperimentMode;
  readonly sentence: string;
  readonly episodes?: number;
  readonly heldOut?: number;
}

/** The nine steps, in the order the run performs them, and the name each row carries. */
export const STEPS = [
  'parse',
  'reachability',
  'scene',
  'demonstrate',
  'design',
  'train',
  'evaluate',
  'failures',
  'claim',
] as const;

export type StepName = (typeof STEPS)[number];

export const STEP_LABEL: Readonly<Record<StepName, string>> = {
  parse: 'the sentence becomes a spec',
  reachability: 'the refusal that comes before spending anything',
  scene: 'the scene, with every assumed dimension listed',
  demonstrate: 'the demonstrations, labelled generated',
  design: 'the evaluation, fixed before training',
  train: 'training, through the Kaggle path',
  evaluate: 'the held-out evaluation',
  failures: 'the failures that share a cause',
  claim: 'the claim, written and signed',
};

/**
 * What a step did, or what it is doing.
 *
 * `working` exists for the one step whose length nothing in this build controls - building the
 * environment a physics run steps in - so a panel can say what it is waiting for and for how long
 * instead of showing a counter that has stopped. A step that finishes replaces its working row.
 */
export type StepStatus = 'ran' | 'refused' | 'skipped' | 'working';

/** One number nobody measured, named with the sentence that says why it exists. */
export interface StatedAssumption {
  /** What the line is about: `cup radius`, `drawer travel`, `robot base height`. */
  readonly what: string;
  /** The number the run used, and its unit, when the run used one. */
  readonly value: number | null;
  readonly unit: string | null;
  /** Why this number rather than another, in the words the person needs to judge it. */
  readonly because: string;
}

/** What the run understood, before it did anything with it. */
export interface ExperimentSpec {
  /** The sentence as typed. It is the only input the run has. */
  readonly sentence: string;
  /** The verb the sentence asks for, in the resolver's own words. */
  readonly task: 'pick-and-place' | 'pick' | 'open' | 'none';
  /** The objects the sentence named that this build can build. */
  readonly objects: readonly string[];
  /** The nouns it named that it cannot build. A run does not proceed past a parse that has any. */
  readonly missing: readonly string[];
  /** The arm, named once: the one model this build has a kinematic path for. */
  readonly arm: string;
  /** Every number the scene will use that the sentence did not state. */
  readonly assumed: readonly StatedAssumption[];
  /** Where the sentence was ambiguous and which reading the run took, each one a sentence. */
  readonly readings: readonly string[];
}

/** What one step did, in one row. */
export interface ExperimentStep {
  readonly step: StepName;
  readonly status: StepStatus;
  /** What happened, in the sentence a person reads. Every number in it was computed by the step. */
  readonly sentence: string;
  /** How long the step took, in milliseconds, when it ran. */
  readonly ms: number | null;
  /** Whatever a reader would check the sentence against, and nothing more. */
  readonly data: Readonly<Record<string, unknown>>;
}

/** The rate, with the interval that says what it is and the method that produced it. */
export interface ExperimentRate {
  readonly successes: number;
  readonly trials: number;
  readonly rate: number;
  readonly low: number;
  readonly high: number
  readonly confidence: number;
  readonly method: string;
  /** The interval over scenes rather than episodes, and the design effect it measured. */
  readonly clustered: {
    readonly low: number;
    readonly high: number;
    readonly method: string;
    readonly clusters: number;
    readonly effective: number;
    readonly designEffect: number;
    readonly icc: number;
  } | null;
}

/** One comparison the run made, corrected across the family the run declared. */
export interface ExperimentComparison {
  readonly label: string;
  readonly difference: number;
  readonly low: number;
  readonly high: number;
  readonly method: string;
  readonly p: number;
  readonly pMethod: string;
  /** Holm's answer for this test in the run's family. */
  readonly corrected: number;
  readonly survives: boolean;
}

/** A profile: `signed`, and the bundle a stranger can check. */
export interface ExperimentClaim {
  /** The claim document, exactly as written to disk. */
  readonly id: string;
  readonly status: 'complete' | 'incomplete';
  readonly pins: number;
  readonly missing: readonly string[];
  readonly path: string;
  readonly ledger: string;
  /** Where the bundle is, or null when nothing was bundled. */
  readonly bundle: string | null;
  /** The verifier's own line, run over the bundle this run wrote. */
  readonly verify: string | null;
  /** True only when `kepler verify` exited zero. */
  readonly verified: boolean;
  /**
   * What the machine answered when it was asked whether a person was there.
   *
   * A surface reads it to print `unsigned` as a statement rather than as a failure: a claim nobody
   * was present to authorise is complete and checkable, and calling that broken would teach a person
   * to ignore the one line in the product that means something.
   */
  readonly presence: { readonly present: boolean; readonly how: string };
  /** Why the claim is not signed or not verified, in the sentence a person reads. */
  readonly sentence: string;
}

/** What the failures have in common, and where in the record to look at one. */
export interface FailureGroup {
  /** The cause, in words: `released short of the container in x`. */
  readonly cause: string;
  readonly count: number;
  readonly shareOfFailures: number;
  /** One episode that shows it, and the three things a person needs to look at it. */
  readonly example: {
    readonly episode: number;
    readonly frame: number;
    readonly joint: string;
    readonly jointValue: number;
    /** The camera whose view would show it, and whether this run recorded one. */
    readonly camera: string;
    readonly cameraRecorded: boolean;
    /** The numbers the frame is judged by: how far outside the container the cup ended. */
    readonly detail: string;
  };
}

export interface ExperimentResult {
  readonly metric: string;
  /** What the physics audit found, or null when the run did not step a simulator. */
  readonly audit: import('./physics-audit.ts').PhysicsAudit | null;
  /** Both arms on the same scenes, or null when only one arm was evaluated. */
  readonly paired: import('./paired.ts').PairedResult | null;
  readonly rate: ExperimentRate;
  /** What produced the outcomes, named as precisely as the run can name it. */
  readonly policy: {
    readonly name: string;
    /** `untrained-baseline` when no model was trained, `trained` when a checkpoint was evaluated. */
    readonly kind: 'untrained-baseline' | 'trained';
    readonly checkpoint: string | null;
  };
  /** The environment the number was measured in, which a claim carries and never upgrades. */
  readonly environment: {
    readonly kind: 'kinematic-simulation' | 'physics-simulation';
    readonly simulator: string;
    /** What the simulator models, and the one thing it does not. */
    readonly models: string;
    readonly physicsStepped: boolean;
    /**
     * The card the weights were fitted on, in the job's own words, or null when nothing was trained.
     *
     * A free tier is a specific piece of hardware and the number depends on it being named: a fit on
     * a T4 and a fit on a laptop CPU are the same recipe and not the same run.
     */
    readonly hardware: string | null;
  };
  /** The world this number was measured in, carried so a claim cannot be read in the wrong one. */
  readonly mode: ExperimentMode;
  readonly heldOut: { readonly scenes: number; readonly episodes: number; readonly notRun: number };
  readonly trainingDraw: { readonly successes: number; readonly trials: number; readonly rate: number };
  readonly comparisons: readonly ExperimentComparison[];
  /** The family the comparison p-values were corrected across, named before the p-values existed. */
  readonly family: string;
}

/** The run, as the record holds it. */
export interface Trial {
  readonly version: 1;
  readonly runId: string;
  readonly startedAt: string;
  readonly spec: ExperimentSpec;
  readonly steps: readonly ExperimentStep[];
  readonly result: ExperimentResult | null;
  readonly failures: readonly FailureGroup[];
  readonly claim: ExperimentClaim | null;
  /** The first step that refused, or null when every step ran. */
  readonly stoppedAt: StepName | null;
  /** The one sentence a person reads first, whatever happened. */
  readonly sentence: string;
  /**
   * The wall clock, with the machine beside it. A duration asserted while the laptop was busier
   * than its cores is printed `not judged`, because the number would be about the machine.
   */
  readonly wallClock: {
    readonly ms: number;
    readonly load: readonly number[];
    readonly cores: number;
    readonly judged: boolean;
    readonly note: string;
  };
  /** Where the run left everything, so a person can open the record rather than ask where it is. */
  readonly folder: string;
}

/**
 * What the loop answers before it spends anything: the two rows a run would push first.
 *
 * A surface types a sentence, asks this, and either shows the refusal in the first second or starts
 * the run — so the refusal that names the jaw and the cup is the first thing a person meets rather
 * than the last. The rows here are the run's own rows, produced by the same reading, which is what
 * keeps the answer given here and the answer given later from being two different answers.
 */
export interface ExperimentPreflight {
  /** The one line a person reads: the refusal, or what the run understood. */
  readonly sentence: string;
  /** The step that refused, or null when nothing did and the run can go ahead. */
  readonly refused: StepName | null;
  /** `parse`, then `reachability` when the sentence became a scene. Never an invented third row. */
  readonly steps: readonly ExperimentStep[];
}

/**
 * What a surface asks for: the sentence and the knobs, and nothing it could use to sign for somebody.
 *
 * Presence is missing on purpose. The channel asks this machine whether a person is there, so a
 * request cannot carry an answer — and a surface that cannot name one cannot be an agent's way in.
 */
export interface ExperimentRunRequest {
  readonly sentence: string;
  /** Where the run writes. The channel supplies the profile's own folder when this is absent. */
  readonly folder?: string;
  readonly episodes?: number;
  readonly heldOut?: number;
  readonly seed?: number;
  /** Which world this run measures in, asked by the surface and refused rather than defaulted. */
  readonly mode?: ExperimentMode;
}

/** What a caller asks for. Everything optional has a default stated here rather than guessed. */
export interface ExperimentRequest {
  /** The sentence. The run refuses an empty one rather than inventing a task. */
  readonly sentence: string;
  /** Where the run writes: the scene, the dataset, the design, the evaluation and the bundle. */
  readonly folder: string;
  /** Demonstrations to generate. §8's number, and the number the design's power is computed at. */
  readonly episodes?: number;
  /** Held-out scenes to evaluate over. One episode per scene, so the cluster is the scene. */
  readonly heldOut?: number;
  /** The seed the demonstrations are generated from. Held-out scenes are drawn from its successor. */
  readonly seed?: number;
  /**
   * Which world the loop measures in.
   *
   * `kinematic` is the default and is unchanged: the plan is played back and the object is carried at
   * the tool. `physics` steps the same plan in MuJoCo, records what the simulator produced, and reads
   * the success predicate off the simulator's own state — so an episode can fail, and the rate it
   * reports is a policy's reach rather than a fact about a plan meeting its own intent.
   */
  readonly mode?: ExperimentMode;
  /**
   * The interpreter physics mode steps with, when the caller has one.
   *
   * Absent, the run uses the environment the application built and, if that has no simulator, builds
   * one from a base interpreter this machine has. It never guesses a `python3`.
   */
  readonly python?: string;
  /**
   * How long a first-time environment build may take before the run stops waiting for it.
   *
   * Absent, the ceiling is the one `src/main/env` publishes. A caller with its own budget — a
   * harness, a test — sets it here rather than waiting on an install it did not plan for.
   */
  readonly environmentTimeoutMs?: number;
  /**
   * Whether a person is at this machine to authorise the signature.
   *
   * Required rather than defaulted, because a default of `present` would be a run that signs for a
   * person, and a default of absent would be a product that never signs. The caller asks — a dialog,
   * a terminal, a surface's own button — and answers here.
   */
  readonly presence: { readonly present: boolean; readonly how: string };
  /** The profile folder the Kaggle credential and the signing key are read from. */
  readonly profile?: string;
  /**
   * Epochs the fine-tune runs for.
   *
   * It is the request's rather than the kernel's because a person choosing a free tier is choosing
   * how long a GPU session burns: forty epochs on 24,000 samples is under a minute on a T4, and the
   * quota sentence is computed from the estimate before anything is submitted.
   */
  readonly epochs?: number;
  /** The kernel the fit is pushed to, `owner/name`. Defaults to the profile's own Kepler kernel. */
  readonly kernel?: string;
  /**
   * The interpreter the *fit* runs in, when the caller has one.
   *
   * Training reads the run's LeRobot dataset, so it needs an interpreter with a parquet reader (and
   * torch for the fast path, numpy at the floor) — which is not always the interpreter MuJoCo lives
   * in. Absent, `KEPLER_FIT_PYTHON` is read, and absent that the fit is not attempted and the
   * evaluation says so rather than scoring a plan as if it were a policy.
   */
  readonly fitPython?: string;
  /**
   * A checkpoint to evaluate instead of one this run trains.
   *
   * Absent, the run trains. Present, the weights at this path are read and rolled out on the sealed
   * held-out scenes; a path that is absent or unreadable refuses the evaluation step rather than
   * falling back to the scripted controller, because a number about a plan is not a number about a
   * policy and the two must never trade places quietly.
   */
  readonly checkpoint?: string;
}

/** The lines a person reads, in order, ending with the claim. Used by the CLI and by a surface. */
export function trialLines(trial: Trial): readonly string[] {
  const number = (value: number, places = 0): string => value.toFixed(places);
  const lines = trial.steps.map(
    (step) => `${step.step.padEnd(13)}${step.status.padEnd(8)}${step.ms === null ? '' : `${number(step.ms)} ms · `}${step.sentence}`,
  );
  const result = trial.result;
  if (result !== null) {
    const rate = result.rate;
    lines.push(
      `the result    ${(rate.rate * 100).toFixed(1)}% [${(rate.low * 100).toFixed(1)}, ${(rate.high * 100).toFixed(1)}] ` +
        `over ${rate.trials} episodes · ${rate.method}` +
        (rate.clustered === null
          ? ' · no cluster interval'
          : ` · over ${rate.clustered.clusters} scenes ${(rate.clustered.low * 100).toFixed(1)}–${(rate.clustered.high * 100).toFixed(1)} (design effect ${rate.clustered.designEffect.toFixed(2)})`),
    );
  }
  for (const group of trial.failures) {
    lines.push(
      `failure       ${group.count} of the failures (${(group.shareOfFailures * 100).toFixed(0)}%): ${group.cause} · ` +
        `episode ${group.example.episode}, frame ${group.example.frame}, ${group.example.joint} ${group.example.jointValue.toFixed(2)}, ` +
        `${group.example.camera}${group.example.cameraRecorded ? '' : ' (not recorded in this run)'}`,
    );
  }
  const clock = trial.wallClock;
  lines.push(
    `wall clock    ${(clock.ms / 1000).toFixed(1)} s · load ${clock.load.map((value) => value.toFixed(2)).join(' ')} on ${clock.cores} cores · ${clock.judged ? 'judged' : 'not judged'}`,
  );
  lines.push(`verdict       ${trial.sentence}`);
  return lines;
}
