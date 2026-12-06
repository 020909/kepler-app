/**
 * Which benchmark runs where, and what Kepler is willing to claim about it.
 *
 * The matrix is deliberately separate from `BENCHMARKS`: that file describes what a simulator is
 * and how its episodes are scored, while this one describes whether a **machine** has a path to run
 * it and whether that path has ever been measured. A benchmark can be supported on a Linux GPU and
 * absent on a Mac; saying "supported" without a runner is the kind of sentence that spends a quota
 * before anyone notices.
 *
 * Three words, and each one means exactly one thing:
 *
 * - **supported** — Kepler has a path for this benchmark on this runner (a LeRobot command, a gym
 *   driver, a documented container). It does not mean the path has been measured here.
 * - **unverified** — the path is plausible but has not been run on this runner at all, so a result
 *   is labelled unverified and cannot be signed.
 * - **recipe** — Kepler does not execute it. The text is a copyable recipe for a person's own
 *   machine, and the surface says so rather than offering a button that cannot finish.
 *
 * A runner with no entry is refused by name. Nothing here starts a process, reads a secret or
 * touches the network; it is data and sentences.
 */
import type { BenchmarkId } from './model-test.ts';

/** The three places Kepler can run a benchmark, as the rest of the product names them. */
export type BenchmarkRunner = 'mac-local' | 'kaggle-t4' | 'linux-rtx';

export type BenchmarkSupportStatus = 'supported' | 'unverified' | 'recipe';

export interface RunnerSupport {
  readonly runner: BenchmarkRunner;
  readonly status: BenchmarkSupportStatus;
  /** Whether the simulator renders through EGL, which a headless GPU box must provide. */
  readonly needsEgl: boolean;
  /** Environment variables the path needs, spelled exactly; empty when none are required. */
  readonly env: Readonly<Record<string, string>>;
  /** Why this runner is in this state, in one sentence a person can act on. */
  readonly why: string;
}

export type SupportedBenchmarkId = BenchmarkId | 'playground' | 'maniskill' | 'genesis';

export interface BenchmarkSupportEntry {
  readonly id: SupportedBenchmarkId;
  readonly title: string;
  /** The package and environment id a gymnasium-served path would use, when there is one. */
  readonly gym?: { readonly package: string; readonly id: string };
  readonly runners: readonly RunnerSupport[];
}

