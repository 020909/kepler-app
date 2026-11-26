// @vitest-environment node
/**
 * Filing a claim from a folder, which is the only way the window could ever do it.
 *
 * The writer was strict and unreached: seven pins, or no document and an incomplete row. These
 * tests are about the way in — that the pins come from the folder's own files, that a folder which
 * cannot prove one gets an incomplete claim naming it rather than a claim that looks finished, and
 * that the number is the evaluation's own successes over trials and not the percent the fossil
 * index prints.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fileClaim } from '../src/main/claim/file.ts';
import { readClaimLedger } from '../src/main/claim/index.ts';
import { claimFilingSentence } from '../src/shared/claim.ts';

let workspace: string;
let root: string;

function evaluation(rollouts: number, successes: number, stated: number | null): string {
  const perEpisode = Array.from({ length: rollouts }, (_, index) => ({
    episode_ix: index,
    sum_reward: index < successes ? 1 : 0,
    max_reward: 1,
    success: index < successes,
    seed: 1000 + index,
  }));
  return JSON.stringify({
    per_episode: perEpisode,
    aggregated: {
      pc_success: Number(((successes / rollouts) * 100).toFixed(1)),
      eval_s: 12.5,
      ...(stated === null ? {} : { stated_success: stated }),
    },
    video_paths: [],
  });
}

async function job(
  kind: 'train' | 'eval',
  date: string,
  time: string,
  file: string,
  contents: string,
): Promise<void> {
  const directory = path.join(root, 'outputs', kind, date, `${time}_pusht_1`);
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, file), contents);
}

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-claim-file-'));
  root = path.join(workspace, 'lab');
  await mkdir(root, { recursive: true });
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('filing the claim a folder can prove', () => {
  it('reads the pins from the folder and records an incomplete claim naming the ones it cannot prove', async () => {
    await job(
      'train',
      '2025-01-20',
      '13-04-11',
      'train_config.json',
      JSON.stringify({ policy: { type: 'diffusion' }, dataset: { repo_id: 'lerobot/pusht' } }),
    );
    await job('eval', '2025-01-21', '09-12-03', 'eval_info.json', evaluation(50, 37, null));

    const written = await fileClaim({ request: { root } });

    // The evidence and the policy are in the folder, so those two pins hold.
    expect(written.claim.pins.map((pin) => pin.name)).toEqual(expect.arrayContaining(['policy', 'evidence']));
    // The folder names no reference set, no weights, no design and no rig, and the claim says so.
    expect(written.refused).toBe(true);
    expect(written.claim.incompleteReason).toMatch(/this claim is missing \d+ pins/);
    expect(written.claim.missing).toEqual(expect.arrayContaining(['checkpoint', 'reference-set', 'design', 'rig']));
    // An incomplete claim writes no document, and the ledger still holds the row.
    expect(written.path).toBeNull();
    const ledger = await readClaimLedger(path.join(root, '.kepler'));
    expect(ledger).toHaveLength(1);
    expect(ledger[0]?.status).toBe('incomplete');
  });

  it('states the number as a proportion over the evaluation\u2019s own trials', async () => {
    await job('eval', '2025-01-21', '09-12-03', 'eval_info.json', evaluation(50, 37, null));
    const written = await fileClaim({ request: { root } });
    const number = written.claim.number;
    expect(number?.successes).toBe(37);
    expect(number?.trials).toBe(50);
    expect(number?.rate).toBeCloseTo(0.74, 6);
    expect(number?.low).toBeLessThan(number?.rate ?? 0);
    expect(number?.high).toBeGreaterThan(number?.rate ?? 1);
    // The index prints 74, and a claim carrying 74 would read as a 7,400% success rate.
    expect(number?.rate).toBeLessThan(1);
  });

  it('records what the lab\u2019s file claimed beside what this build computed', async () => {
    await job('eval', '2025-01-21', '09-12-03', 'eval_info.json', evaluation(50, 37, 74));
    const written = await fileClaim({ request: { root } });
    expect(written.claim.number?.reported).toBeCloseTo(0.74, 6);
    expect(written.claim.number?.recomputed).toBeCloseTo(0.74, 6);
    expect(written.claim.number?.agrees).toBe(true);
  });

  it('refuses a folder with no evaluation, because there is no number to claim', async () => {
    await job('train', '2025-01-20', '13-04-11', 'train_config.json', JSON.stringify({ steps: 20_000 }));
    await expect(fileClaim({ request: { root } })).rejects.toThrow(/no evaluation, so there is no number to claim/);
  });

  it('says where a written claim landed, or which pins are missing', async () => {
    await job('eval', '2025-01-21', '09-12-03', 'eval_info.json', evaluation(50, 37, null));
    const written = await fileClaim({ request: { root } });
    const sentence = claimFilingSentence(written);
    expect(sentence).toMatch(/no claim was written, and the ledger records why: this claim is missing/);

    const complete = claimFilingSentence({
      ...written,
      refused: false,
      path: path.join(root, '.kepler', 'written.json'),
      claim: { ...written.claim, status: 'complete', missing: [], pins: Array.from({ length: 7 }, (_, index) => ({ name: 'policy', value: `${index}`, why: '' })) as never },
    });
    expect(complete).toContain('7 of 7 pins');
    expect(complete).toContain('74.0% over 50 trials');
  });
});
