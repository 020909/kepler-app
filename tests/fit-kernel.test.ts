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
import { fitKernelSource, kernelSource, KaggleDriver } from '../src/main/remote/kaggle.ts';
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

describe('a fit kernel given a dataset', () => {
  const withData = fitKernelSource(job, { rollout: RUNNER, trainer: TRAINER, dataset: 'aly/kepler-gen-8f2c1a' });

  it('looks for the mounted dataset before it generates anything', () => {
    const findAt = withData.indexOf('/kaggle/input/**/meta/info.json');
    const generateAt = withData.indexOf('"rollout.py", "--episodes"');
    expect(findAt).toBeGreaterThan(-1);
    expect(generateAt).toBeGreaterThan(findAt);
    expect(withData).toContain('"train.py", "--dataset", root');
  });

  it('keeps the generate-its-own path as the branch, not the path', () => {
    expect(withData).toContain('else:');
    expect(withData).toContain('roll = subprocess.run');
    expect(withData).toContain('--policy", "expert');
    expect(withData).toContain('if roll.returncode != 0: raise SystemExit(roll.returncode)');
  });

  it('records which branch ran beside the checkpoint, so a number can be traced to its input', () => {
    expect(withData).toContain('record["input"] = source');
    expect(withData).toContain('record["datasetRef"] = "aly/kepler-gen-8f2c1a"');
    expect(withData).toContain('"--run-record", "run.json"');
  });

  it('names the dataset as a data source on the push, which is what mounts it', async () => {
    const bodies: string[] = [];
    const fetcher = (async (_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(typeof init?.body === 'string' ? init.body : '');
      return new Response(JSON.stringify({ ref: '/code/aly/kepler-fit' }), { status: 200 });
    }) as unknown as typeof fetch;
    const driver = new KaggleDriver({
      slug: 'aly/kepler-fit',
      runner: RUNNER,
      trainer: TRAINER,
      dataset: 'aly/kepler-gen-8f2c1a',
      credential: async () => ({ username: 'aly', key: 'KGAT_probe_key_0123456789' }),
      fetch: fetcher,
    });
    await driver.submit(job, '/tmp');
    const push = JSON.parse(bodies[0] ?? '{}') as { datasetDataSources: string[] };
    expect(push.datasetDataSources).toEqual(['aly/kepler-gen-8f2c1a']);
  });

  it('pushes a whole kernel as written when one is given, for a model test (K31)', async () => {
    const bodies: string[] = [];
    const fetcher = (async (_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(typeof init?.body === 'string' ? init.body : '');
      return new Response(JSON.stringify({ ref: '/code/aly/kepler-model-test' }), { status: 200 });
    }) as unknown as typeof fetch;
    const kernelText = 'print("lerobot-eval")\n';
    const driver = new KaggleDriver({
      slug: 'aly/kepler-model-test',
      runner: RUNNER,
      trainer: TRAINER,
      kernelText,
      gpu: true,
      credential: async () => ({ username: 'aly', key: 'KGAT_probe_key_0123456789' }),
      fetch: fetcher,
    });
    await driver.submit(job, '/tmp');
    const push = JSON.parse(bodies[0] ?? '{}') as { text: string; machineShape?: string };
    expect(push.text).toBe(kernelText);
    expect(push.text).not.toContain('train.py');
    expect(push.machineShape).toBe('NvidiaTeslaT4');
  });
});
