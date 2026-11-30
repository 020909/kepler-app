/**
 * Opening a collected checkpoint, which is the only test of a collection that matters.
 *
 * The manifest proves what arrived; this proves the thing that arrived is loadable. It reads the
 * artefact record first and refuses a folder whose record says `partial`, because half a checkpoint
 * that loads is worse than no checkpoint at all: a loader pointed at one would score a policy that
 * never finished training and nothing downstream would know.
 *
 * The layout is LeRobot's own — `checkpoint-<step>/model.safetensors`, `train_config.json`,
 * `config.json` — and `checkpoints/<step>/` is accepted beside it because the local trainer in this
 * build writes that shape. Both are the same three files under a different folder name, so the
 * loader finds the newest step either way and the parameter count comes from the safetensors header
 * without loading the weights.
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  ARTEFACT_RECORD,
  LEROBOT_CONFIG,
  LEROBOT_TRAIN_CONFIG,
  LEROBOT_WEIGHTS,
  artefactSentence,
  readCollectedRecord,
  type CollectedArtefact,
} from '../../shared/artefact.ts';
import { parameterCount } from '../shelf/index.ts';

export interface OpenedCheckpoint {
  readonly step: number;
  readonly folder: string;
  readonly weights: string;
  /** The parameter count from the safetensors header, without loading a byte of weights. */
  readonly parameters: number | null;
  readonly trainConfig: Record<string, unknown> | null;
  readonly config: Record<string, unknown> | null;
  readonly bytes: number;
}

export type CheckpointReading =
  | { readonly ok: true; readonly checkpoint: OpenedCheckpoint }
  | { readonly ok: false; readonly reason: string };

/** `checkpoint-050000` and `checkpoints/050000` are the two names LeRobot's own writers use. */
function stepOf(name: string): number | null {
  const match = /^checkpoint-(\d+)$/.exec(name);
  return match === null ? null : Number(match[1]);
}

async function readJson(file: string): Promise<Record<string, unknown> | null> {
  const text = await readFile(file, 'utf8').catch(() => null);
  if (text === null) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The artefact record a folder holds, which decides whether anything here may be opened. */
export async function readCollected(folder: string): Promise<CollectedArtefact | null> {
  const text = await readFile(path.join(folder, ARTEFACT_RECORD), 'utf8').catch(() => null);
  return text === null ? null : readCollectedRecord(text);
}

/**
 * The checkpoint a collected folder holds, or the sentence saying why it cannot be opened.
 *
 * A folder with no record is refused rather than scanned: a set of files that happen to be there is
 * exactly the state this path exists to rule out, and opening one would make the manifest decorative.
 */
export async function openCheckpoint(folder: string): Promise<CheckpointReading> {
  const collected = await readCollected(folder);
  if (collected === null) {
    return {
      ok: false,
      reason: `${folder} holds no ${ARTEFACT_RECORD}, so nothing here can be shown to be one whole artefact`,
    };
  }
  if (collected.state !== 'complete') {
    return { ok: false, reason: `this checkpoint cannot be opened: ${artefactSentence(collected)}` };
  }

  const names = await readdir(folder).catch(() => [] as string[]);
  const direct = names
    .map((name) => ({ name, step: stepOf(name) }))
    .filter((entry): entry is { name: string; step: number } => entry.step !== null);
  if (direct.length === 0) {
    const nested = names.includes('checkpoints') ? await readdir(path.join(folder, 'checkpoints')).catch(() => [] as string[]) : [];
    for (const name of nested) {
      if (/^\d+$/.test(name)) direct.push({ name, step: Number(name) });
    }
  }
  if (direct.length === 0) {
    return { ok: false, reason: `${folder} holds no checkpoint-<step> folder, so there is nothing for a policy to load` };
  }
  const newest = direct.reduce((best, entry) => (entry.step > best.step ? entry : best));
  const at = names.includes(newest.name) ? path.join(folder, newest.name) : path.join(folder, 'checkpoints', newest.name);
  const weights = path.join(at, LEROBOT_WEIGHTS);
  const info = await stat(weights).catch(() => null);
  if (info === null) {
    return { ok: false, reason: `${at} holds no ${LEROBOT_WEIGHTS}, so there are no weights to load` };
  }
  const trainConfig = await readJson(path.join(at, LEROBOT_TRAIN_CONFIG));
  const config = await readJson(path.join(at, LEROBOT_CONFIG));
  return {
    ok: true,
    checkpoint: {
      step: newest.step,
      folder: at,
      weights,
      parameters: await parameterCount(weights),
      trainConfig,
      config,
      bytes: info.size,
    },
  };
}