/** The LeRobot suites, the two gymnasium-served robot-learning suites, and the recipe-only one. */
export const BENCHMARK_SUPPORT: readonly BenchmarkSupportEntry[] = [
  {
    id: 'pusht',
    title: 'PushT',
    runners: [
      {
        runner: 'kaggle-t4',
        status: 'supported',
        needsEgl: false,
        env: {},
        why: 'diffusion_pusht has been run end to end on a free Kaggle T4 at a pinned commit and matched to its card; a different model is still unverified.',
      },
      {
        runner: 'mac-local',
        status: 'unverified',
        needsEgl: false,
        env: {},
        why: 'the LeRobot evaluation path exists on macOS, but Kepler has not measured a PushT run on this machine, so a local score is unverified.',
      },
      {
        runner: 'linux-rtx',
        status: 'unverified',
        needsEgl: false,
        env: {},
        why: 'a Linux RTX box uses the same LeRobot path, but no run there has been measured by this build, so its score is unverified.',
      },
    ],
  },
  {
    id: 'libero-spatial',
    title: 'LIBERO Spatial',
    runners: [
      {
        runner: 'kaggle-t4',
        status: 'supported',
        needsEgl: true,
        env: { MUJOCO_GL: 'egl' },
        why: 'smolvla_libero ran on a T4, and the suite has 50 different scenes per task; the pairing is unverified because its card publishes no rate.',
      },
      {
        runner: 'linux-rtx',
        status: 'unverified',
        needsEgl: true,
        env: { MUJOCO_GL: 'egl' },
        why: 'LIBERO needs a headless GL context; the MuJoCo path is documented for Linux, but Kepler has not measured a run on an RTX box.',
      },
      {
        runner: 'mac-local',
        status: 'unverified',
        needsEgl: false,
        env: {},
        why: 'Kepler has not run LIBERO on macOS, where its simulator support is the least certain; a local result is unverified.',
      },
    ],
  },
  {
    id: 'libero-object',
    title: 'LIBERO Object',
    runners: [
      {
        runner: 'kaggle-t4',
        status: 'unverified',
        needsEgl: true,
        env: { MUJOCO_GL: 'egl' },
        why: 'the suite shares LIBERO Spatial’s path but has a longer horizon and has not been run, so its estimate and score are unverified.',
      },
    ],
  },
  {
    id: 'libero-goal',
    title: 'LIBERO Goal',
    runners: [
      {
        runner: 'kaggle-t4',
        status: 'unverified',
        needsEgl: true,
        env: { MUJOCO_GL: 'egl' },
        why: 'the suite shares LIBERO Spatial’s path but has not been run; no measured seconds-per-episode exists for it.',
      },
    ],
  },
  {
    id: 'libero-10',
    title: 'LIBERO Long',
    runners: [
      {
        runner: 'kaggle-t4',
        status: 'unverified',
        needsEgl: true,
        env: { MUJOCO_GL: 'egl' },
        why: 'the long-horizon suite shares LIBERO Spatial’s path but has not been run, and its horizon makes a borrowed rate dishonest.',
      },
    ],
  },
  {
    id: 'playground',
    title: 'MuJoCo Playground',
    gym: { package: 'mujoco_playground', id: 'CheetahRun-v0' },
    runners: [
      {
        runner: 'linux-rtx',
        status: 'supported',
        needsEgl: true,
        env: { MUJOCO_GL: 'egl' },
        why: 'the gymnasium-served path can drive Playground on a Linux GPU; Kepler has not measured a run, so the score is unverified.',
      },
      {
        runner: 'mac-local',
        status: 'unverified',
        needsEgl: false,
        env: { MUJOCO_GL: 'glfw' },
        why: 'Playground is JAX-first and its macOS path has not been exercised by Kepler; treat a local score as unverified.',
      },
      {
        runner: 'kaggle-t4',
        status: 'unverified',
        needsEgl: true,
        env: { MUJOCO_GL: 'egl' },
        why: 'the gym driver exists on Kaggle, but Playground’s JAX build has not been measured there; no estimate is offered.',
      },
    ],
  },
  {
    id: 'maniskill',
    title: 'ManiSkill',
    gym: { package: 'mani_skill', id: 'PushCube-v1' },
    runners: [
      {
        runner: 'linux-rtx',
        status: 'supported',
        needsEgl: true,
        env: { MUJOCO_GL: 'egl' },
        why: 'ManiSkill documents a headless EGL path for Linux GPUs, and the gymnasium-served driver can call it; no run here has been measured.',
      },
      {
        runner: 'mac-local',
        status: 'unverified',
        needsEgl: false,
        env: {},
        why: 'ManiSkill’s dependencies are GPU-oriented and Kepler has not run it on macOS, so a local path is unverified.',
      },
    ],
  },
  {
    id: 'genesis',
    title: 'Genesis',
    runners: [
      {
        runner: 'linux-rtx',
        status: 'recipe',
        needsEgl: false,
        env: {},
        why: 'Kepler does not execute Genesis. The recipe writes a command for a machine where Genesis is installed, with its own pinned version.',
      },
      {
        runner: 'kaggle-t4',
        status: 'recipe',
        needsEgl: false,
        env: {},
        why: 'Kepler does not execute Genesis on Kaggle either; the recipe is a starting point, not a job this build can run.',
      },
      {
        runner: 'mac-local',
        status: 'recipe',
        needsEgl: false,
        env: {},
        why: 'Kepler does not execute Genesis on macOS; the recipe names the install and the command, and the person runs it.',
      },
    ],
  },
];

