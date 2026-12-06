import { slurmRefusal, type SlurmOptions } from './slurm.ts';
/**
 * Testing a robot model someone else trained (K31, M1).
 *
 * LeRobot is the engine: its `lerobot-eval` runs the policy in the benchmark's simulator. Kepler
 * decides whether the pairing makes sense, runs it on a machine that can, keeps every episode with
 * its seed, and turns the result into a number with an honest interval and a signed record.
 *
 * Everything here is data and arithmetic, shared by the main process (which runs tests) and the
 * page (which shows them). Nothing measured is invented: a benchmark whose speed has not been
 * measured on a T4 says so, and an estimate built on it is `null`, not a guess.
 */

/** The LeRobot release every model test runs. A run on any other version refuses to pair with one on this. */
export const LEROBOT_PIN = '0.7.0';

/** LeRobot 0.7.0's own `Requires-Python: >=3.12`, read from the wheel's metadata. */
export const LEROBOT_PYTHON_MIN = '3.12';

/** The minutes a Kaggle job spends before the first episode: a Python 3.12 env, torch, LeRobot and the extras. */
/** Measured by the K31 probe (5 Dec 2026): about 1.5 min for Kaggle to start the T4, 80 s to install torch and LeRobot with uv, plus model download. */
export const KAGGLE_SETUP_MINUTES_ESTIMATE = 4;

/** K31: `envhub:owner/repo@<commit>` is a lab's own simulator, packaged for LeRobot's EnvHub. */
export type BenchmarkId = 'pusht' | 'libero-spatial' | 'libero-object' | 'libero-goal' | 'libero-10' | `envhub:${string}` | `gym:${string}` | `inspect:${string}` | `arena:${string}` | `custom:${string}` | `real:${string}`;

export interface Benchmark {
  readonly id: BenchmarkId;
  /** What a person calls it. */
  readonly title: string;
  /** `--env.type` for `lerobot-eval`. */
  readonly envType: string;
  /** `--env.task`, or null when the environment has one task. */
  readonly envTask: string | null;
  /** The LeRobot extras the benchmark's simulator needs. */
  readonly extras: readonly string[];
  /** The image keys the environment produces, as LeRobot names them. */
  readonly cameras: readonly string[];
  /** The length of `observation.state`; null when Kepler cannot know it before running (EnvHub). */
  readonly stateDim: number | null;
  /** The length of `action`; null when Kepler cannot know it before running (EnvHub). */
  readonly actionDim: number | null;
  /** How many tasks one evaluation covers; episodes are asked for per task. */
  readonly tasks: number;
  /**
   * The most episodes per task that are all different. LIBERO starts episode i of a task from its
   * stored initial state i and stores 50 per task (LeRobot 0.7.0, `sim/integrations/libero.py`), so a
   * 51st episode would replay the first and count it twice.
   */
  readonly maxEpisodesPerTask: number;
  /** Whether the simulator renders through EGL (MuJoCo), which a headless GPU box must provide. */
  readonly needsEgl: boolean;
  /**
   * Seconds one episode takes on a Kaggle T4, measured by the Task 1.0 probe; null until measured.
   * An estimate built on a null is null, because a guessed rate is how a quota runs out unannounced.
   */
  readonly secondsPerEpisodeT4: number | null;
  /** K31: an EnvHub simulator's `owner/repo@commit`, which `lerobot-eval --env.hub_path` loads. */
  readonly hubPath?: string;
  /** K31: any gymnasium simulator, run by Kepler's own driver against a served policy. */
  readonly gym?: { readonly package: string; readonly id: string; readonly maxSteps: number };
}

/**
 * The benchmarks M1 knows. Camera and state shapes are LeRobot 0.7.0's (`envs/configs.py`:
 * PushT's `pixels_agent_pos` gives one image and a 2-D position; LIBERO gives `image` and `image2`
 * with an 8-D state and a 7-D action).
 */
