/**
 * The vocabulary join, read from the files a project actually has.
 *
 * Three files and one number answer the question the editor asks: a robot model (URDF or
 * MJCF) states the joints a policy commands, a dataset's `meta/info.json` states the names
 * and width of `observation.state`, a `meta/modality.json` states which component owns
 * which slice, and a policy config states how many inputs it reads. Held against each
 * other they either agree or name the position where they stop agreeing.
 *
 * A missing file is not a defect and is not an error: a project can have a dataset and no
 * model yet. What the reader refuses is a file it was pointed at and cannot read, by name,
 * because "there is no modality.json here" and "I could not open the one you named" are
 * different statements and only one of them is about the project.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { readInfo } from '../lerobot/index.ts';
import {
  joinVocabulary,
  jointsFromMjcf,
  jointsFromUrdf,
  readModality,
  type DatasetVocabulary,
  type ModalityComponent,
  type RobotVocabulary,
  type VocabularyJoin,
} from '../../shared/vocabulary.ts';

export interface VocabularyJoinRequest {
  /** A project folder to discover the three files from. Explicit paths win over what is found. */
  readonly project?: string;
  /** The robot's model: a `.urdf`, or an MJCF `.xml`. */
  readonly model?: string;
  /** A dataset root, read through the same `meta/info.json` reader the rest of the build uses. */
  readonly dataset?: string;
  /** A `modality.json`; defaults to `meta/modality.json` under the dataset when one is given. */
  readonly modality?: string;
  /** A policy config whose `input_features.observation.state.shape` states the input width. */
  readonly policy?: string;
  /** The width a caller already knows, used when there is no config file to read it from. */
  readonly policyInputs?: number;
}

export interface VocabularySource {
  readonly path: string;
  readonly kind: 'model' | 'dataset' | 'modality' | 'policy';
}

export interface VocabularyReading extends VocabularyJoin {
  readonly model: RobotVocabulary | null;
  readonly dataset: DatasetVocabulary | null;
  readonly modality: readonly ModalityComponent[] | null;
  readonly policyInputs: number | null;
  /** Every file the answer came from, so a surface can say what it is reading. */
  readonly sources: readonly VocabularySource[];
}

export interface VocabularyDiscovery {
  readonly model: string | null;
  readonly dataset: string | null;
  readonly modality: string | null;
  /** What the walk refused to look at, so a surface can say the answer is about a bounded folder. */
  readonly skipped: readonly string[];
}

const SKIPPED = new Set(['node_modules', '.git', 'dist', 'out', '.venv', 'venv', '__pycache__']);

/**
 * The files a project states its vocabulary in, found rather than typed.
 *
 * A person should not have to hand a panel three paths before it can answer, and guessing wrong is
 * worse than saying nothing: the model is the first URDF or MJCF under the folder, the dataset is
 * the first folder holding a `meta/info.json`, and the modality file is that dataset's own. The walk
 * is bounded in depth and in count, and it reports what it skipped so an absence can be read as
 * "not here" rather than "not looked for".
 */
export async function discoverVocabulary(project: string, depth = 4, limit = 2000): Promise<VocabularyDiscovery> {
  const skipped: string[] = [];
  let model: string | null = null;
  let dataset: string | null = null;
  let seen = 0;

  const walk = async (folder: string, left: number): Promise<void> => {
    if (left < 0 || seen >= limit) return;
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => null);
    if (entries === null) return;
    const names = entries.map((entry) => entry.name).sort();
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name !== 'meta' && (await exists(path.join(folder, entry.name, 'meta/info.json')))) {
        dataset ??= path.join(folder, entry.name);
      }
    }
    for (const name of names) {
      if (seen >= limit) return;
      const full = path.join(folder, name);
      const entry = entries.find((candidate) => candidate.name === name);
      if (entry === undefined) continue;
      if (entry.isDirectory()) {
        if (SKIPPED.has(entry.name)) {
          skipped.push(full);
          continue;
        }
        await walk(full, left - 1);
        continue;
      }
      seen += 1;
      if (!entry.isFile()) continue;
      if (model !== null) continue;
      if (name.endsWith('.urdf')) {
        model = full;
        continue;
      }
      // An `.xml` is only a model when it is MJCF: an unrelated XML found first must not become
      // a refusal about a file the join was never pointed at.
      if (name.endsWith('.xml')) {
        const head = await readFile(full, 'utf8').then((text) => text.slice(0, 400)).catch(() => '');
        if (/<mujoco\b/.test(head)) model = full;
      }
    }
  };

  await walk(project, depth);
  return {
    model,
    dataset,
    modality: dataset === null ? null : path.join(dataset, 'meta/modality.json'),
    skipped,
  };
}

