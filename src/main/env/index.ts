/**
 * Building the environment a rollout needs, and refusing honestly when it cannot.
 *
 * The rule this file exists for is that a packaged application cannot run a simulation on a
 * stranger's machine until it can make its own interpreter. It builds a virtual environment under
 * the application's data directory, from an interpreter that already exists, installs the pinned
 * packages (including the platform's simulator), and reports each step as a line so a surface shows
 * progress rather than a spinner.
 *
 * Four rules from this build, all of them load bearing:
 *
 * 1. **Never invent an interpreter.** The base is checked before anything runs and the refusal
 *    names the path. A guessed `python3` that turns out to be the system's 3.9 is a worse failure
 *    than no python at all, because it fails later and somewhere else.
 * 2. **A setup is a process that reports its lines**, the same discipline a run follows.
 * 3. **Nothing half installed is ever trusted.** The environment is built in a staging folder,
 *    marked complete by a file, and moved into place by one rename. A failure removes the staging
 *    folder, so a later run either finds a whole environment or finds none.
 * 4. **The size is said before the download**, because a metered connection is somebody's money.
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  PYTHON_BELOW,
  pythonMinFor,
  ENV_FOLDER,
  ENV_MARKER,
  SIM_PACKAGES,
  backendPins,
  type EnvProgress,
  type EnvironmentMarker,
  type EnvironmentRequest,
  type PackagePin,
} from '../../shared/environment.ts';

/** Where the built interpreter is, and where the marker that vouches for it lives. */
export interface EnvironmentLocation {
  readonly folder: string;
  readonly python: string;
  readonly marker: string;
}

export function environmentAt(root: string, name: string = ENV_FOLDER): EnvironmentLocation {
  const folder = path.join(root, name);
  return { folder, python: path.join(folder, 'bin', 'python'), marker: path.join(folder, ENV_MARKER) };
}

const exists = async (file: string): Promise<boolean> =>
  stat(file)
    .then((info) => info.isFile() || info.isDirectory())
    .catch(() => false);

/**
 * The environment a run can use, or null.
 *
 * Both halves are required: the interpreter and its marker. A folder with a `bin/python` and no
 * marker is a build that died between two commands, and running a rollout against it is how a
 * person gets an import error they cannot explain.
 */
export async function usableEnvironment(root: string, name: string = ENV_FOLDER): Promise<string | null> {
  const location = environmentAt(root, name);
  const [python, marker] = await Promise.all([exists(location.python), exists(location.marker)]);
  if (!python || !marker) return null;
  const recorded = await readFile(location.marker, 'utf8').then(
    (text) => JSON.parse(text) as EnvironmentMarker,
    () => null,
  );
  if (recorded === null) return null;
  return (await exists(recorded.python)) ? recorded.python : null;
}

/** Resolves a run's interpreter: what it was told to use, then what it built, then a refusal. */
export async function resolveInterpreter(root: string, configured?: string): Promise<string> {
  if (configured !== undefined && configured !== '') {
    if (!(await exists(configured))) {
      throw new Error(`no interpreter at ${configured}: this application does not guess one`);
    }
    return configured;
  }
  const built = await usableEnvironment(root);
  if (built !== null) return built;
  throw new Error(
    `no simulation environment yet: this run needs one, and Kepler has not built it. ${ENV_FOLDER} under the application's data directory is where it would go.`,
  );
}

/**
 * The interpreter a stepped run uses, built if this machine has no environment with a simulator.
 *
 * Three answers, in order, and each one names what it did: a configured interpreter is used as
 * given, the environment this application built is used when it can import the backend, and a
 * machine that has neither builds one from a base interpreter it already has. Nothing is guessed:
 * a configured path that cannot import a simulator is refused by name rather than silently rebuilt.
 */
/**
 * How long a first-time environment build may take before the run stops waiting for it.
 *
 * Building is a virtual environment and a `pip install` of the simulator and its dependencies, over
 * whatever link the machine has: it is the one step in a run whose duration nothing here controls.
 * Twenty minutes is a ceiling on an install that has hung, not a budget for a slow one — a run that
 * hits it says what it was still installing, so the person can finish the install or fix the link.
 */
