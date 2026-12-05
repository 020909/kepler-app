/**
 * K31: simulation and the real robot, from runs a team already has: which checkpoints have both,
 * whether simulation ranks them as the robot does, and a real rate tightened by simulation.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { KaggleModelTests, type ModelTestRecord } from '../src/main/model-test/kaggle-eval.ts';
import { readKernelSources } from '../src/main/model-test/kernel.ts';
import { agreementFromRuns } from '../src/main/model-test/sim-real.ts';
import { importAny } from '../src/main/ipc/model-test.ts';
import { realFromSimulation } from '../src/main/model-test/score.ts';

const ROOT = path.join(__dirname, '..');

function service() {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-sim-real-'));
  let tick = 0;
  return new KaggleModelTests({
    storeFile: path.join(folder, 'model-tests.json'),
    book: new AttemptBook({ file: path.join(folder, 'attempts.db') }),
    username: async () => 'nobody',
    driverFor: () => {
      throw new Error('no Kaggle here');
    },
    inspect: () => {
      throw new Error('no Hub here');
    },
    sources: () => readKernelSources(path.join(ROOT, 'sim')),
    outputRoot: () => path.join(folder, 'out'),
    now: () => new Date(Date.UTC(2026, 11, 5, 9, 0, 0) + 61_000 * tick++),
  });
}

const coin = (key: string): number => {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 1000) / 1000;
};

/** Simulation rows for one checkpoint: 200 starts of pick-cube from seed 1000. */
function simRows(skill: number): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-sim-rows-'));
  const lines = Array.from({ length: 200 }, (_, i) => JSON.stringify({ task: 'pick-cube', episode: i, seed: 1000 + i, success: coin(`start-${String(1000 + i)}`) < skill }));
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'kepler_rows.jsonl'), `${lines.join('\n')}\n`);
  return folder;
}

describe('simulation and the real robot', () => {
  it('ranks checkpoints by both, once two have both, and tightens a real rate with simulation', async () => {
    const tests = service();
    const runs: ModelTestRecord[] = [];
    for (const [name, skill] of [['step 10000', 0.3], ['step 20000', 0.55], ['step 30000', 0.8]] as const) {
      runs.push(await importAny(tests, simRows(skill), { model: name, evalName: 'pick-sim' }));
      const real = Array.from({ length: 30 }, (_, i) => ({ task: 'pick-cube', seed: 1000 + i, success: coin(`start-${String(1000 + i)}`) < skill - 0.1 }));
      runs.push(await tests.recordReal({ modelName: name, taskSet: 'pick-cube', seed: 1000, trials: real }));
      if (runs.length === 2) expect(await agreementFromRuns(runs)).toBeNull();
    }
    const agreement = (await agreementFromRuns(runs))!;
    expect(agreement.checkpoints).toBe(3);
    expect(agreement.sentence).toMatch(/simulation orders 3 of 3 pairs the way the robot does/);
    expect(agreement.sentence).toMatch(/would have picked the same best checkpoint \(step 30000\)/);
    /** Imported simulation rows and operator-scored trials pair on task and seed for PPI. */
    const tightened = await realFromSimulation(runs[4]!.folder!, runs[5]!.folder!);
    expect([tightened.paired, tightened.simOnly]).toEqual([30, 170]);
    expect(tightened.high - tightened.low).toBeLessThan(tightened.realOnlyHigh - tightened.realOnlyLow);
  });
});
