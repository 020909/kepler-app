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
