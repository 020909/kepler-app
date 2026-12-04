// @vitest-environment node
/**
 * Will this model run on this benchmark? (K31 Task 1.2)
 *
 * Driven by real Hub answers recorded on 4 Dec 2026 (`fixtures/model-test/hub`): each model's card
 * and its `config.json` at the commit the card named. The transport serves those files, so the
 * inspection is the same code path a live run takes, without a network.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createHubClient, HubUnreachable, inspectModel, type HubTransport } from '../src/main/hub/client.ts';
import { checkCompat, T4_WEIGHT_LIMIT_BYTES } from '../src/main/model-test/compat.ts';
import { benchmarkById, type Compatibility, type ModelInspection } from '../src/shared/model-test.ts';

const HUB = path.join(__dirname, '..', 'fixtures', 'model-test', 'hub');
const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

/** Serves `/api/models/lerobot/<name>` and `/lerobot/<name>/resolve/<sha>/config.json` from the fixtures. */
const recorded: HubTransport = async (request) => {
  const url = new URL(request.url);
  const card = /^\/api\/models\/lerobot\/([^/]+)$/.exec(url.pathname);
  const config = /^\/lerobot\/([^/]+)\/resolve\/([0-9a-f]{40})\/config\.json$/.exec(url.pathname);
  const name = card?.[1] ?? config?.[1];
  const file = name === undefined ? null : path.join(HUB, `${name}.${card !== null ? 'model' : 'config'}.json`);
  let text: string | null = null;
  try {
    text = file === null ? null : readFileSync(file, 'utf8');
  } catch {
    text = null;
  }
  const body = encode(text ?? '{"error":"Repository not found"}');
  return { status: text === null ? 404 : 200, headers: {}, body, bytesRead: body.byteLength };
};

const client = createHubClient({ transport: recorded });
const pusht = benchmarkById('pusht')!;
const libero = benchmarkById('libero-spatial')!;

async function inspect(name: string): Promise<ModelInspection> {
  return inspectModel(client, `lerobot/${name}`, null);
}

function refusal(result: Compatibility): string {
  if (result.ok) throw new Error(`expected a refusal, got "${result.sentence}"`);
  return result.sentence;
}

describe('reading a model off the Hub', () => {
  it("reads SmolVLA LIBERO's commit, licence, weights and features", async () => {
    const model = await inspect('smolvla_libero');
    expect(model.revision).toBe('1611e7bf8e0769ca05e39c7604fdee32a96dd82d');
    expect(model.licence).toBe('apache-2.0');
    expect(model.gated).toBe(false);
    expect(model.policyType).toBe('smolvla');
    expect(model.weightBytes).toBeGreaterThan(1e8);
    expect(model.inputs.map((feature) => feature.name).sort()).toEqual([
      'observation.images.camera1',
      'observation.images.camera2',
      'observation.state',
    ]);
    expect(model.configProblem).toBeNull();
  });

  it('names a missing model rather than failing as a network fault', async () => {
    await expect(inspect('no_such_model')).rejects.toThrow(/no model lerobot\/no_such_model/);
  });

  it('refuses an id that is not owner/name before any request is made', async () => {
    let asked = 0;
    const counting = createHubClient({
      transport: async (request) => {
        asked += 1;
        return recorded(request);
      },
    });
    await expect(inspectModel(counting, '../../etc/passwd', null)).rejects.toBeInstanceOf(HubUnreachable);
    await expect(inspectModel(counting, 'lerobot/smolvla_libero', 'main')).rejects.toThrow(/not a Hub commit/);
    expect(asked).toBe(0);
  });
});

describe('the compatibility check', () => {
  it('runs Diffusion on PushT with no renaming', async () => {
    const result = checkCompat(await inspect('diffusion_pusht'), pusht, 'kaggle');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.renameMap).toEqual({});
    expect(result.extras).toEqual(['evaluation', 'diffusion', 'pusht']);
  });

  it("matches LIBERO's cameras to SmolVLA's in order and passes the rename map", async () => {
    const result = checkCompat(await inspect('smolvla_libero'), libero, 'kaggle');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.renameMap).toEqual({
      'observation.images.image': 'observation.images.camera1',
      'observation.images.image2': 'observation.images.camera2',
    });
    expect(result.extras).toEqual(['evaluation', 'smolvla', 'libero']);
  });

  it('labels a shape-compatible pair that is not on the verified list as unverified (D4)', async () => {
    const result = checkCompat(await inspect('smolvla_libero'), libero, 'kaggle');
    expect(result.ok && result.verified).toBe(false);
    expect(result.line).toBe('Unverified setup');
    expect(result.sentence).toMatch(/can't be signed/);
  });

  it('refuses ACT from ALOHA on PushT, naming the state mismatch in one sentence', async () => {
    const sentence = refusal(checkCompat(await inspect('act_aloha_sim_transfer_cube_human'), pusht, 'kaggle'));
    expect(sentence).toBe(
      'lerobot/act_aloha_sim_transfer_cube_human expects a robot state of 14 numbers and PushT gives 2, so it was trained for a different robot.',
    );
  });

  it('refuses the SmolVLA base model on LIBERO: three cameras and a six-number state', async () => {
    expect(refusal(checkCompat(await inspect('smolvla_base'), libero, 'kaggle'))).toMatch(/state of 6 numbers and LIBERO Spatial gives 8/);
  });

  it("ignores π0.5's blank camera slot and fits it under the T4 limit", async () => {
    const model = await inspect('pi05_libero_finetuned_v044');
    expect(model.weightBytes).toBeLessThan(T4_WEIGHT_LIMIT_BYTES);
    const result = checkCompat(model, libero, 'kaggle');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.renameMap).toEqual({});
  });

  it('refuses weights a T4 cannot hold, with the size', async () => {
    const heavy = { ...(await inspect('pi05_libero_finetuned_v044')), weightBytes: 14.2e9 };
    expect(refusal(checkCompat(heavy, libero, 'kaggle'))).toMatch(/weights are 14\.2 GB, more than a free Kaggle T4/);
    expect(checkCompat(heavy, libero, 'local').ok).toBe(true);
  });

  it('refuses a gated model on Kaggle so the token never leaves this Mac, and allows it locally', async () => {
    const gated = { ...(await inspect('smolvla_libero')), gated: true };
    expect(refusal(checkCompat(gated, libero, 'kaggle'))).toMatch(/needs your Hugging Face token.*never leaves this Mac/);
    expect(checkCompat(gated, libero, 'local').ok).toBe(true);
  });

  it('refuses a policy type LeRobot 0.7.0 does not have, and a repo with no policy config', async () => {
    const renamed = { ...(await inspect('smolvla_libero')), policyType: 'smolvla_v2' };
    expect(refusal(checkCompat(renamed, libero, 'kaggle'))).toMatch(/LeRobot 0\.7\.0 has no "smolvla_v2" policy/);
    const bare = { ...(await inspect('smolvla_libero')), policyType: null, configProblem: 'it has no config.json' };
    expect(refusal(checkCompat(bare, libero, 'kaggle'))).toBe("lerobot/smolvla_libero can't be tested: it has no config.json.");
  });

  it('refuses a model that wants more cameras than the simulator has', async () => {
    const model = await inspect('smolvla_libero');
    const three = {
      ...model,
      inputs: [...model.inputs, { name: 'observation.images.camera3', kind: 'VISUAL', shape: [3, 256, 256] }],
    };
    expect(refusal(checkCompat(three, libero, 'kaggle'))).toBe('lerobot/smolvla_libero expects 3 cameras and LIBERO Spatial has 2.');
  });
});
