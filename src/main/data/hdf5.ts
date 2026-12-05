/**
 * Robot-learning datasets in HDF5 (K31): robomimic and LIBERO (one file, `data/demo_N` groups),
 * ALOHA / ACT (one file per episode, `observations/qpos` and `action`) and DROID
 * (`observation/robot_state/joint_positions`, `action/...`).
 *
 * Read with h5wasm (HDF5 compiled to WebAssembly; software from the National Institute of
 * Standards and Technology, used under its licence statement). Within an episode Kepler takes:
 *
 *   action   a dataset named `actions` or `action`, or the first 2-D dataset in an `action` group
 *            (joint positions preferred)
 *   state    under `obs`, `observations` or `observation` (searched two levels deep), the 2-D
 *            dataset with as many rows as the action whose name says joints, qpos, state or
 *            proprio; with no action, the state's motion is ranked instead and the line says so
 *
 * The frame rate comes from the file's attributes (`fps`, `control_freq`, `frequency`, `hz`) when
 * it is there; otherwise the layout's usual rate is assumed (robomimic and LIBERO 20 Hz, ALOHA
 * 50 Hz, DROID 15 Hz) and the dataset's sentence says which rate was assumed.
 */
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { DatasetIndex } from '../../shared/lerobot.ts';
import type { DatasetQuality } from './quality.ts';
import { recordingIndex, recordingQuality, type RecordedEpisode, type Recording } from './recordings.ts';

type H5 = typeof import('h5wasm/node').default;
type H5Group = { keys(): string[]; get(name: string): unknown; attrs?: Record<string, { value: unknown }> };
type H5Dataset = { shape: number[] | null; value: unknown; to_array(): unknown; dtype?: unknown };

let module: H5 | null = null;
async function h5(): Promise<H5> {
  if (module === null) {
    const loaded = (await import('h5wasm/node')).default;
    await loaded.ready;
    module = loaded;
  }
  return module;
}

const isDataset = (node: unknown): node is H5Dataset => typeof node === 'object' && node !== null && 'shape' in node && Array.isArray((node as H5Dataset).shape);
const isGroup = (node: unknown): node is H5Group => typeof node === 'object' && node !== null && typeof (node as H5Group).keys === 'function' && !isDataset(node);

function child(group: H5Group, name: string): unknown {
  return group.keys().includes(name) ? group.get(name) : null;
}

/** Rows of a 2-D (or 1-D) numeric dataset as number arrays. */
function rows(dataset: H5Dataset): number[][] {
  const shape = dataset.shape ?? [];
  const flat = Array.from(dataset.value as ArrayLike<number>, Number);
  if (shape.length === 1) return flat.map((value) => [value]);
  const width = shape.slice(1).reduce((a, b) => a * b, 1);
  const out: number[][] = [];
  for (let i = 0; i < (shape[0] ?? 0); i += 1) out.push(flat.slice(i * width, (i + 1) * width));
  return out;
}

const numeric2d = (node: unknown): node is H5Dataset => isDataset(node) && (node.shape?.length ?? 0) >= 1 && (node.shape?.length ?? 0) <= 2 && ArrayBuffer.isView(node.value);

function actionOf(group: H5Group): { name: string; data: H5Dataset } | null {
  for (const name of ['actions', 'action']) {
    const node = child(group, name);
    if (numeric2d(node)) return { name, data: node };
    if (isGroup(node)) {
      const keys = node.keys();
      const preferred = keys.find((key) => /joint_pos/.test(key)) ?? keys.find((key) => numeric2d(node.get(key)));
      const data = preferred === undefined ? null : node.get(preferred);
      if (numeric2d(data)) return { name: `${name}/${preferred!}`, data };
    }
  }
  return null;
}

const STATE_NAME = /joint_pos|joint_states|qpos|state|proprio/i;

function stateOf(group: H5Group, length: number | null): { name: string; data: H5Dataset } | null {
  const candidates: { name: string; data: H5Dataset }[] = [];
  const walk = (node: H5Group, prefix: string, depth: number): void => {
    for (const key of node.keys()) {
      const value = node.get(key);
      const name = prefix === '' ? key : `${prefix}/${key}`;
      if (numeric2d(value) && STATE_NAME.test(key)) candidates.push({ name, data: value });
      else if (isGroup(value) && depth < 2) walk(value, name, depth + 1);
    }
  };
  for (const root of ['obs', 'observations', 'observation']) {
    const node = child(group, root);
    if (isGroup(node)) walk(node, root, 0);
  }
  const fits = candidates.filter((one) => length === null || (one.data.shape?.[0] ?? -1) === length);
  return fits.find((one) => /joint/i.test(one.name)) ?? fits.find((one) => /qpos/i.test(one.name)) ?? fits[0] ?? null;
}