export const BENCHMARKS: readonly Benchmark[] = [
  {
    id: 'pusht',
    title: 'PushT',
    envType: 'pusht',
    envTask: null,
    extras: ['pusht'],
    cameras: ['observation.image'],
    stateDim: 2,
    actionDim: 2,
    tasks: 1,
    maxEpisodesPerTask: 500,
    needsEgl: false,
    /** Measured: diffusion_pusht, 10 episodes in one batch on a T4, 114 s (docs/probes-lerobot.md). */
    secondsPerEpisodeT4: 11.5,
  },
  ...(
    [
      ['libero-spatial', 'LIBERO Spatial', 'libero_spatial'],
      ['libero-object', 'LIBERO Object', 'libero_object'],
      ['libero-goal', 'LIBERO Goal', 'libero_goal'],
      ['libero-10', 'LIBERO Long', 'libero_10'],
    ] as const
  ).map(
    ([id, title, task]): Benchmark => ({
      id,
      title,
      envType: 'libero',
      envTask: task,
      extras: ['libero'],
      cameras: ['observation.images.image', 'observation.images.image2'],
      stateDim: 8,
      actionDim: 7,
      tasks: 10,
      maxEpisodesPerTask: 50,
      needsEgl: true,
      /** Measured only for Spatial: smolvla_libero, 50 episodes in batches of 5, 2546 s. The other suites have longer horizons and stay unmeasured. */
      secondsPerEpisodeT4: id === 'libero-spatial' ? 51 : null,
    }),
  ),
];

/** An EnvHub simulator, pinned: a moving branch is never a benchmark. */
export const ENVHUB_ID = /^envhub:([A-Za-z0-9][\w.-]{0,95}\/[A-Za-z0-9][\w.-]{0,95})@([0-9a-f]{40})$/;

/** Any gymnasium simulator: `gym:<pip package>/<EnvId-vN>`; the package is imported to register it. */
export const GYM_ID = /^gym:([a-z0-9][a-z0-9_.-]{0,63})\/([A-Za-z][\w.:-]{0,95}-v\d+)$/;

/** K31: results imported from an Inspect Robots log, named by its task. */
export const INSPECT_ID = /^inspect:([\w.:/-]{1,128})$/;
/** K31: results imported from an Isaac Lab-Arena experiment, named by its jobs. */
export const ARENA_ID = /^arena:([\w.:+-]{1,128})$/;

/** K31: a team's own evaluation command, named by the team; `real:` is trials scored on the robot. */
export const CUSTOM_ID = /^(?:custom|real):([\w.:-]{1,64})$/;

export function benchmarkById(id: string): Benchmark | null {
  const custom = CUSTOM_ID.exec(id);
  if (custom !== null) {
    return {
      id: id as BenchmarkId,
      title: id.startsWith('real:') ? `${custom[1]!} (real robot)` : custom[1]!,
      envType: id.startsWith('real:') ? 'real' : 'custom',
      envTask: null,
      extras: [],
      cameras: [],
      stateDim: null,
      actionDim: null,
      tasks: 1,
      maxEpisodesPerTask: 100_000,
      needsEgl: false,
      secondsPerEpisodeT4: null,
    };
  }
  const arena = ARENA_ID.exec(id);
  if (arena !== null && !id.includes('..')) {
    return {
      id: id as BenchmarkId,
      title: `${arena[1]!} (Isaac Lab-Arena)`,
      envType: 'arena',
      envTask: null,
      extras: [],
      cameras: [],
      stateDim: null,
      actionDim: null,
      tasks: 1,
      maxEpisodesPerTask: 100_000,
      needsEgl: false,
      secondsPerEpisodeT4: null,
    };
  }
  const inspect = INSPECT_ID.exec(id);
  if (inspect !== null && !id.includes('..')) {
    return {
      id: id as BenchmarkId,
      title: `${inspect[1]!} (Inspect Robots)`,
      envType: 'inspect',
      envTask: null,
      extras: [],
      cameras: [],
      stateDim: null,
      actionDim: null,
      tasks: 1,
      maxEpisodesPerTask: 100_000,
      needsEgl: false,
      secondsPerEpisodeT4: null,
    };
  }
  const gym = GYM_ID.exec(id);
  if (gym !== null) {
    return {
      id: id as BenchmarkId,
      title: gym[2]!,
      envType: 'gym',
      envTask: null,
      extras: [],
      cameras: [],
      stateDim: null,
      actionDim: null,
      tasks: 1,
      maxEpisodesPerTask: 500,
      needsEgl: false,
      secondsPerEpisodeT4: null,
      gym: { package: gym[1]!, id: gym[2]!, maxSteps: 500 },
    };
  }
  const hub = ENVHUB_ID.exec(id);
  if (hub !== null && !id.includes('..')) {
    return {
      id: id as BenchmarkId,
      title: `${hub[1]!} (EnvHub)`,
      envType: 'envhub',
      envTask: null,
      extras: [],
      cameras: [],
      stateDim: null,
      actionDim: null,
      tasks: 1,
      maxEpisodesPerTask: 500,
      needsEgl: true,
      secondsPerEpisodeT4: null,
      hubPath: `${hub[1]!}@${hub[2]!}`,
    };
  }
  return BENCHMARKS.find((benchmark) => benchmark.id === id) ?? null;
}

