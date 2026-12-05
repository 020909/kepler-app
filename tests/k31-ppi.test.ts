/**
 * K31: the real robot's success rate, tightened by simulation on the same seeds (PPI++). Two result
 * folders in Kepler's shape: a simulation run of 400 episodes and a real run of 40 of those seeds.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { realFromSimulation, simRealAgreement } from '../src/main/model-test/score.ts';
import { ppi } from '../src/main/stats/index.ts';

function folder(name: string, outcomes: readonly { seed: number; success: boolean }[]): string {
  const root = mkdtempSync(path.join(tmpdir(), `kepler-ppi-${name}-`));
  mkdirSync(path.join(root, 'runs', 'a', 'round-0'), { recursive: true });
  writeFileSync(path.join(root, 'run.json'), JSON.stringify({ run: name, status: 'done', config: { pin: 'command', seed: 1000, episodesPerTask: outcomes.length, benchmark: { id: 'custom:pick' }, models: [{ label: 'a', id: 'policy', revision: 'x' }] }, stop: null }));
  const rows = outcomes.map((one, episode) => ({ label: 'a', task_group: 'pick', task_id: 0, episode, seed: one.seed, success: one.success, sum_reward: 0, max_reward: 0, video: null }));
  writeFileSync(path.join(root, 'kepler_episodes.json'), JSON.stringify({ version: 1, run: name, rows }));
  writeFileSync(path.join(root, 'runs', 'a', 'round-0', 'eval_info.json'), JSON.stringify({ overall: { n_success: rows.filter((row) => row.success).length, n_episodes: rows.length } }));
  return root;
}

/** A deterministic coin per seed: the start's difficulty, shared by simulation and the real robot. */
const coin = (seed: number, salt: string): number => {
  let h = 2166136261;
  for (const c of `${salt}-${String(seed)}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 10000) / 10000;
};

describe('prediction-powered real success rates', () => {
  it('narrows the real interval when the simulator agrees with the robot', async () => {
    const sim = Array.from({ length: 400 }, (_, i) => ({ seed: 1000 + i, success: coin(1000 + i, 'start') < 0.6 }));
    /** The real robot does what simulation did on 90% of the starts. */
    const real = sim.slice(0, 40).map((one) => ({ seed: one.seed, success: coin(one.seed, 'gap') < 0.1 ? !one.success : one.success }));
    const answer = await realFromSimulation(folder('sim', sim), folder('real', real));
    expect([answer.paired, answer.simOnly]).toEqual([40, 360]);
    expect(answer.gain).toBeGreaterThan(1.2);
    expect(answer.high - answer.low).toBeLessThan(answer.realOnlyHigh - answer.realOnlyLow);
    expect(answer.line).toMatch(/^Real \d+% · \d+%–\d+%$/);
    expect(answer.sentence).toMatch(/unbiased however wrong the simulator is/);
  });

  it('ignores a simulator that does not predict the robot', async () => {
    const real: number[] = [];
    const paired: number[] = [];
    for (let i = 0; i < 60; i += 1) {
      paired.push(coin(i, 'sim') < 0.9 ? 1 : 0);
      real.push(coin(i, 'real') < 0.5 ? 1 : 0);
    }
    const unlabeled = Array.from({ length: 2000 }, (_, i) => (coin(i, 'more') < 0.9 ? 1 : 0));
    const answer = await ppi({ real, pairedSim: paired, unlabeledSim: unlabeled });
    expect(answer.lambda).toBeLessThan(0.3);
    expect(answer.low).toBeLessThan(0.6);
    expect(answer.high).toBeGreaterThan(0.4);
    expect(answer.method).toBe('prediction-powered-inference-ppi++');
  });

  it('refuses runs that share no seeds', async () => {
    const sim = [{ seed: 1, success: true }, { seed: 2, success: false }];
    const real = [{ seed: 7, success: true }, { seed: 8, success: true }];
    await expect(realFromSimulation(folder('sim', sim), folder('real', real))).rejects.toThrow(/fewer than two real episodes share/);
  });
});


describe('simulation vs the real robot, across checkpoints', () => {
  it('scores a simulator that ranks like the robot, and one that does not', () => {
    const faithful = simRealAgreement([
      { name: 'step 1k', sim: 0.4, real: 0.3 },
      { name: 'step 2k', sim: 0.6, real: 0.45 },
      { name: 'step 3k', sim: 0.7, real: 0.55 },
      { name: 'step 4k', sim: 0.8, real: 0.6 },
    ]);
    expect(faithful.tau).toBeCloseTo(1, 9);
    expect(faithful.samePick).toBe(true);
    const misleading = simRealAgreement([
      { name: 'step 1k', sim: 0.9, real: 0.3 },
      { name: 'step 2k', sim: 0.7, real: 0.5 },
      { name: 'step 3k', sim: 0.5, real: 0.6 },
    ]);
    expect(misleading.tau).toBeCloseTo(-1, 9);
    expect(misleading.samePick).toBe(false);
    expect(misleading.sentence).toMatch(/would have picked step 1k where the robot's best was step 3k/);
    expect(() => simRealAgreement([{ name: 'x', sim: 1, real: 1 }])).toThrow(/at least two checkpoints/);
  });
});
