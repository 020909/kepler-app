// @vitest-environment node
/**
 * The model-test catalogue and its arithmetic (K31 Task 1.1).
 *
 * The estimate is the number a person spends quota on, so the property that matters most is that
 * an unmeasured benchmark gives no estimate rather than a plausible one.
 */
import { describe, expect, it } from 'vitest';
import {
  BENCHMARKS,
  benchmarkById,
  estimateGpuMinutes,
  isModelId,
  isRevision,
  isVerified,
  KAGGLE_SETUP_MINUTES_ESTIMATE,
  LEROBOT_PIN,
  LEROBOT_PYTHON_MIN,
  requestRefusal,
  totalEpisodes,
  type Benchmark,
  type ModelTestRequest,
} from '../src/shared/model-test.ts';

const request: ModelTestRequest = {
  modelId: 'lerobot/smolvla_libero',
  revision: null,
  benchmark: 'libero-spatial',
  episodes: 5,
  seed: 1000,
  runner: 'kaggle',
};

describe('the benchmark catalogue', () => {
  it('has unique ids, each found by id', () => {
    const ids = BENCHMARKS.map((benchmark) => benchmark.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(benchmarkById(id)?.id).toBe(id);
    expect(benchmarkById('aloha-insertion')).toBeNull();
  });

  it('pins the LeRobot release and the Python it needs', () => {
    expect(LEROBOT_PIN).toBe('0.7.0');
    expect(LEROBOT_PYTHON_MIN).toBe('3.12');
  });

  it("names LIBERO's cameras and shapes as LeRobot 0.7.0 produces them", () => {
    const libero = benchmarkById('libero-spatial')!;
    expect(libero.cameras).toEqual(['observation.images.image', 'observation.images.image2']);
    expect([libero.stateDim, libero.actionDim, libero.tasks]).toEqual([8, 7, 10]);
    expect(libero.needsEgl).toBe(true);
  });
});

describe('the GPU estimate', () => {
  it('is null for a benchmark nobody has timed, never a guess', () => {
    // K31 probe (5 Dec): PushT and LIBERO Spatial are now timed on a T4; LIBERO Long is not.
    expect(estimateGpuMinutes(benchmarkById('libero-10')!, 5)).toBeNull();
    expect(estimateGpuMinutes(benchmarkById('libero-goal')!, 5)).toBeNull();
  });

  it('is setup plus every episode of every model, rounded up', () => {
    const timed: Benchmark = { ...benchmarkById('libero-spatial')!, secondsPerEpisodeT4: 12 };
    expect(totalEpisodes(timed, 5)).toBe(50);
    expect(estimateGpuMinutes(timed, 5)).toBe(KAGGLE_SETUP_MINUTES_ESTIMATE + 10);
    expect(estimateGpuMinutes(timed, 5, 2)).toBe(KAGGLE_SETUP_MINUTES_ESTIMATE + 20);
  });
});

describe('a request', () => {
  it('passes when every field is in shape', () => {
    expect(requestRefusal(request)).toBeNull();
  });

  it('refuses ids that are not owner/name, before anything reaches a kernel', () => {
    for (const bad of ['smolvla', 'a/b/c', '../x/y', 'lerobot/x"; import os', 'lerobot/..', '-a/b', 'a/b c']) {
      expect(isModelId(bad), bad).toBe(false);
      expect(requestRefusal({ ...request, modelId: bad })).toMatch(/not a Hugging Face model id/);
    }
    expect(isModelId('HuggingFaceVLA/smolvla_libero')).toBe(true);
  });

  it('refuses a revision that is not a commit, episodes out of range and a negative seed', () => {
    expect(isRevision('main')).toBe(false);
    expect(requestRefusal({ ...request, revision: 'main' })).toMatch(/not a Hub commit/);
    expect(requestRefusal({ ...request, episodes: 0 })).toMatch(/1 to 50\./);
    expect(requestRefusal({ ...request, episodes: 2.5 })).toMatch(/1 to 50\./);
    expect(requestRefusal({ ...request, seed: -1 })).toMatch(/seed/);
  });

  it("caps LIBERO at its 50 stored starting scenes per task, so no episode is counted twice", () => {
    expect(requestRefusal({ ...request, episodes: 50 })).toBeNull();
    expect(requestRefusal({ ...request, episodes: 51 })).toBe(
      'LIBERO Spatial has 50 different starting scenes per task, so episodes per task must be 1 to 50.',
    );
    expect(requestRefusal({ ...request, benchmark: 'pusht', episodes: 100 })).toBeNull();
  });

  it('is never verified without a pinned commit, and nothing is verified before a pair has run', () => {
    expect(isVerified('lerobot/smolvla_libero', null, 'libero-spatial')).toBe(false);
    expect(isVerified('lerobot/smolvla_libero', 'a'.repeat(40), 'libero-spatial')).toBe(false);
  });
});
