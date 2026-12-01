// @vitest-environment node
/**
 * The recipes and their arithmetic, without a GPU.
 *
 * These are the refusals that must happen before an upload: no quota, an estimate over the quota, a
 * weights-only checkpoint, a stopped budget, a second OOM and a failure the taxonomy can name.
 */
import { describe, expect, it } from 'vitest';
import { ACT_RECIPE, SMOLVLA_RECIPE, budgetStop, classifyFailure, estimateTraining, oomPolicy, quotaPreflight, resumeEligibility } from '../src/main/remote/recipes.ts';

describe('training recipes', () => {
  it('estimates ACT and SmolVLA from the episode count', () => {
    const act = estimateTraining({ episodes: 200, recipe: ACT_RECIPE });
    const smol = estimateTraining({ episodes: 200, recipe: SMOLVLA_RECIPE });
    expect(act.epochs).toBe(400);
    expect(act.minutes).toBe(72);
    expect(smol.epochs).toBe(20);
    expect(smol.gpuHours).toBeGreaterThan(0);
    expect(estimateTraining({ episodes: 400, recipe: ACT_RECIPE }).minutes).toBeGreaterThan(act.minutes);
  });

  it('refuses with no quota or an estimate over it', () => {
    expect(quotaPreflight({ remainingHours: 0, estimate: { gpuHours: 1 } }).ok).toBe(false);
    expect(quotaPreflight({ remainingHours: 1, estimate: { gpuHours: 2 } }).ok).toBe(false);
    expect(quotaPreflight({ remainingHours: 30, estimate: { gpuHours: 2 } }).ok).toBe(true);
  });

  it('refuses a weights-only resume and accepts a complete one', () => {
    expect(resumeEligibility(['model.safetensors']).ok).toBe(false);
    expect(resumeEligibility(['model.safetensors', 'optimizer.pt']).ok).toBe(false);
    expect(resumeEligibility(['model.safetensors', 'optimizer.pt', 'trainer_state.json']).ok).toBe(true);
  });

  it('names the failure taxonomy and stops the budget at 95%', () => {
    expect(classifyFailure('CUDA out of memory')).toBe('OOM');
    expect(classifyFailure('HTTP 429 quota')).toBe('QUOTA');
    expect(classifyFailure('401 invalid key')).toBe('AUTH');
    expect(classifyFailure('loss is nan')).toBe('NAN');
    expect(classifyFailure('something odd')).toBe('UNKNOWN');
    expect(budgetStop({ spentMinutes: 94, capMinutes: 100 }).stop).toBe(false);
    expect(budgetStop({ spentMinutes: 95, capMinutes: 100 }).stop).toBe(true);
  });

  it('retries one OOM at half batch and refuses a second', () => {
    expect(oomPolicy(0)).toMatchObject({ retry: true, batchScale: 0.5 });
    expect(oomPolicy(1)).toMatchObject({ retry: false });
  });
});
