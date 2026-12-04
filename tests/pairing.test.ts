// @vitest-environment node
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ingestFossils } from '../src/main/fossil/index.ts';
import { pairEvaluations } from '../src/main/pairing/index.ts';
import { specVerdict } from '../src/shared/verdict-words.ts';

/**
 * `successes` is the count in the first `successes` rollouts, which makes a
 * fixture's discordant pairs readable: the candidate passes every episode the
 * baseline passes.
 */
function evaluation(rollouts: number, startSeed: number, successes: number): string {
  return evaluationWhere(rollouts, startSeed, (index) => index < successes);
}

function evaluationWhere(
  rollouts: number,
  startSeed: number,
  passes: (index: number) => boolean,
): string {
  const perEpisode = Array.from({ length: rollouts }, (_, index) => ({
    episode_ix: index,
    sum_reward: index + 1,
    max_reward: 1,
    success: passes(index),
    seed: startSeed + index,
  }));
  const successes = perEpisode.filter((episode) => episode.success).length;
  return JSON.stringify({
    per_episode: perEpisode,
    aggregated: { pc_success: Number(((successes / rollouts) * 100).toFixed(1)), eval_s: 9.5 },
    video_paths: [],
  });
}

function trainConfig(revision = '7628202a2180972f291ba1bc6723834921e72c19'): string {
  return JSON.stringify({
    dataset: { repo_id: 'lerobot/pusht', revision },
    policy: { type: 'diffusion' },
    batch_size: 64,
    steps: 20_000,
    seed: 1000,
    resume: false,
    output_dir: 'outputs/train',
    eval: { freq: 5_000 },
  });
}

let workspace: string;
let root: string;
let indexFile: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-pairing-'));
  root = path.join(workspace, 'lab');
  indexFile = path.join(workspace, 'index.db');
  await mkdir(root, { recursive: true });
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

async function writeJob(kind: string, date: string, time: string, job: string, file: string, body: string) {
  const directory = path.join(root, 'outputs', kind, date, `${time}_${job}`);
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, file), body);
}

async function evaluationIds(): Promise<number[]> {
  const result = await ingestFossils({ root, indexFile });
  return result.evaluations.map((evaluation) => evaluation.id);
}