/**
 * A model and benchmark pair Kepler has run end to end and checked by eye (owner's decision D4,
 * 4 Dec 2026). Only these are "Verified"; any other shape-compatible pair runs as "Unverified",
 * because matching shapes do not prove the actions mean the same thing (relative or absolute arm
 * control, gripper sign). An unverified result cannot be signed.
 */
export interface VerifiedPair {
  readonly modelId: string;
  /** The Hub commit the pair was verified at; another revision is unverified. */
  readonly revision: string;
  readonly benchmark: BenchmarkId;
}

/**
 * Pairs Kepler has run end to end and matched against a published number, with the videos checked.
 *
 * diffusion_pusht on PushT (5 Dec 2026): Kepler's own Kaggle job, 50 episodes, 27 of 50 = 54%
 * [40.4, 67.0]; the model card publishes 65.4% over 500 episodes, inside that interval, and a
 * success video shows the agent pushing the T onto its target. smolvla_libero ran (40 of 50 on
 * LIBERO Spatial) but its card publishes no rate, so it stays unverified. See docs/probes-lerobot.md.
 */
export const VERIFIED_PAIRS: readonly VerifiedPair[] = [
  { modelId: 'lerobot/diffusion_pusht', revision: '046fc281b07dcb97b191aaf3d48b457347f3dabe', benchmark: 'pusht' },
];

export function isVerified(modelId: string, revision: string | null, benchmark: BenchmarkId): boolean {
  return VERIFIED_PAIRS.some(
    (pair) => pair.modelId === modelId && pair.benchmark === benchmark && revision !== null && pair.revision === revision,
  );
}

/** K31: 'ssh' is a machine of your own (a campus GPU box, a lab workstation), named by `host`. */
export type ModelTestRunner = 'kaggle' | 'local' | 'ssh';

export interface ModelTestRequest {
  /** `owner/name` on the Hugging Face Hub. */
  readonly modelId: string;
  /** A Hub commit; null means the default branch's head, resolved before the run and recorded. */
  readonly revision: string | null;
  readonly benchmark: BenchmarkId;
  /** Episodes per task. */
  readonly episodes: number;
  /** The first seed; episode i of a task uses seed + i, in every task. */
  readonly seed: number;
  readonly runner: ModelTestRunner;
  /** For runner 'ssh': an alias from ~/.ssh/config or user@name. */
  readonly host?: string | null;
  /** K31: the person's consent to run an EnvHub simulator's own code (LeRobot's trust_remote_code). */
  readonly trustRemoteCode?: boolean;
  /** K31: for a served model, how its observations are named and how often it re-plans. */
  readonly policyConfig?: PolicyConfig;
  /** K31: for runner 'ssh', submit through the host's Slurm scheduler with these resources. */
  readonly slurm?: SlurmOptions | null;
}

export type ModelTestState = 'checking' | 'queued' | 'running' | 'collecting' | 'done' | 'refused' | 'failed' | 'cancelled';

/**
 * The states a run cannot leave by being polled. A person may ask a failed one again, which reopens
 * its collection; a refused run has nothing to fetch.
 */
export const FINAL_STATES: readonly ModelTestState[] = ['done', 'refused', 'failed', 'cancelled'];

export interface ModelTestRun {
  readonly id: string;
  readonly request: ModelTestRequest;
  readonly state: ModelTestState;
  /** The run's folder under the project, once anything has landed. */
  readonly folder: string | null;
  readonly startedAt: string;
  readonly finishedAt: string | null;
  /** One line for the screen; the full sentence travels with it for the hover. */
  readonly line: string;
  readonly sentence: string;
}

/**
 * Hub repository ids, as the Hub allows them: an owner and a name of letters, digits, `-`, `_`
 * and `.`, neither starting with a separator. Anything else is refused before it reaches a kernel,
 * because the id is written into the job's source.
 */
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/;

/**
 * K31: a LeRobot checkpoint on this machine, by absolute path (the `pretrained_model` folder a
 * training run writes, or its parent). It is pinned by a content hash rather than a Hub commit.
 */
