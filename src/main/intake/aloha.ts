/**
 * Legacy ALOHA HDF5, read by the interpreter this application builds rather than by one it hopes
 * the machine has.
 *
 * HDF5 is the one format in this ladder that has no honest TypeScript reader at this size, and the
 * spec's decision is explicit: it goes through `usableEnvironment`, the same provisioned Python the
 * rollouts and the fits use, never a system `python3` and never a dependency the application does
 * not ship. So the interpreter is *asked for*, and two absences are refused in sentences rather
 * than papered over: no environment built at all, and an environment that cannot import h5py.
 *
 * The protocol is JSON lines, one per episode, which is the same shape the launcher's take lines
 * already have: the child states a fact and the parent decides what it means. Nothing about a
 * missing channel is defaulted in the child either — it names the channel and the parent records a
 * hole, so the same sentence reaches the card whichever side noticed first.
 */
import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import path from 'node:path';
import type { IntakeField, IntakeHole } from '../../shared/intake.ts';
import { ENV_FOLDER } from '../../shared/environment.ts';
import { usableEnvironment } from '../env/index.ts';
import type { Draft, DraftEpisode } from './corpus.ts';

const EPISODE_FILE = /^episode_?\d+.*\.hdf5$/i;

/**
 * The reader, as the child runs it.
 *
 * It writes JSON lines and nothing else on stdout, because every line is consumed: a stray print
 * from an import would arrive as a line the parent cannot read, and the parent refuses an
 * unreadable line rather than skipping it. The state is `observations/qpos`, the action is
 * `action`, and the cameras are named rather than decoded.
 */
export const ALOHA_SCRIPT = `
import glob, json, os, sys

def emit(**payload):
    sys.stdout.write(json.dumps(payload) + "\\n")
    sys.stdout.flush()

root = sys.argv[1]
try:
    import h5py
    import numpy
except Exception as error:
    emit(kind="refusal", sentence=(
        "this is a legacy ALOHA HDF5 folder and the environment at " + sys.executable +
        " cannot import h5py, the one module its reader needs: " + str(error) +
        ". h5py is not part of the environment this build provisions"))
    sys.exit(0)

def array_of(handle, names):
    for name in names:
        try:
            if name in handle:
                value = numpy.asarray(handle[name])
                return value.reshape(len(value), -1) if value.ndim == 1 else value
        except Exception:
            return None
    return None

for ordinal, file_path in enumerate(sorted(glob.glob(os.path.join(root, "episode_*.hdf5")))):
    name = os.path.basename(file_path)
    try:
        with h5py.File(file_path, "r") as handle:
            state = array_of(handle, ["observations/qpos", "qpos", "state"])
            action = array_of(handle, ["action", "actions"])
            cameras = []
            try:
                if "observations/images" in handle:
                    cameras = sorted(list(handle["observations/images"].keys()))
            except Exception:
                cameras = []
            if state is None:
                emit(kind="note", name="episode " + str(ordinal),
                     sentence=name + " carries no observations/qpos, so there is no state frame in it")
                continue
            emit(kind="episode", source=name, state=state.tolist(),
                 action=None if action is None else action.tolist(), cameras=cameras)
    except Exception as error:
        emit(kind="note", name="episode " + str(ordinal),
             sentence=name + " could not be read: " + str(error))
`;

/** How one interpreter run is started, injected so a test needs no interpreter to have h5py. */
export interface InterpreterRunner {
  (python: string, args: readonly string[], onLine: (line: string) => void): Promise<void>;
}

