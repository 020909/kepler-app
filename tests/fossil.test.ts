// @vitest-environment node
import { access, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ingestFossils } from '../src/main/fossil/index.ts';

const PUBLISHED = path.join(
  process.env['HOME'] ?? '',
  '.capy/work/kepler-fossils/diffusion_pusht/eval_info.json',
);
const hasPublished = await access(PUBLISHED).then(
  () => true,
  () => false,
);

function evaluation(rollouts: number, startSeed: number, successes: number): string {
  const perEpisode = Array.from({ length: rollouts }, (_, index) => ({
    episode_ix: index,
    sum_reward: index + 1,
    max_reward: 1,
    success: index < successes,
    seed: startSeed + index,
  }));
  return JSON.stringify({
    per_episode: perEpisode,
    aggregated: { pc_success: Number(((successes / rollouts) * 100).toFixed(1)), eval_s: 12.5 },
    video_paths: [],
  });
}

function trainConfig(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    dataset: { repo_id: 'lerobot/pusht', revision: 'v3.0' },
    policy: { type: 'diffusion' },
    batch_size: 64,
    steps: 20_000,
    seed: 1000,
    resume: false,
    output_dir: 'outputs/train',
    eval: { freq: 5_000 },
    ...overrides,
  });
}

let workspace: string;
let root: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-fossil-'));
  root = path.join(workspace, 'lab');
  await mkdir(root, { recursive: true });
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

async function writeJob(
  kind: 'train' | 'eval',
  date: string,
  time: string,
  job: string,
  file: string,
  contents: string,
): Promise<string> {
  const directory = path.join(root, 'outputs', kind, date, `${time}_${job}`);
  await mkdir(directory, { recursive: true });
  const target = path.join(directory, file);
  await writeFile(target, contents);
  return target;
}

describe('the checkpoint an evaluation scored', () => {
  it('is null and stays null, because a LeRobot evaluation records no weights', async () => {
    await writeJob('train', '2025-01-20', '13-04-11', 'pusht_1', 'train_config.json', trainConfig());
    await writeJob('eval', '2025-01-21', '09-12-03', 'pusht_1', 'eval_info.json', evaluation(20, 1000, 12));
    const result = await ingestFossils({ root, indexFile: path.join(workspace, 'index.db') });
    expect(result.evaluations[0]?.checkpointId).toBeNull();
  });
});

describe('a lab with no history', () => {
  it('ingests an empty folder as a folder with no history rather than failing', async () => {
    const result = await ingestFossils({ root, indexFile: path.join(workspace, 'index.db') });
    expect(result.totals.attempts).toBe(0);
    expect(result.files).toHaveLength(0);
    expect(result.notes[0]?.message).toMatch(/no history/);
  });

  it('ingests a folder that does not exist at all', async () => {
    const result = await ingestFossils({
      root: path.join(workspace, 'nowhere'),
      indexFile: path.join(workspace, 'index.db'),
    });
    expect(result.totals.attempts).toBe(0);
  });
});