export const ENVIRONMENT_TIMEOUT_MS = 20 * 60_000;

export async function resolvePhysicsInterpreter(options: {
  readonly profile: string;
  readonly configured: string | null;
  readonly root: string;
  readonly report?: (progress: EnvProgress) => void;
  readonly run?: CommandRunner;
  /** The ceiling on a build, for a caller with its own budget. Defaults to the one above. */
  readonly timeoutMs?: number;
}): Promise<string> {
  const canImport = async (candidate: string): Promise<boolean> =>
    (await interpreterVersion(candidate, options.run ?? spawnRunner)) !== null &&
    (await collectRunner(options.run ?? spawnRunner)(candidate, ['-c', 'import mujoco; print(mujoco.__version__)']).catch(() => null)) !== null;

  if (options.configured !== null && options.configured !== '') {
    if (!(await exists(options.configured))) {
      throw new Error(`no interpreter at ${options.configured}: this run does not guess one`);
    }
    if (!(await canImport(options.configured))) {
      throw new Error(`${options.configured} cannot import mujoco, and physics mode steps a simulator rather than pretending to`);
    }
    return options.configured;
  }

  /**
   * An operator's own interpreter, for a machine that already has one.
   *
   * Automation and a machine where the build is blocked behind a proxy both need to say where the
   * simulator is without editing the application, and a path is not a secret. It is checked the same
   * way a configured one is, and a path that cannot import a simulator is refused by name rather
   * than quietly falling through to a download.
   */
  const named = process.env['KEPLER_PYTHON'] ?? null;
  if (named !== null && named !== '') {
    if (!(await exists(named))) throw new Error(`KEPLER_PYTHON names ${named}, and there is no interpreter there`);
    if (!(await canImport(named))) throw new Error(`KEPLER_PYTHON names ${named}, which cannot import mujoco`);
    return named;
  }

  const built = await usableEnvironment(options.profile);
  if (built !== null && (await canImport(built))) return built;

  const chosen = await findBase(BASE_CANDIDATES);
  if (chosen === null) {
    throw new Error(
      `physics mode needs an interpreter with mujoco, this machine has no environment that has one, and none of the base interpreters tried is in the window this build supports. Install a Python between ${pythonMinFor(`${process.platform}-${process.arch}`).join('.')} and 3.13 (${process.platform === 'linux' ? 'on Ubuntu 22.04: sudo apt install python3.11 python3.11-venv' : 'Homebrew or python.org'}) and run the build again.`,
    );
  }
  /**
   * The build is reported and bounded, because it is the one step nothing here controls the speed of.
   *
   * A packaged application opened for the first time has no environment, so a physics run begins by
   * creating one and installing MuJoCo into it. That is minutes of a person's time with a `pip`
   * writing to a pipe nobody reads, and until now the run waited on it with no ceiling and no line
   * on screen: the panel sat at two of nine steps for twelve minutes and read as a hang. It is not
   * a hang - it is an install - and the two are told apart by saying so and by stopping.
   */
  const report = options.report ?? (() => undefined);
  let latest = 'choosing the interpreter to build from';
  const bounded = options.timeoutMs ?? ENVIRONMENT_TIMEOUT_MS;
  const building = buildEnvironment({ root: options.profile, base: chosen.base, ...(options.run === undefined ? {} : { run: options.run }) }, (progress) => {
    latest =
      progress.kind === 'failed'
        ? progress.reason
        : progress.kind === 'done'
          ? `the environment at ${progress.python}`
          : progress.text;
    report(progress);
  });
  return await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new Error(
          `building the simulator environment did not finish in ${Math.round(bounded / 1000)} s: it was still at "${latest}" when the run stopped waiting for it, and physics mode steps a simulator rather than measuring the plan it was given`,
        ),
      );
    }, bounded);
    building.then(
      (python) => {
        clearTimeout(timer);
        resolve(python);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
    // The install itself is not killed: it finishes on its own and leaves the environment the next
    // run finds. What stops is this run waiting for it, which is the part this build owns.
    building.catch(() => undefined);
  });
}