export async function joinProjectVocabulary(request: VocabularyJoinRequest): Promise<VocabularyReading> {
  const sources: VocabularySource[] = [];
  const discovery =
    request.project !== undefined && request.project.length > 0
      ? await discoverVocabulary(request.project)
      : null;
  const modelPath = request.model ?? discovery?.model ?? undefined;
  const datasetPath = request.dataset ?? discovery?.dataset ?? undefined;
  const modalityPath = request.modality ?? discovery?.modality ?? undefined;
  const model = await readModel(modelPath, sources);
  const dataset = await readDataset(datasetPath, sources);
  const modality = await readModalityFile(modalityPath, datasetPath, sources);
  const policyInputs = await readPolicyInputs(request.policy, request.policyInputs, sources);

  const join = joinVocabulary({ model, dataset, modality, policyInputs });
  return { ...join, model, dataset, modality, policyInputs, sources };
}

async function readModel(file: string | undefined, sources: VocabularySource[]): Promise<RobotVocabulary | null> {
  if (file === undefined || file.length === 0) return null;
  const text = await readText(file, 'model');
  const mujoco = /<mujoco\b/.test(text);
  if (!mujoco && !/<robot\b/.test(text)) {
    throw new Error(`${file} names neither a <robot> nor a <mujoco> element, so it is neither a URDF nor an MJCF model`);
  }
  const source: RobotVocabulary['source'] = mujoco ? 'mjcf' : 'urdf';
  sources.push({ path: file, kind: 'model' });
  return { source, joints: mujoco ? jointsFromMjcf(text) : jointsFromUrdf(text) };
}

async function readDataset(root: string | undefined, sources: VocabularySource[]): Promise<DatasetVocabulary | null> {
  if (root === undefined || root.length === 0) return null;
  const info = await readInfo(root);
  const state = info.features['observation.state'];
  if (state === undefined) {
    throw new Error(`the dataset at ${root} records no observation.state, so it states no state vocabulary`);
  }
  sources.push({ path: path.join(root, 'meta/info.json'), kind: 'dataset' });
  const names = Array.isArray(state.names) && state.names.every((name) => typeof name === 'string') ? (state.names as string[]) : null;
  const width = typeof state.shape[0] === 'number' ? state.shape[0] : (names?.length ?? null);
  return { names, width };
}

async function readModalityFile(
  file: string | undefined,
  dataset: string | undefined,
  sources: VocabularySource[],
): Promise<readonly ModalityComponent[] | null> {
  const explicit = file !== undefined && file.length > 0;
  const target = explicit ? file : dataset !== undefined && dataset.length > 0 ? path.join(dataset, 'meta/modality.json') : undefined;
  if (target === undefined) return null;
  if (!explicit && !(await exists(target))) return null;
  const text = await readText(target, 'modality');
  sources.push({ path: target, kind: 'modality' });
  return readModality(text);
}

/**
 * The input width a policy is configured for, from the shape LeRobot policy configs write:
 * `input_features["observation.state"].shape`, either `7` or `[7]`.
 */
async function readPolicyInputs(
  file: string | undefined,
  stated: number | undefined,
  sources: VocabularySource[],
): Promise<number | null> {
  if (file !== undefined && file.length > 0) {
    const text = await readText(file, 'policy');
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw new Error(`${file} is not valid JSON (${error instanceof Error ? error.message : String(error)})`);
    }
    const features = isRecord(parsed) ? parsed['input_features'] : undefined;
    if (!isRecord(features)) {
      throw new Error(`${file} declares no input_features, so it states no input width and is not a policy config`);
    }
    const state = features['observation.state'];
    const shape = isRecord(state) ? state['shape'] : undefined;
    const width = typeof shape === 'number' ? shape : Array.isArray(shape) && typeof shape[0] === 'number' ? shape[0] : null;
    if (width === null) {
      throw new Error(`${file} declares no input_features["observation.state"].shape, so its input width is not stated`);
    }
    sources.push({ path: file, kind: 'policy' });
    return width;
  }
  return typeof stated === 'number' && Number.isFinite(stated) ? stated : null;
}

async function readText(file: string, kind: string): Promise<string> {
  const info = await stat(file).catch(() => null);
  if (info === null) throw new Error(`there is no ${kind} file at ${file}`);
  if (!info.isFile()) throw new Error(`${file} is not a file`);
  return readFile(file, 'utf8');
}

async function exists(file: string): Promise<boolean> {
  const info = await stat(file).catch(() => null);
  return info !== null && info.isFile();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