describe('pairing two evaluations over the seeds they share', () => {
  it('pairs 50 initial states against 500 and measures only the intersection', async () => {
    await writeJob('train', '2025-01-20', '13-04-11', 'pusht_1', 'train_config.json', trainConfig());
    await writeJob('eval', '2025-01-21', '09-12-03', 'pusht_1', 'eval_info.json', evaluation(50, 1000, 40));
    await writeJob(
      'eval',
      '2025-01-22',
      '09-12-03',
      'pusht_1',
      'eval_info.json',
      evaluationWhere(500, 1000, (index) => index < 40 || index >= 100),
    );

    const [shortRun, longRun] = await evaluationIds();
    const report = await pairEvaluations({ indexFile, candidateId: longRun!, baselineId: shortRun! });

    expect(report.refusals).toEqual([]);
    expect(report.sharedSeeds).toHaveLength(50);
    expect(report.sharedSeeds[0]).toBe(1000);
    expect(report.sharedSeeds.at(-1)).toBe(1049);
    expect(report.counts).toMatchObject({
      candidateSeeds: 500,
      baselineSeeds: 50,
      shared: 50,
      bothPass: 40,
      bothFail: 10,
      candidateOnly: 0,
      baselineOnly: 0,
    });
    expect(report.rates.candidate).toBeCloseTo(0.8, 12);
    expect(report.rates.baseline).toBeCloseTo(0.8, 12);
    expect(report.rates.difference).toBeCloseTo(0, 12);
    /** K31 (outside review O6): the arms share seeds, so the difference is paired (Tango), not Newcombe's independent one. */
    expect(report.rates.method).toBe('tango-paired-score');
    expect(report.outcome).toBe('indistinguishable');
    expect(report.mcnemar?.method).toBe('mcnemar-exact');
    expect(report.mcnemar?.p).toBe(1);
    expect(report.caveats.map((caveat) => caveat.code)).toContain('uneven-coverage');
  });

  it('names the better arm when every discordant pair favours it', async () => {
    await writeJob('train', '2025-01-20', '13-04-11', 'pusht_1', 'train_config.json', trainConfig());
    await writeJob('eval', '2025-01-21', '09-12-03', 'baseline', 'eval_info.json', evaluation(50, 1000, 20));
    await writeJob('eval', '2025-01-22', '09-12-03', 'candidate', 'eval_info.json', evaluation(50, 1000, 35));

    const ids = await evaluationIds();
    const report = await pairEvaluations({ indexFile, candidateId: ids[1]!, baselineId: ids[0]! });

    expect(report.outcome).toBe('candidate-better');
    expect(report.counts).toMatchObject({ bothPass: 20, bothFail: 15, candidateOnly: 15, baselineOnly: 0 });
    expect(report.rates.low).toBeGreaterThan(0);
    expect(report.mcnemar?.p).toBeLessThan(0.001);
  });

  it('reads the same pair the other way round as the baseline being better', async () => {
    await writeJob('train', '2025-01-20', '13-04-11', 'pusht_1', 'train_config.json', trainConfig());
    await writeJob('eval', '2025-01-21', '09-12-03', 'baseline', 'eval_info.json', evaluation(50, 1000, 20));
    await writeJob('eval', '2025-01-22', '09-12-03', 'candidate', 'eval_info.json', evaluation(50, 1000, 35));

    const ids = await evaluationIds();
    const report = await pairEvaluations({ indexFile, candidateId: ids[0]!, baselineId: ids[1]! });

    expect(report.outcome).toBe('baseline-better');
  });

  it('refuses a pair scored on a different dataset revision', async () => {
    await writeJob('train', '2025-01-20', '13-04-11', 'pusht_a', 'train_config.json', trainConfig());
    await writeJob('eval', '2025-01-21', '09-12-03', 'pusht_a', 'eval_info.json', evaluation(50, 1000, 30));
    await writeJob('train', '2025-01-22', '13-04-11', 'pusht_b', 'train_config.json', trainConfig('deadbeef'));
    await writeJob('eval', '2025-01-23', '09-12-03', 'pusht_b', 'eval_info.json', evaluation(50, 1000, 40));

    const ids = await evaluationIds();
    const report = await pairEvaluations({ indexFile, candidateId: ids[1]!, baselineId: ids[0]! });

    expect(report.refusals.map((refusal) => refusal.code)).toEqual(['task-set-changed']);
    expect(report.refusals[0]?.message).toMatch(/7628202a2180972f291ba1bc6723834921e72c19/);
    expect(report.refusals[0]?.message).toMatch(/deadbeef/);
    expect(report.outcome).toBeNull();
  });

  it('refuses two evaluations that share no seeds', async () => {
    await writeJob('train', '2025-01-20', '13-04-11', 'pusht_1', 'train_config.json', trainConfig());
    await writeJob('eval', '2025-01-21', '09-12-03', 'baseline', 'eval_info.json', evaluation(20, 1000, 10));
    await writeJob('eval', '2025-01-22', '09-12-03', 'candidate', 'eval_info.json', evaluation(20, 2000, 15));

    const ids = await evaluationIds();
    const report = await pairEvaluations({ indexFile, candidateId: ids[1]!, baselineId: ids[0]! });

    expect(report.refusals.map((refusal) => refusal.code)).toEqual(['no-shared-seeds']);
    expect(report.outcome).toBeNull();
  });

  it('says the task set is unknown when neither evaluation records a dataset', async () => {
    await writeJob('eval', '2025-01-21', '09-12-03', 'orphan_a', 'eval_info.json', evaluation(20, 1000, 8));
    await writeJob('eval', '2025-01-22', '09-12-03', 'orphan_b', 'eval_info.json', evaluation(20, 1000, 16));

    const ids = await evaluationIds();
    const report = await pairEvaluations({ indexFile, candidateId: ids[1]!, baselineId: ids[0]! });

    expect(report.refusals).toEqual([]);
    expect(report.caveats.map((caveat) => caveat.code)).toContain('task-set-unknown');
    expect(report.outcome).toBe('candidate-better');
  });
});