/** How a command is run, injected so a test can watch it without installing anything. */
export interface CommandRunner {
  /** Runs one command, calling `onLine` for each line of output. Rejects on a non zero exit. */
  (command: string, args: readonly string[], onLine: (line: string) => void): Promise<void>;
}

/** Runs one command and collects its output, for the two things that need an answer, not a log. */
const collectRunner = (run: CommandRunner): ((command: string, args: readonly string[]) => Promise<string>) => {
  return async (command, args) => {
    const lines: string[] = [];
    await run(command, args, (line) => lines.push(line));
    return lines.join('\n');
  };
};

/** The base interpreter's major and minor version, or null when it cannot even be asked. */
export async function interpreterVersion(base: string, run: CommandRunner = spawnRunner): Promise<[number, number] | null> {
  const collect = collectRunner(run);
  const answer = await collect(base, ['-c', 'import sys; print(sys.version_info[0], sys.version_info[1])']).catch(() => null);
  if (answer === null) return null;
  const parts = answer.trim().split(/\s+/).map((part) => Number(part));
  if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return null;
  return [parts[0]!, parts[1]!];
}

const THIS_PLATFORM = `${process.platform}-${process.arch}`;
export const inWindow = (version: [number, number], min: readonly [number, number] = pythonMinFor(THIS_PLATFORM)): boolean =>
  (version[0] > min[0] || (version[0] === min[0] && version[1] >= min[1])) &&
  (version[0] < PYTHON_BELOW[0] || (version[0] === PYTHON_BELOW[0] && version[1] < PYTHON_BELOW[1]));

export interface BaseChoice {
  readonly base: string;
  readonly version: string;
  /** Everything that was tried, so a refusal can say what the machine actually has. */
  readonly tried: readonly { readonly command: string; readonly version: string | null }[];
}

/**
 * The interpreter to build from, chosen by asking rather than by guessing.
 *
 * Candidates are the ones a Mac plausibly has, in the order a sensible one appears, and each is
 * executed to find its version. Every candidate that is missing or out of the window is reported
 * with what it said, because "no working python" is not actionable and "python3 is 3.15, python3.13
 * is not installed" is.
 */
export async function findBase(
  candidates: readonly string[],
  run: CommandRunner = spawnRunner,
): Promise<BaseChoice> {
  const tried: { command: string; version: string | null }[] = [];
  for (const candidate of candidates) {
    if (!(await exists(candidate))) {
      tried.push({ command: candidate, version: null });
      continue;
    }
    const version = await interpreterVersion(candidate, run);
    if (version === null) {
      tried.push({ command: candidate, version: null });
      continue;
    }
    const label = `${version[0]}.${version[1]}`;
    tried.push({ command: candidate, version: label });
    if (inWindow(version)) return { base: candidate, version: label, tried };
  }
  throw new Error(
    `no interpreter between ${pythonMinFor(THIS_PLATFORM).join('.')} and ${PYTHON_BELOW[0]}.${PYTHON_BELOW[1] - 1} on this machine: ${tried
      .map((entry) => `${entry.command} ${entry.version === null ? 'is not there or would not answer' : `is ${entry.version}`}`)
      .join(', ')}`,
  );
}

