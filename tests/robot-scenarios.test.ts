// @vitest-environment node
/**
 * Four domains, four predicates and four negative twins on the real worker.
 *
 * The negative twin is the important half: it runs the same scenario with the control removed, so a
 * predicate that passes no matter what fails here. A scenario set without a failing twin is a set of
 * assertions that cannot be wrong, which is the same as no assertions.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runAllScenarios, runScenario } from '../src/main/sim/scenarios.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const MODELS = path.join(ROOT, '.cache', 'conformance', 'mujoco-menagerie');
const available = existsSync(PYTHON) && existsSync(MODELS) && spawnSync(PYTHON, ['-c', 'import mujoco'], { timeout: 10_000 }).status === 0;
const environment = { python: PYTHON, script: path.join(ROOT, 'sim', 'mujoco_worker.py'), modelsRoot: MODELS };

describe.skipIf(!available)('the four domain scenarios', () => {
  it('passes each positive, fails each negative twin and keeps every state finite', async () => {
    const results = await runAllScenarios(environment);
    expect(results).toHaveLength(8);
    const positive = results.filter((result) => !result.negative);
    const negative = results.filter((result) => result.negative);
    expect(positive.map((result) => result.id)).toEqual(['panda', 'g1', 'stretch', 'crazyflie']);
    for (const result of positive) {
      expect(result.passed, `${result.id}: ${result.metric.toFixed(3)} vs ${result.threshold} (${result.detail})`).toBe(true);
      expect(Number.isFinite(result.metric)).toBe(true);
    }
    for (const result of negative) {
      expect(result.passed, `${result.id} negative should fail, metric ${result.metric.toFixed(3)}`).toBe(false);
    }
  }, 120_000);

  it('repeats the same scenario with the same hash', async () => {
    const first = await runScenario('panda', environment);
    const second = await runScenario('panda', environment);
    expect(second.hash).toBe(first.hash);
  }, 60_000);
});
