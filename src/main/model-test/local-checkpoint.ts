/**
 * A LeRobot checkpoint on this machine, read the way the Hub's is (K31).
 *
 * A training run writes `checkpoints/<step>/pretrained_model/` with `config.json` and
 * `model.safetensors`. Kepler reads the config for the same compatibility check a Hub model gets,
 * and pins the checkpoint by the sha256 of its config and weights: the content-addressed stand-in
 * for a Hub commit, so a result names exactly the bytes that were tested.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { isLocalCheckpoint, type ModelInspection } from '../../shared/model-test.ts';
import { policyFeaturesFrom } from '../hub/client.ts';

/** The folder lerobot-eval loads: the path itself, or its `pretrained_model/` child. */
export async function checkpointFolder(given: string): Promise<string> {
  if (!isLocalCheckpoint(given)) throw new Error(`"${given}" is not a checkpoint folder on this machine`);
  const nested = path.join(given, 'pretrained_model');
  const inner = await stat(path.join(nested, 'config.json')).catch(() => null);
  if (inner?.isFile() === true) return nested;
  const direct = await stat(path.join(given, 'config.json')).catch(() => null);
  if (direct?.isFile() === true) return given;
  throw new Error(`${given} has no config.json (nor pretrained_model/config.json), so it is not a LeRobot checkpoint`);
}

async function hashInto(hash: ReturnType<typeof createHash>, file: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve());
    stream.on('error', reject);
  });
}

export async function inspectLocalCheckpoint(given: string): Promise<ModelInspection> {
  const folder = await checkpointFolder(given);
  const names = (await readdir(folder)).sort();
  const weights = names.filter((name) => name.endsWith('.safetensors'));
  const hash = createHash('sha256');
  let weightBytes = 0;
  for (const name of ['config.json', ...weights]) {
    hash.update(`${name}\n`);
    await hashInto(hash, path.join(folder, name));
    if (name !== 'config.json') weightBytes += (await stat(path.join(folder, name))).size;
  }
  const base = { id: given, revision: `sha256:${hash.digest('hex')}`, gated: false, private: true, licence: null, downloads: 0, weightBytes };
  let parsed: Record<string, unknown>;
  try {
    parsed = (JSON.parse(await readFile(path.join(folder, 'config.json'), 'utf8')) ?? {}) as Record<string, unknown>;
  } catch {
    return { ...base, policyType: null, inputs: [], outputs: [], configProblem: 'its config.json is not JSON' };
  }
  if (weights.length === 0) return { ...base, policyType: null, inputs: [], outputs: [], configProblem: 'it has no .safetensors weights' };
  return {
    ...base,
    policyType: typeof parsed['type'] === 'string' ? parsed['type'] : null,
    inputs: policyFeaturesFrom(parsed['input_features']),
    outputs: policyFeaturesFrom(parsed['output_features']),
    configProblem: null,
  };
}