describe('the unit of replication, declared by the caller', () => {
  /** Four scenes of five seeds each, with the candidate's outcomes constant inside a scene. */
  const sceneOf = (index: number): boolean => {
    const scene = Math.floor(index / 5);
    if (scene === 0) return true;
    if (scene === 1) return false;
    if (scene === 2) return true;
    return index % 5 < 2;
  };

  const groups = [
    { label: 'scene 1', seeds: [1000, 1001, 1002, 1003, 1004] },
    { label: 'scene 2', seeds: [1005, 1006, 1007, 1008, 1009] },
    { label: 'scene 3', seeds: [1010, 1011, 1012, 1013, 1014] },
    { label: 'scene 4', seeds: [1015, 1016, 1017, 1018, 1019] },
  ];

  it('computes the candidate rate over the scenes, and says so under the verdict', async () => {
    await writeJob('train', '2025-01-20', '13-04-11', 'pusht_1', 'train_config.json', trainConfig());
    await writeJob('eval', '2025-01-21', '09-12-03', 'baseline', 'eval_info.json', evaluationWhere(20, 1000, (index) => index % 2 === 0));
    await writeJob('eval', '2025-01-22', '09-12-03', 'candidate', 'eval_info.json', evaluationWhere(20, 1000, sceneOf));

    const ids = await evaluationIds();
    const report = await pairEvaluations({
      indexFile,
      candidateId: ids[1]!,
      baselineId: ids[0]!,
      clusters: { unit: 'episode', nesting: 'scene', groups },
    });

    expect(report.clustered).not.toBeNull();
    expect(report.clustered?.unit).toBe('episode');
    expect(report.clustered?.nesting).toBe('scene');
    expect(report.clustered?.clusters).toBe(4);
    expect(report.clustered?.point).toBeCloseTo(0.6, 12);
    // Four scenes with three distinct rates: the design effect is five, so the effective count
    // is four and the interval is the one four scenes earn rather than twenty episodes.
    expect(report.clustered?.designEffect).toBeCloseTo(5, 6);
    expect(report.clustered?.effective).toBeCloseTo(4, 6);
    expect(specVerdict(report).detail).toContain('20 episodes nested in 4 scenes');
  });

  it('refuses clusters that do not name every shared seed', async () => {
    await writeJob('train', '2025-01-20', '13-04-11', 'pusht_1', 'train_config.json', trainConfig());
    await writeJob('eval', '2025-01-21', '09-12-03', 'baseline', 'eval_info.json', evaluationWhere(20, 1000, (index) => index % 2 === 0));
    await writeJob('eval', '2025-01-22', '09-12-03', 'candidate', 'eval_info.json', evaluationWhere(20, 1000, sceneOf));

    const ids = await evaluationIds();
    await expect(
      pairEvaluations({
        indexFile,
        candidateId: ids[1]!,
        baselineId: ids[0]!,
        clusters: { unit: 'episode', nesting: 'scene', groups: groups.slice(0, 3) },
      }),
    ).rejects.toThrow(/name 15 of the 20 shared seeds/);
  });

  it('refuses a seed named by two clusters', async () => {
    await writeJob('train', '2025-01-20', '13-04-11', 'pusht_1', 'train_config.json', trainConfig());
    await writeJob('eval', '2025-01-21', '09-12-03', 'baseline', 'eval_info.json', evaluationWhere(20, 1000, (index) => index % 2 === 0));
    await writeJob('eval', '2025-01-22', '09-12-03', 'candidate', 'eval_info.json', evaluationWhere(20, 1000, sceneOf));

    const ids = await evaluationIds();
    await expect(
      pairEvaluations({
        indexFile,
        candidateId: ids[1]!,
        baselineId: ids[0]!,
        clusters: {
          unit: 'episode',
          nesting: 'scene',
          groups: [groups[0]!, { label: 'scene 2', seeds: [1004, 1005, 1006, 1007, 1008, 1009] }, groups[2]!, groups[3]!],
        },
      }),
    ).rejects.toThrow(/named by two clusters/);
  });
});
