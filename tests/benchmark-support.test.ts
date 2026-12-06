// @vitest-environment node
/**
 * The support matrix is a promise about machines, so the tests read it as one: a runner with no
 * entry is refused, an unmeasured path is never called verified, the EGL variables are attached to
 * the paths that need them, and Genesis is never offered as something Kepler runs.
 *
 * No simulator, GPU or network is touched; this is the static data and the sentence it produces.
 */
import { describe, expect, it } from 'vitest';
import {
  BENCHMARK_RECIPES,
  BENCHMARK_SUPPORT,
  benchmarkSupport,
  genesisRefusal,
  runnerSupport,
  supportSentence,
  type BenchmarkRunner,
} from '../src/shared/benchmark-support.ts';

const RUNNERS: readonly BenchmarkRunner[] = ['mac-local', 'kaggle-t4', 'linux-rtx'];

describe('the benchmark support matrix', () => {
  it('names every existing LeRobot benchmark and the three new recipes', () => {
    const ids = BENCHMARK_SUPPORT.map((entry) => entry.id);
    for (const id of ['pusht', 'libero-spatial', 'libero-object', 'libero-goal', 'libero-10', 'playground', 'maniskill', 'genesis']) {
      expect(ids).toContain(id);
    }
    expect(new Set(ids).size).toBe(ids.length);
    expect(BENCHMARK_RECIPES.map((recipe) => recipe.id)).toEqual(['playground', 'maniskill', 'genesis']);
  });

  it('gives every entry at least one runner, and no runner twice', () => {
    for (const entry of BENCHMARK_SUPPORT) {
      expect(entry.runners.length).toBeGreaterThan(0);
      expect(new Set(entry.runners.map((runner) => runner.runner)).size).toBe(entry.runners.length);
      for (const runner of entry.runners) {
        expect(RUNNERS).toContain(runner.runner);
        expect(runner.why.length).toBeGreaterThan(20);
      }
    }
  });

  it('attaches MUJOCO_GL=egl to every headless GPU path that needs it, and never claims it on a local display path', () => {
    for (const entry of BENCHMARK_SUPPORT) {
      for (const runner of entry.runners) {
        if (runner.needsEgl) {
          expect(runner.env['MUJOCO_GL'], `${entry.id} on ${runner.runner}`).toBe('egl');
        } else {
          expect(runner.env['MUJOCO_GL'] ?? '', `${entry.id} on ${runner.runner}`).not.toBe('egl');
        }
      }
    }
  });

  it('never calls an unmeasured path verified', () => {
    for (const entry of BENCHMARK_SUPPORT) {
      for (const runner of entry.runners) {
        const sentence = supportSentence(entry.id, runner.runner);
        if (runner.status === 'unverified' || runner.status === 'recipe') {
          expect(sentence).not.toMatch(/\bverified\b|measured rate|\bproven\b/i);
        }
        expect(sentence).not.toMatch(/\bverified setup\b/i);
      }
    }
  });

  it('refuses a runner with no entry by name, rather than borrowing a neighbour’s answer', () => {
    expect(runnerSupport('maniskill', 'kaggle-t4')).toBeNull();
    const sentence = supportSentence('maniskill', 'kaggle-t4');
    expect(sentence).toContain('does not support ManiSkill');
    expect(sentence).toContain('Kaggle T4');
    expect(sentence).toContain('refuses');
  });

  it('refuses an unknown benchmark with a sentence, not a guess', () => {
    expect(benchmarkSupport('not-a-benchmark')).toBeNull();
    expect(supportSentence('not-a-benchmark', 'kaggle-t4')).toContain('no support entry');
  });

  it('keeps the measured PushT path on Kaggle and calls the other runners unverified', () => {
    expect(runnerSupport('pusht', 'kaggle-t4')?.status).toBe('supported');
    expect(runnerSupport('pusht', 'mac-local')?.status).toBe('unverified');
    expect(supportSentence('pusht', 'kaggle-t4')).toContain('supported path');
    expect(supportSentence('pusht', 'mac-local')).toContain('cannot be signed');
  });

  it('offers Genesis only as a recipe and refuses to run it', () => {
    for (const runner of RUNNERS) {
      expect(runnerSupport('genesis', runner)?.status).toBe('recipe');
      expect(supportSentence('genesis', runner)).toContain('recipe-only');
    }
    expect(genesisRefusal()).toContain('does not run Genesis');
    expect(genesisRefusal()).toContain('no job was started');
  });
});
