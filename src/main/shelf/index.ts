/**
 * Reading the shelf off disk (spec 2.10).
 *
 * A run's folder holds `checkpoints/<step>/` with `model.safetensors` in it, sometimes `optimizer.pt`
 * and `training_state.pt` beside the weights, and `train_config.json` at the attempt's root. The
 * `last` entry is a symlink and is reported as what it points at rather than as a second checkpoint,
 * because counting it twice is how a shelf reports a disk twice as full as it is.
 *
 * The parameter count is read from the safetensors header — eight bytes of little-endian length then
 * that many bytes of JSON — so a shelf of thirty checkpoints costs thirty header reads rather than
 * thirty loads of a model.
 */
import { open, readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { ShelfCell, ShelfReport } from '../../shared/shelf.ts';
import { hashBytes } from '../hashing/blake3.ts';

const WEIGHTS = 'model.safetensors';
const OPTIMIZER = 'optimizer.pt';
const TRAINING_STATE = 'training_state.pt';
const CONFIG = 'train_config.json';

/**
 * The parameters a safetensors file declares, from its header alone.
 *
 * The header is a JSON object of tensor names to `{ dtype, shape, data_offsets }`; the count is the
 * product of every shape. A file that is not safetensors, or whose header does not parse, answers
 * null rather than a guess.
 */
export async function parameterCount(file: string): Promise<number | null> {
  const handle = await open(file, 'r').catch(() => null);
  if (handle === null) return null;
  try {
    const size = (await handle.stat()).size;
    const prefix = Buffer.alloc(8);
    if ((await handle.read(prefix, 0, 8, 0)).bytesRead < 8) return null;
    const length = Number(prefix.readBigUInt64LE(0));
    if (!Number.isFinite(length) || length <= 0 || length > size - 8) return null;
    const headerBytes = Buffer.alloc(length);
    if ((await handle.read(headerBytes, 0, length, 8)).bytesRead < length) return null;
    const header = JSON.parse(headerBytes.toString('utf8')) as Record<string, unknown>;
    let total = 0;
    for (const [name, value] of Object.entries(header)) {
      if (name === '__metadata__') continue;
      const shape = (value as { shape?: unknown }).shape;
      if (!Array.isArray(shape)) continue;
      total += shape.reduce<number>((product, size) => product * Number(size ?? 1), 1);
    }
    return total;
  } catch {
    return null;
  } finally {
    await handle.close();
  }
}

/** A metric the run wrote beside a step, or null when it wrote none. */
async function metricAt(dir: string): Promise<number | null> {
  const file = path.join(dir, 'metrics.json');
  const text = await readFile(file, 'utf8').catch(() => null);
  if (text === null) return null;
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    for (const key of ['coverage', 'metric', 'success_rate']) {
      const value = parsed[key];
      if (typeof value === 'number' && Number.isFinite(value)) return value;
    }
    return null;
  } catch {
    return null;
  }
}

/** The probe marks a step recorded, when it recorded any. */
async function marksAt(dir: string): Promise<readonly string[]> {
  const text = await readFile(path.join(dir, 'marks.txt'), 'utf8').catch(() => null);
  if (text === null) return [];
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

async function configHashOf(attemptRoot: string): Promise<string | null> {
  const text = await readFile(path.join(attemptRoot, CONFIG), 'utf8').catch(() => null);
  if (text === null) return null;
  return hashBytes(Buffer.from(text, 'utf8')).catch(() => null);
}

/**
 * Reads the shelf under an attempt's folder.
 *
 * A folder with no `checkpoints/` is an absence with the sentence, not an empty shelf: "the run
 * wrote no checkpoints" and "there is no run here" are different facts and a person acts on them
 * differently.
 */
export async function readShelf(attemptRoot: string, options: { readonly budgetBytes?: number } = {}): Promise<ShelfReport> {
  const started = Date.now();
  const root = path.join(attemptRoot, 'checkpoints');
  const entries = await readdir(root).catch(() => null);
  if (entries === null) {
    const exists = (await stat(attemptRoot).catch(() => null)) !== null;
    return {
      root,
      cells: [],
      bytes: 0,
      budgetBytes: options.budgetBytes ?? null,
      elapsedMs: Date.now() - started,
      absence: exists
        ? `${attemptRoot} holds no checkpoints folder, so this run wrote none`
        : `${attemptRoot} is not there, so there is no shelf to read`,
    };
  }

  const configHash = await configHashOf(attemptRoot);
  const cells: ShelfCell[] = [];
  /**
   * `last` is a symlink to a step, so it is skipped rather than counted: reporting it would show a
   * disk twice as full as it is. The cell it points at is still listed, under its own name.
   */
  for (const name of entries.sort()) {
    if (name === 'last') continue;
    const dir = path.join(root, name);
    const info = await stat(dir).catch(() => null);
    if (info === null) continue;
    const isFile = info.isFile();
    const weights = isFile ? null : await stat(path.join(dir, WEIGHTS)).catch(() => null);
    const optimizer = isFile ? null : await stat(path.join(dir, OPTIMIZER)).catch(() => null);
    const trainer = isFile ? null : await stat(path.join(dir, TRAINING_STATE)).catch(() => null);
    const bytes = isFile ? info.size : (weights?.size ?? 0) + (optimizer?.size ?? 0) + (trainer?.size ?? 0);
    const step = /^(\d+)$/.exec(name);
    const kind: ShelfCell['kind'] = isFile
      ? path.extname(name) === '.json'
        ? 'record'
        : 'empty'
      : weights !== null && optimizer !== null && trainer !== null
        ? 'resume'
        : weights !== null
          ? 'weights-only'
          : 'empty';
    cells.push({
      step: step === null ? null : Number(step[1]),
      name,
      path: dir,
      bytes,
      writtenAt: new Date(info.mtimeMs).toISOString(),
      kind,
      parameters: isFile || weights === null ? null : await parameterCount(path.join(dir, WEIGHTS)),
      metric: isFile ? null : await metricAt(dir),
      marks: isFile ? [] : await marksAt(dir),
      configHash: isFile ? null : configHash,
    });
  }

  return {
    root,
    cells,
    bytes: cells.reduce((total, cell) => total + cell.bytes, 0),
    budgetBytes: options.budgetBytes ?? null,
    elapsedMs: Date.now() - started,
    absence: cells.length === 0 ? `${root} is there and holds no checkpoint` : null,
  };
}