function attributeRate(...nodes: unknown[]): number | null {
  for (const node of nodes) {
    const attrs = (node as H5Group | null)?.attrs;
    if (attrs === undefined) continue;
    for (const key of ['fps', 'control_freq', 'frequency', 'hz', 'frame_rate']) {
      const value = Number(attrs[key]?.value);
      if (Number.isFinite(value) && value > 0) return value;
    }
  }
  return null;
}

/** Every `.hdf5` / `.h5` under a folder (two levels), or the file itself. */
export async function hdf5Files(root: string): Promise<string[]> {
  const info = await stat(root).catch(() => null);
  if (info === null) return [];
  const isH5 = (name: string): boolean => /\.(hdf5|h5)$/i.test(name);
  if (info.isFile()) return isH5(root) ? [root] : [];
  const found: string[] = [];
  for (const name of (await readdir(root)).sort()) {
    const full = path.join(root, name);
    const entry = await stat(full).catch(() => null);
    if (entry?.isFile() === true && isH5(name)) found.push(full);
    else if (entry?.isDirectory() === true && !name.startsWith('.')) {
      for (const inner of (await readdir(full).catch(() => [] as string[])).sort()) if (isH5(inner)) found.push(path.join(full, inner));
    }
  }
  return found;
}

export async function isHdf5Dataset(root: string): Promise<boolean> {
  return (await hdf5Files(root)).length > 0;
}

function episodeFrom(group: H5Group, name: string, fps: number): { episode: RecordedEpisode; source: string } | null {
  const action = actionOf(group);
  const state = stateOf(group, action?.data.shape?.[0] ?? null);
  if (action === null && state === null) return null;
  const states = state === null ? rows(action!.data) : rows(state.data);
  const actions = action === null ? states : rows(action.data);
  const length = Math.min(states.length, actions.length);
  return {
    episode: {
      name,
      timestamps: Array.from({ length }, (_, i) => i / fps),
      states: states.slice(0, length),
      actions: actions.slice(0, length),
      motionOnly: action === null,
    },
    source: `state ${state?.name ?? action!.name}${action === null ? '' : `, action ${action.name}`}`,
  };
}

export async function readHdf5Dataset(root: string, budgetMs = 20_000): Promise<Recording> {
  const started = Date.now();
  const library = await h5();
  const files = await hdf5Files(root);
  const episodes: RecordedEpisode[] = [];
  let total = 0;
  let source = '';
  let fps: number | null = null;
  let layout: 'robomimic' | 'aloha' | 'droid' = 'aloha';
  const broken: string[] = [];
  for (const file of files) {
    if (Date.now() - started > budgetMs) break;
    /** A file HDF5 cannot open (cut short, still being written) is named and skipped, not fatal. */
    let handle: H5Group & { close(): void };
    try {
      handle = new library.File(file, 'r') as unknown as H5Group & { close(): void };
      handle.keys();
    } catch {
      broken.push(path.basename(file));
      continue;
    }
    try {
      const data = child(handle, 'data');
      const demos = isGroup(data) ? data.keys().filter((key) => /^demo_?\d+$/.test(key)).sort((a, b) => Number(a.replace(/\D/g, '')) - Number(b.replace(/\D/g, ''))) : [];
      if (demos.length > 0) {
        layout = 'robomimic';
        fps ??= attributeRate(data, handle);
        total += demos.length;
        for (const demo of demos) {
          if (Date.now() - started > budgetMs) break;
          const read = episodeFrom((data as H5Group).get(demo) as H5Group, `${path.basename(file)}#${demo}`, fps ?? 20);
          if (read !== null) {
            episodes.push(read.episode);
            source ||= read.source;
          }
        }
      } else {
        if (child(handle, 'observation') !== null) layout = 'droid';
        fps ??= attributeRate(handle);
        total += 1;
        const read = episodeFrom(handle, path.basename(file).replace(/\.(hdf5|h5)$/i, ''), fps ?? (layout === 'droid' ? 15 : 50));
        if (read !== null) {
          episodes.push(read.episode);
          source ||= read.source;
        }
      }
    } finally {
      handle.close();
    }
  }
  const usual = { robomimic: 20, aloha: 50, droid: 15 }[layout];
  const rate = fps ?? usual;
  /** Timestamps were laid at the rate known when each episode was read; lay them again at the final one. */
  const timed = episodes.map((episode) => ({ ...episode, timestamps: episode.timestamps.map((_, i) => i / rate) }));
  return {
    kind: 'hdf5',
    root,
    episodes: timed,
    total,
    fps: rate,
    source: `${source || 'no action or state found'}${broken.length > 0 ? `; ${String(broken.length)} file${broken.length === 1 ? '' : 's'} could not be opened (${broken.slice(0, 3).join(', ')}${broken.length > 3 ? ', …' : ''})` : ''}`,
    assumedFps: fps === null ? `The files carry no frame rate, so ${layout === 'robomimic' ? "robomimic's" : layout === 'droid' ? "DROID's" : "ALOHA's"} usual ${String(usual)} Hz was assumed.` : null,
  };
}