describe('a lab with a history', () => {
  it('reads the iteration in the order the directory names state', async () => {
    await writeJob('train', '2025-01-20', '13-04-11', 'pusht_1', 'train_config.json', trainConfig());
    await writeJob('eval', '2025-01-21', '09-12-03', 'pusht_1', 'eval_info.json', evaluation(50, 1000, 37));
    const result = await ingestFossils({ root, indexFile: path.join(workspace, 'index.db') });

    expect(result.totals).toEqual({ attempts: 2, evaluations: 1, rollouts: 50 });
    expect(result.attempts.map((attempt) => attempt.stamp)).toEqual([
      '2025-01-20/13-04-11',
      '2025-01-21/09-12-03',
    ]);
    expect(result.attempts[0]?.config).toMatchObject({
      datasetRepo: 'lerobot/pusht',
      policyType: 'diffusion',
      batchSize: 64,
      steps: 20_000,
    });
    expect(result.evaluations[0]).toMatchObject({
      rollouts: 50,
      successes: 37,
      rate: 74,
      seedMin: 1000,
      seedMax: 1049,
      seedsContiguous: true,
      checkpointId: null,
    });
  });

  it('records every file it read with its hash and its size', async () => {
    const file = await writeJob('eval', '2025-01-21', '09-12-03', 'pusht_1', 'eval_info.json', evaluation(10, 1000, 6));
    const first = await ingestFossils({ root, indexFile: path.join(workspace, 'index.db') });
    expect(first.files[0]).toMatchObject({ path: 'outputs/eval/2025-01-21/09-12-03_pusht_1/eval_info.json', status: 'read' });
    expect(first.files[0]?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(first.files[0]?.size).toBeGreaterThan(0);

    await writeFile(file, evaluation(10, 1000, 7));
    const second = await ingestFossils({ root, indexFile: path.join(workspace, 'index.db') });
    expect(second.files[0]?.hash).not.toBe(first.files[0]?.hash);
  });

  it('writes the rollouts into the index, not just the totals', async () => {
    await writeJob('eval', '2025-01-21', '09-12-03', 'pusht_1', 'eval_info.json', evaluation(20, 1000, 13));
    const indexFile = path.join(workspace, 'index.db');
    await ingestFossils({ root, indexFile });

    const db = new Database(indexFile, { readonly: true });
    try {
      const rows = db.prepare('SELECT COUNT(*) AS count FROM rollout').get() as { count: number };
      const seeds = db.prepare('SELECT MIN(seed) AS low, MAX(seed) AS high FROM rollout').get() as {
        low: number;
        high: number;
      };
      expect(rows.count).toBe(20);
      expect([seeds.low, seeds.high]).toEqual([1000, 1019]);
    } finally {
      db.close();
    }
  });
});

describe('the three things that happen in real labs', () => {
  it('reads a file caught half written as partial and carries on', async () => {
    const truncated = evaluation(50, 1000, 30).slice(0, 120);
    await writeJob('eval', '2025-01-21', '09-12-03', 'pusht_1', 'eval_info.json', truncated);
    await writeJob('train', '2025-01-20', '13-04-11', 'pusht_1', 'train_config.json', trainConfig());

    const result = await ingestFossils({ root, indexFile: path.join(workspace, 'index.db') });
    expect(result.files.find((file) => file.kind === 'eval')?.status).toBe('partial');
    expect(result.evaluations).toHaveLength(0);
    expect(result.attempts).toHaveLength(1);
    expect(result.notes.some((note) => note.severity === 'warn' && /being written/.test(note.message))).toBe(true);
  });

  it('reads an empty file as a write that did not finish', async () => {
    await writeJob('eval', '2025-01-21', '09-12-03', 'pusht_1', 'eval_info.json', '');
    const result = await ingestFossils({ root, indexFile: path.join(workspace, 'index.db') });
    expect(result.files[0]?.status).toBe('unreadable');
    expect(result.notes.some((note) => /did not finish/.test(note.message))).toBe(true);
  });

  it('flags a clock that moved backwards instead of reordering silently', async () => {
    const earlier = await writeJob('train', '2025-01-20', '13-04-11', 'a', 'train_config.json', trainConfig());
    const later = await writeJob('train', '2025-01-21', '09-12-03', 'b', 'train_config.json', trainConfig({ seed: 1001 }));
    // The file named later was written first: the clock moved backwards.
    await utimes(later, new Date('2025-01-20T10:00:00Z'), new Date('2025-01-20T10:00:00Z'));
    await utimes(earlier, new Date('2025-01-22T10:00:00Z'), new Date('2025-01-22T10:00:00Z'));

    const result = await ingestFossils({ root, indexFile: path.join(workspace, 'index.db') });
    expect(result.attempts.map((attempt) => attempt.job)).toEqual(['a', 'b']);
    const flagged = result.notes.filter((note) => /clock moved backwards/.test(note.message));
    expect(flagged).toHaveLength(1);
    expect(flagged[0]?.severity).toBe('warn');

    const db = new Database(path.join(workspace, 'index.db'), { readonly: true });
    try {
      const rows = db.prepare('SELECT COUNT(*) AS count FROM attempt WHERE clock_disorder = 1').get() as {
        count: number;
      };
      expect(rows.count).toBe(2);
    } finally {
      db.close();
    }
  });

  it('says when a file states a rate its own rollouts do not support', async () => {
    const lying = JSON.stringify({
      per_episode: Array.from({ length: 4 }, (_, index) => ({
        episode_ix: index,
        sum_reward: 1,
        max_reward: 1,
        success: index === 0,
        seed: 1000 + index,
      })),
      aggregated: { pc_success: 75 },
    });
    await writeJob('eval', '2025-01-21', '09-12-03', 'pusht_1', 'eval_info.json', lying);
    const result = await ingestFossils({ root, indexFile: path.join(workspace, 'index.db') });
    expect(result.evaluations[0]?.rate).toBe(25);
    expect(result.evaluations[0]?.statedRate).toBe(75);
    expect(result.notes.some((note) => /states 75 percent/.test(note.message))).toBe(true);
  });

  it('says when the seeds are not one contiguous range', async () => {
    const scattered = JSON.stringify({
      per_episode: [1000, 1001, 1005].map((seed, index) => ({
        episode_ix: index,
        sum_reward: 1,
        max_reward: 1,
        success: true,
        seed,
      })),
    });
    await writeJob('eval', '2025-01-21', '09-12-03', 'pusht_1', 'eval_info.json', scattered);
    const result = await ingestFossils({ root, indexFile: path.join(workspace, 'index.db') });
    expect(result.evaluations[0]?.seedsContiguous).toBe(false);
    expect(result.notes.some((note) => /not one contiguous range/.test(note.message))).toBe(true);
  });
});

describe.skipIf(!hasPublished)('the published diffusion_pusht evaluation', () => {
  it('ingests as 500 rollouts over seeds 1000 to 1499 at 65.4 percent', async () => {
    const directory = path.join(root, 'outputs/eval/2025-01-21/09-12-03_diffusion_pusht');
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, 'eval_info.json'), await readFile(PUBLISHED));

    const result = await ingestFossils({ root, indexFile: path.join(workspace, 'index.db') });
    const evaluation = result.evaluations[0];
    expect(evaluation).toMatchObject({
      rollouts: 500,
      successes: 327,
      rate: 65.4,
      seedMin: 1000,
      seedMax: 1499,
      seedsContiguous: true,
    });
    expect(evaluation?.statedRate).toBe(65.4);
    expect(result.notes.filter((note) => note.severity !== 'info')).toHaveLength(0);
  });
});
