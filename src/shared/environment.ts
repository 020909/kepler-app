/**
 * The simulation environment a local run needs, and where it comes from.
 *
 * A packaged application cannot assume an interpreter that only a developer's shell knows about.
 * It can, however, make one: a virtual environment under its own data directory, built from an
 * interpreter that already exists, with the three pinned packages a rollout imports. This is the
 * vocabulary for saying that, so the surface and the main process agree about what a step is.
 *
 * Three facts are deliberately part of the type rather than of a comment. The plan names the
 * packages and their versions, because a run that is reproducible depends on them. It carries a
 * download size, because a person on a metered connection deserves the number before the button.
 * And it carries the interpreter it will build from, because guessing one is worse than refusing.
 */

/** One pinned package. Versions are exact, or a bound where a range is genuinely required. */
export interface PackagePin {
  readonly name: string;
  readonly version: string;
}

/**
 * The three a rollout imports. `numpy<2` is a bound rather than a pin because torch's bridge is
 * what constrains it, and there is no torch here: gym-pusht, gymnasium and numpy, nothing else.
 */
export const SIM_PACKAGES: readonly PackagePin[] = [
  { name: 'gymnasium', version: '==1.0.0' },
  { name: 'numpy', version: '<2' },
  { name: 'gym-pusht', version: '==0.1.8' },
];

/** The marker a completed environment carries, so a half finished one is never trusted. */
export const ENV_MARKER = 'kepler-environment.json';

/**
 * The simulator, pinned per platform, because the version that installs is not the same one
 * everywhere.
 *
 * Measured on this machine on 30 November 2026, with `uv` on a 3.12 interpreter, by asking the
 * resolver rather than reading a changelog:
 *
 * - `mujoco==3.3.7` and `mujoco==3.4.0` both install from an `x86_64` macOS wheel (`3.3.7` is
 *   `cp312-macosx_10_16_x86_64`) and import on this laptop.
 * - `mujoco==4.0.1` resolves to `mujoco-core` plus `mujoco-studio`, and on `macosx_x86_64` the
 *   install **fails building from source** with `MUJOCO_PATH environment variable is not set` —
 *   there is no wheel for this architecture.
 *
 * So the pin is 3.4.0 on the laptop and 4.0.1 where a wheel exists. Two research passes disagreed
 * about 3.3.7 versus 3.4.0; both install, and 3.4.0 is the newer of the two that work here.
 */
export interface PlatformPin extends PackagePin {
  /** `process.platform` and `process.arch` joined as `darwin-x64`, which is how a pin is chosen. */
  readonly on: readonly string[];
}

export const MUJOCO_PINS: readonly PlatformPin[] = [
  { name: 'mujoco', version: '==3.4.0', on: ['darwin-x64'] },
  { name: 'mujoco', version: '==4.0.1', on: ['linux-x64', 'linux-arm64', 'darwin-arm64'] },
];

/** The pins this platform can install, and a refusal naming the platform when there are none. */
export function backendPins(platform: string): readonly PackagePin[] {
  const pins = MUJOCO_PINS.filter((pin) => pin.on.includes(platform));
  if (pins.length === 0) {
    throw new Error(
      `no simulator pin for ${platform}: this build pins ${MUJOCO_PINS.map((pin) => `${pin.name}${pin.version} on ${pin.on.join(', ')}`).join(' and ')}, and guessing a version on a platform nobody measured is how a run fails on a machine the tests never saw`,
    );
  }
  return pins.map((pin) => ({ name: pin.name, version: pin.version }));
}

/**
 * The interpreter versions this environment can be built from.
 *
 * Measured, not assumed. `gym-pusht` needs 3.10 or newer, and its `pygame` dependency has no
 * wheel for 3.14 and later, so a build on this machine's own `python3` (3.15) fails while trying
 * to compile pygame and a build on Apple's `/usr/bin/python3` (3.9) finds no matching
 * distribution at all. The window is where a wheel exists for every package.
 */
export const PYTHON_MIN: readonly [number, number] = [3, 10];
export const PYTHON_BELOW: readonly [number, number] = [3, 14];

/** Where the built environment lives, under the application's own data directory. */
export const ENV_FOLDER = 'sim-venv';

export interface EnvironmentMarker {
  readonly python: string;
  readonly packages: readonly PackagePin[];
  readonly builtAt: string;
  readonly version: string;
}

/** A step, a line of output, and how it ended. One shape, printed and shown the same way. */
export type EnvProgress =
  | { readonly kind: 'step'; readonly text: string }
  | { readonly kind: 'line'; readonly text: string }
  | { readonly kind: 'done'; readonly python: string }
  | { readonly kind: 'failed'; readonly reason: string };

export interface EnvironmentRequest {
  /** The application's data directory. Never the user's home. */
  readonly root: string;
  /** The interpreter to build from. It must exist; nothing here invents one. */
  readonly base: string;
  /**
   * Whether this environment is for stepping a simulator.
   *
   * The kinematic loop needs three packages; a stepped one needs the backend too, and it is a
   * platform-pinned wheel rather than a version that happens to resolve. Off by default so a build
   * that only draws a scene does not download a simulator.
   */
  readonly backend?: boolean;
}

/**
 * What to tell a person before anything is downloaded.
 *
 * The figure is measured rather than guessed: a built environment on this machine is 314 MB on
 * disk after installation, and the downloads are smaller than that. The sentence says both,
 * because "314 MB" and "314 MB to download" are different promises.
 */
export const ENVIRONMENT_SIZE_NOTE =
  'about 40 MB to download, 314 MB on disk once installed: gymnasium 1.0.0, numpy below 2, and gym-pusht 0.1.8';

/** Whether a run has an interpreter to use, and where the environment lives. */
export interface EnvStatus {
  /** The interpreter a run would use, or null when nothing has been built. */
  readonly python: string | null;
  /** Where it would live, so a person can look at it without asking. */
  readonly folder: string;
}

// LeRobot for local model tests (K31 Task 1.4) ----------------------------------------------------

/** The second environment: LeRobot 0.7.0 for running a model test on this machine. */
export const LEROBOT_ENV_FOLDER = 'lerobot-venv';

/** LeRobot 0.7.0's own `Requires-Python: >=3.12`. */
export const LEROBOT_PYTHON_MIN: readonly [number, number] = [3, 12];

/** The pin a local model test installs: the pinned release with the extras the test needs. */
export function lerobotPackages(extras: readonly string[]): readonly PackagePin[] {
  const clean = extras.filter((extra) => /^[a-z0-9][a-z0-9-]*$/.test(extra));
  return [{ name: `lerobot[${clean.join(',')}]`, version: '==0.7.0' }];
}

/**
 * Whether this machine can run current LeRobot at all. LeRobot 0.7.0 needs PyTorch 2.7 or newer,
 * and PyTorch stopped publishing Intel-mac wheels before 2.7 (checked: `uv pip install torch>=2.7`
 * refuses `macosx_x86_64`), so an Intel Mac runs model tests on Kaggle only.
 */
export function localLerobotSupport(platform: string): { readonly ok: true } | { readonly ok: false; readonly line: string; readonly sentence: string } {
  if (platform === 'darwin-arm64' || platform === 'linux-x64' || platform === 'linux-arm64') return { ok: true };
  if (platform === 'darwin-x64') {
    return { ok: false, line: 'Not on this Mac', sentence: "This Mac can't run current LeRobot (needs PyTorch 2.7+); use Kaggle." };
  }
  return { ok: false, line: 'Not on this machine', sentence: `Kepler has no local LeRobot build for ${platform}; use Kaggle.` };
}
