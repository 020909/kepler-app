/** Launch, moment 3: a fine-tune can test every N-step checkpoint; the bounds are checked before a job is built. */
import { describe, expect, it } from 'vitest';
import { parseTrain } from '../src/main/ipc/model-test.ts';
import { kernelSpecRefusal } from '../src/main/model-test/kernel.ts';
import { benchmarkById } from '../src/shared/model-test.ts';

const base = { runId: 'kepler-mt-20261205-143540-bf9578', benchmark: benchmarkById('pusht'), extras: [], episodesPerTask: 50, seed: 1000, models: [{ label: 'a', id: 'lerobot/diffusion_pusht', revision: '046fc281b07dcb97b191aaf3d48b457347f3dabe', renameMap: {}, name: 'lerobot/diffusion_pusht' }] } as never;

describe('checkpoint sweeps (launch)', () => {
  it('reads --every into the spec', () => {
    expect(parseTrain({ dataset: 'lerobot/pusht', steps: 2000, checkpointsEvery: 400 }).checkpointsEvery).toBe(400);
    expect(parseTrain({ dataset: 'lerobot/pusht' }).checkpointsEvery).toBeUndefined();
  });

  it('refuses more than ten checkpoints or a step past the run', () => {
    const spec = (every: number) => ({ ...(base as object), train: { dataset: 'lerobot/pusht', episodes: null, steps: 2000, batchSize: 8, checkpointsEvery: every } }) as never;
    expect(kernelSpecRefusal(spec(400))).toBeNull();
    expect(kernelSpecRefusal(spec(100))).toMatch(/at most 10/);
    expect(kernelSpecRefusal(spec(2000))).toMatch(/fewer than the whole run/);
  });
});

describe('a sweep as loss and success per checkpoint (launch)', () => {
  it('orders base, checkpoints and the last, compares each with the one before, and names the divergence', async () => {
    const { mkdtemp, writeFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const path = await import('node:path');
    const { sweepView, stepOf } = await import('../src/main/model-test/sweep.ts');
    expect(stepOf('a', 2000)).toBe(0);
    expect(stepOf('s800', 2000)).toBe(800);
    expect(stepOf('b', 2000)).toBe(2000);
    const folder = await mkdtemp(path.join(tmpdir(), 'kepler-sweep-'));
    const models = ['a', 's1000', 'b'].map((label) => ({ label, id: label, revision: null }));
    // Base 40/50; step 1000 solves 45 (5 more, none lost: better); step 2000 solves only 15, a clear regression.
    const rows = models.flatMap(({ label }) =>
      Array.from({ length: 50 }, (_, i) => ({ label, task_group: null, task_id: null, episode: i, seed: 1000 + i, success: label === 'a' ? i < 40 : label === 's1000' ? i < 45 : i < 15, sum_reward: 0, max_reward: 0, video: null })),
    );
    await writeFile(path.join(folder, 'run.json'), JSON.stringify({ run: 'r', status: 'done', config: { pin: 'p', seed: 1000, episodesPerTask: 50, benchmark: { id: 'pusht' }, models }, stop: null, training: { steps: 2000, curve: [{ step: 500, loss: 0.09 }, { step: 1000, loss: 0.07 }, { step: 2000, loss: 0.05 }] } }));
    await writeFile(path.join(folder, 'kepler_episodes.json'), JSON.stringify({ rows }));
    // LeRobot's own counts per model, which the score is checked against.
    const { mkdir } = await import('node:fs/promises');
    for (const { label } of models) {
      const round = path.join(folder, 'runs', label, 'round-0');
      await mkdir(round, { recursive: true });
      const own = rows.filter((row) => row.label === label);
      await writeFile(path.join(round, 'eval_info.json'), JSON.stringify({ overall: { n_success: own.filter((row) => row.success).length, n_episodes: own.length } }));
    }
    const view = await sweepView(folder);
    expect(view?.rows.map((row) => row.step)).toEqual(['0', '1000', '2000']);
    expect(view?.rows.map((row) => row.verdict)).toEqual(['baseline', 'better', 'regression']);
    expect(view?.diverged).toBe('2000');
    expect(view?.lossCurve?.points).toHaveLength(3);
  });
});
