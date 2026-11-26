// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { outcomesSentence, readRolloutOutcomes } from '../src/main/fossil/rollouts.ts';

let root = '';

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'kepler-rollouts-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function writeEval(value: unknown): Promise<string> {
  const file = 'eval_info.json';
  await writeFile(path.join(root, file), JSON.stringify(value), 'utf8');
  return file;
}

describe('reading an evaluation’s per-episode outcomes', () => {
  it('fails an episode only when every rollout on it failed', async () => {
    const file = await writeEval({
      per_episode: [
        { episode_ix: 0, seed: 1, success: false, sum_reward: 0, max_reward: 1 },
        { episode_ix: 0, seed: 2, success: true, sum_reward: 1, max_reward: 1 },
        { episode_ix: 1, seed: 3, success: false, sum_reward: 0, max_reward: 1 },
        { episode_ix: 1, seed: 4, success: false, sum_reward: 0, max_reward: 1 },
      ],
    });
    const read = await readRolloutOutcomes(root, file);
    expect(read.refusal).toBeNull();
    expect(read.rollouts).toHaveLength(4);
    expect(read.failed.get(0)).toBe(false);
    expect(read.failed.get(1)).toBe(true);
    expect(outcomesSentence(read)).toBe('4 rollouts over 2 episodes, 1 of them failed in every rollout');
  });

  it('keeps an episode whose rollouts recorded no outcome unknown, not failed', async () => {
    const file = await writeEval({
      per_episode: [
        { episode_ix: 0, seed: 1, sum_reward: 0, max_reward: 1 },
        { episode_ix: 1, seed: 2, success: false, sum_reward: 0, max_reward: 1 },
      ],
    });
    const read = await readRolloutOutcomes(root, file);
    expect(read.failed.get(0)).toBeNull();
    expect(read.failed.get(1)).toBe(true);
    expect([...read.failed.values()].filter((one) => one === true)).toHaveLength(1);
  });

  it('reads the index spelled the older way, because copied evaluations keep it', async () => {
    const file = await writeEval({ per_episode: [{ episode_index: 7, seed: 1, success: false }] });
    const read = await readRolloutOutcomes(root, file);
    expect(read.failed.get(7)).toBe(true);
  });

  it('refuses in words when the file is not there', async () => {
    const read = await readRolloutOutcomes(root, 'missing.json');
    expect(read.failed.size).toBe(0);
    expect(read.refusal).toContain('there is no evaluation at');
  });

  it('refuses in words when there is no per_episode list', async () => {
    const file = await writeEval({ aggregated: { success_rate: 0.5 } });
    const read = await readRolloutOutcomes(root, file);
    expect(read.refusal).toContain('holds no per_episode list');
    expect(outcomesSentence(read)).toBe(read.refusal);
  });
});
