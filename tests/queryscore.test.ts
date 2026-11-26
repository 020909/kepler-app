// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { scoreQuery, scoreLine } from '../src/main/query/index.ts';
import type { Measurement } from '../src/shared/query.ts';
import type { QueryDraft } from '../src/shared/query.ts';

let root = '';
let evaluation = '';

const LENGTH: QueryDraft = { column: 'episode_length', comparator: '>', value: '200' };

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'kepler-queryscore-'));
  evaluation = 'eval_info.json';
  await writeFile(
    path.join(root, evaluation),
    JSON.stringify({
      per_episode: [
        { episode_ix: 0, seed: 1, success: false, sum_reward: 0, max_reward: 1 },
        { episode_ix: 1, seed: 2, success: true, sum_reward: 1, max_reward: 1 },
        { episode_ix: 2, seed: 3, success: false, sum_reward: 0, max_reward: 1 },
      ],
    }),
    'utf8',
  );
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const measured =
  (values: readonly (number | null)[]) =>
  async (): Promise<readonly Measurement[]> =>
    values.map((value, episode) => ({ episode, value }));

describe('scoring a query', () => {
  it('marks each episode against the threshold and reads its outcome from the evaluation', async () => {
    const score = await scoreQuery({ root, evaluation, draft: LENGTH }, measured([300, 150, 250]));
    expect(score.rows).toEqual([
      { episode: 0, matched: true, failed: true },
      { episode: 1, matched: false, failed: false },
      { episode: 2, matched: true, failed: true },
    ]);
    expect(score.episodes).toBe(3);
    expect(score.measured).toBe(3);
    expect(score.unmeasured).toBe(0);
  });

  it('counts an unmeasured episode as unknown in both halves', async () => {
    const score = await scoreQuery({ root, evaluation, draft: LENGTH }, measured([300, null, 250]));
    expect(score.rows[1]).toEqual({ episode: 1, matched: null, failed: false });
    expect(score.measured).toBe(2);
    expect(score.unmeasured).toBe(1);
    expect(scoreLine(score, LENGTH)).toBe(
      '2 of 3 episodes measured episode_length · 2 inside the filter · 1 unmeasured, and counted as unknown rather than as outside the filter',
    );
  });

  it('refuses a draft with no number instead of scoring everything as outside the filter', async () => {
    await expect(
      scoreQuery({ root, evaluation, draft: { ...LENGTH, value: '' } }, measured([300])),
    ).rejects.toThrow('is not a threshold');
  });

  it('refuses when the evaluation names no outcomes, rather than reporting no failures', async () => {
    await writeFile(path.join(root, 'other.json'), JSON.stringify({ aggregated: {} }), 'utf8');
    await expect(
      scoreQuery({ root, evaluation: 'other.json', draft: LENGTH }, measured([300, 150, 250])),
    ).rejects.toThrow('holds no per_episode list');
  });

  it('reads the evaluation relative to the dataset root as well as by absolute path', async () => {
    const score = await scoreQuery({ root, evaluation: path.join(root, evaluation), draft: LENGTH }, measured([300, 150]));
    expect(score.rows).toHaveLength(2);
    expect(score.outcomes.refusal).toBeNull();
  });
});