/** The candidates a Mac or a Linux machine plausibly has, in the order a wheel-compatible one is likely to appear. */
export const BASE_CANDIDATES: readonly string[] = [
  '/usr/local/bin/python3.13',
  '/usr/local/bin/python3.12',
  '/usr/local/bin/python3.11',
  '/opt/homebrew/bin/python3.13',
  '/opt/homebrew/bin/python3.12',
  '/opt/homebrew/bin/python3.11',
  /** python.org installs here, outside both Homebrew prefixes, and the package is common. */
  '/Library/Frameworks/Python.framework/Versions/3.13/bin/python3.13',
  '/Library/Frameworks/Python.framework/Versions/3.12/bin/python3.12',
  '/Library/Frameworks/Python.framework/Versions/3.11/bin/python3.11',
  '/usr/local/bin/python3',
  /** Linux: a versioned interpreter (Ubuntu's own, or the deadsnakes PPA) before the default one. */
  '/usr/bin/python3.13',
  '/usr/bin/python3.12',
  '/usr/bin/python3.11',
  '/usr/bin/python3.10',
  '/usr/bin/python3',
];

export const spawnRunner: CommandRunner = (command, args, onLine) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, [...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    const read = createInterface({ input: child.stdout });
    read.on('line', (line) => onLine(line.trimEnd()));
    const problems: string[] = [];
    const trouble = createInterface({ input: child.stderr });
    trouble.on('line', (line) => {
      problems.push(line.trimEnd());
      onLine(line.trimEnd());
    });
    child.on('error', (error) => reject(new Error(`${command} could not be started: ${error.message}`)));
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(command)} ${args[0] ?? ''} exited ${String(code)}: ${problems.slice(-3).join(' | ')}`));
    });
  });

export interface BuildOptions extends EnvironmentRequest {
  /** Defaults to a real process spawn; a test injects its own. */
  readonly run?: CommandRunner;
  readonly now?: () => Date;
  /**
   * Which environment (K31): the simulator one by default, or another folder with its own pins,
   * such as `lerobot-venv` with LeRobot 0.7.0 for local model tests.
   */
  readonly env?: { readonly folder: string; readonly pins: readonly PackagePin[] };
}

/** The build running in a folder, and the spec it is building. */
interface RunningBuild {
  readonly spec: string;
  readonly promise: Promise<string>;
}

/** Builds already running, per environment folder, so two callers cannot tear down each other. */
const building = new Map<string, RunningBuild>();

/**
 * How many other builds one caller will wait out before it refuses by name.
 *
 * A caller only waits when the folder is busy with a build for a different spec; each wait ends
 * with that build settling, after which the caller starts its own. Four is enough for every group
 * this application produces and small enough that a folder thrashing between specs reports itself
 * instead of queueing forever.
 */
const SHARE_WAITS = 4;

/** The pins a request installs. `sim-venv` has one spec; another folder carries its own. */
function pinsFor(options: BuildOptions): readonly PackagePin[] {
  return options.env !== undefined ? options.env.pins : [...SIM_PACKAGES, ...backendPins(`${process.platform}-${process.arch}`)];
}

/** The spec a request asks for, as one comparable string. */
function specOf(options: BuildOptions): string {
  return pinsFor(options)
    .map((pin) => `${pin.name}${pin.version}`)
    .sort()
    .join(' ');
}

/**
 * Build the environment, reporting every step.
 *
 * Two surfaces can ask for the same environment before the first has finished: the loop costs both
 * worlds while the first-launch overlay settles, and a station can remount during that transition.
 * A second build would remove the first's staging folder and its `ensurepip` would fail, which is
 * exactly how the packaged first launch once refused physics. Callers that arrive during a build
 * share it; only a later request after it settles starts another.
 *
 * The staging folder is a sibling of the real one rather than a temp directory, because the rename
 * at the end has to stay on one filesystem to be atomic. A build that fails removes its staging
 * folder and leaves a previous environment untouched.
 */
export function buildEnvironment(options: BuildOptions, report: (progress: EnvProgress) => void = () => undefined): Promise<string> {
  return environmentFor(options, report, SHARE_WAITS);
}

/**
 * The environment this request asked for, sharing only a build of the same spec.
 *
 * Sharing is keyed by folder, but a folder can be asked for by callers naming different pins:
 * `lerobot-venv` grows its extras per test, so two local model tests can name different specs for
 * the same folder. Returning somebody else's build would be a silent wrong environment — the same
 * shape of failure as the first-launch race this sharing exists to fix — so a build is only shared
 * when its spec is this caller's own. When it is not, the caller waits for that build to settle and
 * asks again, which starts its own. The waits are bounded so a folder that keeps being asked for
 * different specs refuses by name rather than queueing behind them forever.
 */
async function environmentFor(
  options: BuildOptions,
  report: (progress: EnvProgress) => void,
  waitsLeft: number,
): Promise<string> {
  const folder = environmentAt(options.root, options.env?.folder ?? ENV_FOLDER).folder;
  const spec = specOf(options);
  const running = building.get(folder);
  if (running !== undefined) {
    if (running.spec === spec) return await running.promise;
    await running.promise.catch(() => undefined);
    if (waitsLeft <= 0) {
      throw new Error(
        `the environment in ${folder} keeps being built for other packages, so ${spec} was not installed: ${String(SHARE_WAITS)} builds went by without an interpreter for this request`,
      );
    }
    return environmentFor(options, report, waitsLeft - 1);
  }
  let entry: RunningBuild | undefined;
  const shared = buildEnvironmentOnce(options, report).finally(() => {
    if (building.get(folder) === entry) building.delete(folder);
  });
  entry = { spec, promise: shared };
  building.set(folder, entry);
  return shared;
}

async function buildEnvironmentOnce(options: BuildOptions, report: (progress: EnvProgress) => void): Promise<string> {
  const run = options.run ?? spawnRunner;
  const now = options.now ?? (() => new Date());
  const location = environmentAt(options.root, options.env?.folder ?? ENV_FOLDER);

  if (!(await exists(options.base))) {
    const reason = `no interpreter at ${options.base}: this application builds from one that exists rather than guessing one`;
    report({ kind: 'failed', reason });
    throw new Error(reason);
  }

  const staging = `${location.folder}.staging-${process.pid}`;
  await rm(staging, { recursive: true, force: true }).catch(() => undefined);
  await mkdir(staging, { recursive: true });

  try {
    report({ kind: 'step', text: `creating a virtual environment in ${location.folder}` });
    await run(options.base, ['-m', 'venv', staging], (line) => report({ kind: 'line', text: line })).catch((error: unknown) => {
      // Debian and Ubuntu ship Python without venv; the error names ensurepip and not the fix.
      if (process.platform === 'linux') throw new Error(`${error instanceof Error ? error.message : String(error)} (on Ubuntu or Debian: sudo apt install python3-venv)`);
      throw error;
    });

    const staged = path.join(staging, 'bin', 'python');
    /**
     * `sim-venv` has one spec, always including the simulator.
     *
     * A kinematic-only build and a physics build used to share the folder with different pins. A
     * caller that arrived while the smaller build was running then received an environment without
     * MuJoCo, and physics refused on a machine that had just installed a simulator. The backend is
     * small next to the alternative of two meanings for one folder.
     */
    const pins = pinsFor(options);
    report({ kind: 'step', text: `installing ${pins.map((pin) => `${pin.name}${pin.version}`).join(', ')}` });
    await run(
      staged,
      ['-m', 'pip', 'install', '--no-input', '--disable-pip-version-check', ...pins.map((pin) => `${pin.name}${pin.version}`)],
      (line) => report({ kind: 'line', text: line }),
    );

    /** The marker is written before the move: an environment is complete or it is not present. */
    const marker: EnvironmentMarker = {
      python: path.join(location.folder, 'bin', 'python'),
      packages: pins,
      builtAt: now().toISOString(),
      version: '1',
    };
    await writeFile(path.join(staging, ENV_MARKER), `${JSON.stringify(marker, null, 2)}\n`, 'utf8');

    await rm(location.folder, { recursive: true, force: true }).catch(() => undefined);
    await rename(staging, location.folder);
    report({ kind: 'done', python: location.python });
    return location.python;
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    const reason = `the environment was not built: ${String(error)}`;
    report({ kind: 'failed', reason });
    throw new Error(reason);
  }
}