export const spawnInterpreter: InterpreterRunner = (python, args, onLine) =>
  new Promise((resolve, reject) => {
    let settled = false;
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(python, [...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      reject(new Error(`${python} could not be started: ${String(error)}`));
      return;
    }
    const problems: string[] = [];
    const stdout = child.stdout;
    const stderr = child.stderr;
    if (stdout === null || stderr === null) {
      settled = true;
      reject(new Error(`${python} did not open a pipe this reader can read`));
      return;
    }
    const out = createInterface({ input: stdout });
    out.on('line', (line) => onLine(line));
    const err = createInterface({ input: stderr });
    err.on('line', (line) => problems.push(line));
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      reject(new Error(`${python} could not be started: ${error.message}`));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(python)} exited ${String(code)}: ${problems.slice(-3).join(' | ')}`));
    });
  });

interface EpisodeLine {
  readonly kind: 'episode';
  readonly source: string;
  readonly state: unknown;
  readonly action: unknown;
  readonly cameras: unknown;
}

function rows(value: unknown): number[][] | null {
  if (!Array.isArray(value)) return null;
  const out: number[][] = [];
  for (const row of value) {
    if (!Array.isArray(row)) return null;
    out.push(row.map((entry) => Number(entry)));
  }
  return out;
}

export interface AlohaOptions {
  readonly root: string;
  /** The application's data directory, where the provisioned environment lives. */
  readonly userData: string;
  readonly run?: InterpreterRunner;
}

export async function readAloha(options: AlohaOptions): Promise<Draft> {
  const files = (await readdir(options.root).catch(() => [] as string[])).filter((name) => EPISODE_FILE.test(name)).sort();
  const filesRead = [...files];
  const holes: IntakeHole[] = [];
  const fields: IntakeField[] = [];
  const ignored: Draft['ignored'] = [];

  const missingEnvironment = (): Draft => ({
    format: 'aloha',
    filesRead,
    fields,
    holes,
    ignored,
    episodes: [],
    clock: 'step-index',
    refusal:
      `this is a legacy ALOHA HDF5 folder and Kepler has not built the environment its reader runs in: ` +
      `${ENV_FOLDER} under the application's data directory is where it would go, and the environment channels on this card build it`,
  });

  const python = await usableEnvironment(options.userData);
  if (python === null) return missingEnvironment();
  if (files.length === 0) {
    return {
      format: 'aloha',
      filesRead,
      fields,
      holes,
      ignored,
      episodes: [],
      clock: 'step-index',
      refusal: `there is no episode_*.hdf5 under ${options.root}, so there is nothing to read`,
    };
  }

  const run = options.run ?? spawnInterpreter;
  const episodes: DraftEpisode[] = [];
  let refusal: string | null = null;
  const cameraKeys = new Set<string>();

  await run(python, ['-c', ALOHA_SCRIPT, options.root], (line) => {
    if (line.trim() === '') return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      holes.push({
        name: 'interpreter output',
        sentence: `a line from ${path.basename(python)} was not JSON and was not read: ${line.slice(0, 120)}`,
      });
      return;
    }
    if (typeof parsed !== 'object' || parsed === null) return;
    const record = parsed as Record<string, unknown>;
    if (record['kind'] === 'refusal' && typeof record['sentence'] === 'string') {
      refusal = record['sentence'];
      return;
    }
    if (record['kind'] === 'note' && typeof record['sentence'] === 'string') {
      holes.push({ name: String(record['name'] ?? 'note'), sentence: record['sentence'] });
      return;
    }
    if (record['kind'] !== 'episode') return;
    const line_ = record as unknown as EpisodeLine;
    const state = rows(line_.state);
    if (state === null || state.length === 0) {
      holes.push({ name: `episode ${episodes.length}`, sentence: `${line_.source} carries a state this reader could not turn into rows` });
      return;
    }
    const action = rows(line_.action);
    if (action === null) {
      holes.push({ name: `episode ${episodes.length} action`, sentence: `${line_.source} carries no action array, so that episode has states and no actions` });
    }
    if (Array.isArray(line_.cameras)) {
      for (const camera of line_.cameras) cameraKeys.add(String(camera));
    }
    episodes.push({
      source: line_.source,
      task: null,
      stamps: state.map((_row, index) => index),
      states: state,
      actions: action === null || action.length !== state.length ? null : action,
    });
  });

  if (refusal !== null) {
    return { format: 'aloha', filesRead, fields, holes, ignored, episodes, clock: 'step-index', refusal };
  }

  fields.push({ field: 'observation.state', source: 'observations/qpos, as the file carries it' });
  if (episodes.some((episode) => episode.actions !== null)) {
    fields.push({ field: 'action', source: 'action, as the file carries it' });
  }
  holes.push({
    name: 'frame clock',
    sentence: 'the HDF5 episodes record no timestamps, so the frame clock is the step index and the corpus declares no rate',
  });
  holes.push({ name: 'task', sentence: 'the HDF5 episodes record no language instruction, so no episode names a task' });
  if (cameraKeys.size > 0) {
    holes.push({
      name: 'camera frames',
      sentence: `the files carry ${[...cameraKeys].slice(0, 3).join(', ')} under observations/images and this reader does not decode them, so the corpus carries no pixels`,
    });
  }

  return { format: 'aloha', filesRead, fields, holes, ignored, episodes, clock: 'step-index', refusal: null };
}