/** One copyable recipe for a path Kepler does not execute itself. */
export interface BenchmarkRecipe {
  readonly id: 'playground' | 'maniskill' | 'genesis';
  readonly title: string;
  /** The package a person installs, with the version pin when one is documented. */
  readonly install: string;
  readonly command: string;
  readonly env: Readonly<Record<string, string>>;
  /** Why it is a recipe rather than a button. */
  readonly why: string;
}

export const BENCHMARK_RECIPES: readonly BenchmarkRecipe[] = [
  {
    id: 'playground',
    title: 'MuJoCo Playground',
    install: 'pip install "mujoco-playground>=0.2" "jax[cuda12]"',
    command: 'MUJOCO_GL=egl python -m mujoco_playground.train --env CheetahRun-v0',
    env: { MUJOCO_GL: 'egl' },
    why: 'Playground is a JAX training stack rather than a LeRobot benchmark; Kepler can serve a policy to its gymnasium environment but does not install JAX for you.',
  },
  {
    id: 'maniskill',
    title: 'ManiSkill',
    install: 'pip install "mani-skill>=3.0"',
    command: 'MUJOCO_GL=egl python -m mani_skill.examples.demo_random_action --env-id PushCube-v1',
    env: { MUJOCO_GL: 'egl' },
    why: 'ManiSkill needs a Vulkan/EGL-capable driver that Kepler does not install or probe; the gymnasium-served path is for a machine you have already prepared.',
  },
  {
    id: 'genesis',
    title: 'Genesis',
    install: 'pip install "genesis-world>=0.3"',
    command: 'python -m genesis.examples.hello_world',
    env: {},
    why: 'Genesis is a simulator with its own GPU stack and no LeRobot integration in this build; Kepler will not start it and cannot score its output.',
  },
];

export function benchmarkSupport(id: string): BenchmarkSupportEntry | null {
  return BENCHMARK_SUPPORT.find((entry) => entry.id === id) ?? null;
}

export function runnerSupport(id: string, runner: BenchmarkRunner): RunnerSupport | null {
  return benchmarkSupport(id)?.runners.find((entry) => entry.runner === runner) ?? null;
}

/**
 * The sentence a surface prints for one benchmark on one runner.
 *
 * Three outcomes, and no fourth: a path with a support entry says what it is; a runner with no
 * entry is refused by name; an unknown benchmark is refused with the list of ids. The word
 * "verified" appears only where the entry itself is about a measured pairing, never as a synonym
 * for "supported".
 */
export function supportSentence(id: string, runner: BenchmarkRunner): string {
  const entry = benchmarkSupport(id);
  if (entry === null) {
    return `Kepler has no support entry for "${id}", so it refuses rather than starting a job under a name it cannot check.`;
  }
  const support = runnerSupport(id, runner);
  if (support === null) {
    return `Kepler does not support ${entry.title} on ${runnerLabel(runner)}, so it refuses rather than starting a job that cannot finish there.`;
  }
  if (support.status === 'recipe') {
    return `${entry.title} is recipe-only: Kepler does not execute it on ${runnerLabel(runner)}. ${support.why}`;
  }
  if (support.status === 'supported') {
    const env = entriesOf(support.env);
    return `${entry.title} has a supported path on ${runnerLabel(runner)}${env === '' ? '' : ` (${env})`}, but that is a path, not a measured rate: ${support.why}`;
  }
  return `${entry.title} is unverified on ${runnerLabel(runner)}: Kepler has not measured that path, so a result there is unverified and cannot be signed. ${support.why}`;
}

/** The Genesis refusal, in the words a preset's Add button would show if it had one. */
export function genesisRefusal(): string {
  return 'Kepler does not run Genesis: it is recipe-only in this build. Copy the recipe, install Genesis on a machine you control, and run it there; no job was started here.';
}

function runnerLabel(runner: BenchmarkRunner): string {
  return runner === 'mac-local' ? 'this Mac' : runner === 'kaggle-t4' ? 'a Kaggle T4' : 'a Linux RTX machine';
}

function entriesOf(env: Readonly<Record<string, string>>): string {
  return Object.entries(env)
    .map(([key, value]) => `${key}=${value}`)
    .join(', ');
}