export function isLocalCheckpoint(value: string): boolean {
  return value.startsWith('/') && !value.split('/').includes('..') && !/[\0\n"'`$\\]/.test(value) && value.length < 1024;
}

/**
 * K31: a model a team already serves, reached over its own protocol: `served:openpi:ws://host:8000`
 * (pi0/pi05 and everything on openpi's WebSocket) or `served:gr00t:tcp://host:5555` (Isaac GR00T).
 */
export const SERVED_ID = /^served:(openpi|gr00t):((?:wss?|tcp):\/\/[A-Za-z0-9.-]+(?::\d{1,5})?(?:\/[\w./-]*)?)$/;

export function isServedModel(value: string): boolean {
  return SERVED_ID.test(value);
}

/** How a served model is asked: which observation goes in under which name, and how often to re-plan. */
export interface PolicyConfig {
  /**
   * Model input name → simulator path, with optional steps for images: `pixels/top|resize:224|uint8|chw`
   * (openpi's resize-with-pad, uint8, channels first).
   */
  readonly obsMap?: Readonly<Record<string, string>>;
  /** Input names with `/` become nested dicts (`images/cam_high` → {images: {cam_high}}), as openpi's ALOHA policy expects. */
  readonly nest?: boolean;
  readonly prompt?: string;
  readonly replanEvery?: number;
  readonly actionKey?: string;
  /**
   * The bearer token a team's own policy server asks for, when it asks for one.
   *
   * Only two parties ever see it: the page or agent that typed it, and the job that talks to the
   * server. It is not written into the job's receipt — the kernel replaces it with `redacted`
   * before `run.json` is written, because that file is downloaded to the person's machine and
   * attached to reports — and it never reaches the Hub, which a served model does not use.
   */
  readonly apiToken?: string;
}

/** A short name for a model on screen: the Hub id, or a checkpoint's run and step. */
export function modelLabel(id: string): string {
  const served = SERVED_ID.exec(id);
  if (served !== null) return `${served[1]!} at ${served[2]!.replace(/^\w+:\/\//, '')}`;
  if (!isLocalCheckpoint(id)) return id;
  const parts = id.replace(/\/+$/, '').split('/').filter((part) => part !== '' && part !== 'pretrained_model' && part !== 'checkpoints');
  return parts.slice(-2).join('/');
}

function benchmarkIsGym(id: string): boolean {
  return GYM_ID.test(id);
}

/** The pin a local checkpoint carries in place of a Hub commit. */
export const LOCAL_PIN = /^sha256:[0-9a-f]{64}$/;

export function isModelId(value: string): boolean {
  return MODEL_ID.test(value) && !value.includes('..');
}

/** A Hub commit: 40 lowercase hex characters. */
export function isRevision(value: string): boolean {
  return /^[0-9a-f]{40}$/.test(value);
}

/** Total episodes one test runs: episodes per task times tasks. */
export function totalEpisodes(benchmark: Benchmark, episodesPerTask: number): number {
  return benchmark.tasks * episodesPerTask;
}

/**
 * The GPU minutes a test holds on a T4: setup, then every episode of every model compared.
 * Null when the benchmark's speed has not been measured.
 */
export function estimateGpuMinutes(benchmark: Benchmark, episodesPerTask: number, models = 1): number | null {
  if (benchmark.secondsPerEpisodeT4 === null) return null;
  const episodes = totalEpisodes(benchmark, episodesPerTask) * models;
  return Math.ceil(KAGGLE_SETUP_MINUTES_ESTIMATE + (episodes * benchmark.secondsPerEpisodeT4) / 60);
}

/** Why a request cannot be run as written, or null when it can. One sentence. */
export function requestRefusal(request: ModelTestRequest): string | null {
  if (isServedModel(request.modelId) !== benchmarkIsGym(request.benchmark)) {
    return isServedModel(request.modelId)
      ? 'A served model runs on a gymnasium simulator (gym:<package>/<EnvId>); the LeRobot benchmarks need a LeRobot policy.'
      : 'A gymnasium simulator runs a served model (served:openpi:ws://… or served:gr00t:tcp://…).';
  }
  if (!isModelId(request.modelId) && !isLocalCheckpoint(request.modelId) && !isServedModel(request.modelId)) return `"${request.modelId}" is not a Hugging Face model id (owner/name) or a checkpoint folder on this machine.`;
  if (isLocalCheckpoint(request.modelId) && request.runner === 'kaggle') {
    return "Kaggle can't see a checkpoint on this machine: run it on Your machine (SSH) or this machine, or push it to the Hub first.";
  }
  if (request.revision !== null && !isRevision(request.revision)) return `"${request.revision}" is not a Hub commit.`;
  const benchmark = benchmarkById(request.benchmark);
  if (benchmark === null) return `Kepler has no benchmark called "${request.benchmark}". A simulator of your own is envhub:owner/repo@<40-character commit>.`;
  if (benchmark.envType === 'envhub' && request.trustRemoteCode !== true) {
    return `${benchmark.title} runs that repository's own Python code on the machine that tests; say you trust it to go ahead.`;
  }
  const most = benchmark.maxEpisodesPerTask;
  if (!Number.isInteger(request.episodes) || request.episodes < 1 || request.episodes > most) {
    return most < 500
      ? `${benchmark.title} has ${String(most)} different starting scenes per task, so episodes per task must be 1 to ${String(most)}.`
      : `Episodes per task must be a whole number from 1 to ${String(most)}.`;
  }
  if (!Number.isInteger(request.seed) || request.seed < 0 || request.seed > 2 ** 31 - 1) {
    return 'The seed must be a whole number from 0 to 2147483647.';
  }
  if (request.runner === 'ssh' && !/^(?:[\w.-]+@)?[\w.-]+$/.test(request.host ?? '')) {
    return 'Name the machine to run on: an alias from ~/.ssh/config or user@name.';
  }
  if (request.slurm !== undefined && request.slurm !== null) {
    if (request.runner !== 'ssh') return "Slurm runs through a cluster's login node: choose Your machine and name it.";
    const slurm = slurmRefusal(request.slurm);
    if (slurm !== null) return `${slurm}.`;
  }
  return null;
}

/** One model a Hub search found, with what a person chooses by. */
export interface HubModelCard {
  readonly id: string;
  readonly licence: string | null;
  readonly gated: boolean;
  readonly downloads: number;
  readonly lastModified: string | null;
}

/** One input or output a LeRobot policy declares in its `config.json`. */
export interface PolicyFeature {
  readonly name: string;
  /** LeRobot's feature type: `VISUAL`, `STATE`, `ACTION`, `ENV`. */
  readonly kind: string;
  readonly shape: readonly number[];
}

/** What reading a model's Hub card and `config.json` established. */
export interface ModelInspection {
  readonly id: string;
  /** The commit the card and config were read at; every later file is fetched at this commit. */
  readonly revision: string;
  readonly gated: boolean;
  readonly private: boolean;
  readonly licence: string | null;
  readonly downloads: number;
  /** The policy type, from `config.json`'s `type`; null when the file is not a LeRobot policy config. */
  readonly policyType: string | null;
  readonly inputs: readonly PolicyFeature[];
  readonly outputs: readonly PolicyFeature[];
  /** Bytes of `.safetensors` weights the Hub lists, which is what a GPU has to hold. */
  readonly weightBytes: number;
  /** Why `config.json` could not be read, when it could not; null when it was. */
  readonly configProblem: string | null;
}

/** What the compatibility check decided, in the words the screen shows. */
export type Compatibility =
  | {
      readonly ok: true;
      /** On Kepler's verified list at this commit (D4); an unverified result cannot be signed. */
      readonly verified: boolean;
      /** Environment observation name to the name the policy expects, for `--rename_map`. */
      readonly renameMap: Readonly<Record<string, string>>;
      /** The LeRobot extras the policy and the benchmark need. */
      readonly extras: readonly string[];
      readonly line: string;
      readonly sentence: string;
    }
  | { readonly ok: false; readonly line: string; readonly sentence: string };

/**
 * K31: where a result came from, in the words a reader needs. Imported results and real-robot trials
 * are stored with runner 'local' (nothing ran remotely), so the runner alone would say "this
 * machine" for an eval that ran elsewhere or on the robot.
 */
export function ranWhere(run: { readonly id: string; readonly request: { readonly runner: ModelTestRunner; readonly host?: string | null; readonly benchmark: string }; readonly revisions: readonly string[] }): string {
  if (run.request.benchmark.startsWith('real:')) return 'Real robot';
  const first = run.revisions[0] ?? '';
  if (/^(?:rw|ar|ir|ci)-/.test(run.id) || /^(?:rows|results|log|run):/.test(first)) return 'Imported';
  if (run.request.benchmark.startsWith('arena:') || run.request.benchmark.startsWith('inspect:')) return 'Imported';
  if (run.request.runner === 'kaggle') return 'Kaggle T4';
  if (run.request.runner === 'ssh') return run.request.host ?? 'your machine';
  return 'this machine';
}
