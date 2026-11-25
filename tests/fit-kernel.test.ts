// @vitest-environment node
/**
 * The kernel a fit becomes, on somebody else's GPU.
 *
 * A fit needs takes and the service has none of the person's, so the kernel generates its own
 * episodes with the same runner the application uses and trains on those. Both scripts travel as
 * source, which is the property this asserts: no second implementation of an episode or of a fit,
 * and the episode and epoch counts in the request are the ones the kernel is told to run.
 */
import { describe, expect, it } from 'vitest';
import { fitKernelSource, kernelSource } from '../src/main/remote/kaggle.ts';
import type { RemoteJob } from '../src/shared/remote.ts';

const RUNNER = 'print("rollout")\n';
const TRAINER = 'print("train")\n';
const job: RemoteJob = { env: 'gym_pusht/PushT-v0', episodes: 12, seed: 1000, policy: 'expert', params: { epochs: 120 } };

describe('a fit kernel', () => {
  it('carries both scripts as source rather than reimplementing either', () => {
    const kernel = fitKernelSource(job, { rollout: RUNNER, trainer: TRAINER });
    expect(kernel).toContain(`pathlib.Path("rollout.py").write_text(${JSON.stringify(RUNNER)})`);
    expect(kernel).toContain(`pathlib.Path("train.py").write_text(${JSON.stringify(TRAINER)})`);
  });

  it('generates the episodes it was asked for and then trains on them', () => {
    const kernel = fitKernelSource(job, { rollout: RUNNER, trainer: TRAINER });
    const rolloutAt = kernel.indexOf('"rollout.py", "--episodes", "12"');
    const trainAt = kernel.indexOf('"train.py", "--takes", ".", "--epochs", "120"');
    expect(rolloutAt).toBeGreaterThan(-1);
    expect(trainAt).toBeGreaterThan(rolloutAt);
    expect(kernel).toContain('if roll.returncode != 0: raise SystemExit(roll.returncode)');
  });

  it('writes the checkpoint where the collector looks for it', () => {
    expect(fitKernelSource(job, { rollout: RUNNER, trainer: TRAINER })).toContain('"--out", "checkpoint.json"');
  });

  it('is a different kernel from a rollout, so a rollout is never submitted as a fit', () => {
    const rollout = kernelSource(job, RUNNER);
    expect(rollout).not.toContain('train.py');
    expect(fitKernelSource(job, { rollout: RUNNER, trainer: TRAINER })).not.toBe(rollout);
  });
});