export async function hdf5Quality(root: string, budgetMs = 20_000): Promise<DatasetQuality> {
  return recordingQuality(await readHdf5Dataset(root, budgetMs));
}

export async function hdf5DatasetIndex(root: string): Promise<DatasetIndex> {
  return recordingIndex(await readHdf5Dataset(root, 60_000));
}

// Camera frames (K31) ------------------------------------------------------------------------------

/** Image datasets in an episode: uint8, (frames, height, width, 3 or 1) under obs/observations. */
function cameraDatasets(group: H5Group): { name: string; data: H5Dataset & { slice(ranges: number[][]): unknown } }[] {
  const found: { name: string; data: H5Dataset & { slice(ranges: number[][]): unknown } }[] = [];
  const walk = (node: H5Group, prefix: string, depth: number): void => {
    for (const key of node.keys()) {
      const value = node.get(key);
      const name = prefix === '' ? key : `${prefix}/${key}`;
      const shape = isDataset(value) ? (value.shape ?? []) : [];
      if (isDataset(value) && shape.length === 4 && (shape[3] === 3 || shape[3] === 1) && /u?int8|<B|\|u1|B$/.test(String((value as { dtype?: unknown }).dtype ?? ''))) {
        found.push({ name, data: value as H5Dataset & { slice(ranges: number[][]): unknown } });
      } else if (isGroup(value) && depth < 3) walk(value, name, depth + 1);
    }
  };
  for (const root of ['obs', 'observations', 'observation']) {
    const node = child(group, root);
    if (isGroup(node)) walk(node, root, 0);
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

/** Episode i's group, in the order readHdf5Dataset lists episodes, opened for `use`. */
async function withEpisode<T>(root: string, episode: number, use: (group: H5Group, fps: number) => T): Promise<T | null> {
  const library = await h5();
  let index = 0;
  /** Counted exactly as readHdf5Dataset counts: only groups with joint data, only files that open. */
  const counts = (group: H5Group): boolean => actionOf(group) !== null || stateOf(group, null) !== null;
  for (const file of await hdf5Files(root)) {
    let handle: H5Group & { close(): void };
    try {
      handle = new library.File(file, 'r') as unknown as H5Group & { close(): void };
      handle.keys();
    } catch {
      continue;
    }
    try {
      const data = child(handle, 'data');
      const demos = isGroup(data) ? data.keys().filter((key) => /^demo_?\d+$/.test(key)).sort((a, b) => Number(a.replace(/\D/g, '')) - Number(b.replace(/\D/g, ''))) : [];
      if (demos.length > 0) {
        for (const demo of demos) {
          const group = (data as H5Group).get(demo) as H5Group;
          if (!counts(group)) continue;
          /** The layout's usual rate when the file declares none, as readHdf5Dataset assumes. */
          if (index === episode) return use(group, attributeRate(data, handle) ?? 20);
          index += 1;
        }
      } else if (counts(handle)) {
        if (episode === index) return use(handle, attributeRate(handle) ?? (child(handle, 'observation') !== null ? 15 : 50));
        index += 1;
      }
    } finally {
      handle.close();
    }
  }
  return null;
}

/** The camera frame at `seconds` into an HDF5 episode, encoded as PNG; null without an image dataset. */
export async function hdf5FrameAt(root: string, episode: number, seconds: number, camera?: string): Promise<{ topic: string; cameras: string[]; png: Uint8Array; at: number } | null> {
  const { encodePng } = await import('./png.ts');
  return withEpisode(root, episode, (group, fps) => {
    const cameras = cameraDatasets(group);
    const chosen = cameras.find((one) => one.name === camera) ?? cameras[0];
    if (chosen === undefined) return null;
    const [frames, height, width, channels] = chosen.data.shape as [number, number, number, number];
    const row = Math.max(0, Math.min(frames - 1, Math.round(seconds * fps)));
    const pixels = chosen.data.slice([[row, row + 1]]) as Uint8Array;
    return { topic: chosen.name, cameras: cameras.map((one) => one.name), png: encodePng(width, height, channels as 1 | 3, new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength)), at: row / fps };
  });
}
