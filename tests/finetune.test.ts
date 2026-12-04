// @vitest-environment node
/**
 * M3: fine-tune a base model on a few demonstrations, then test base and fine-tuned on the same seeds
 * in the same job. Run here against the LeRobot stand-in (its trainer logs `step:… loss:…` and writes
 * checkpoints/last/pretrained_model the way 0.7.0's does).
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildEvalKernel, readKernelSources, type KernelSources, type KernelSpec } from '../src/main/model-test/kernel.ts';
import { compareModelTests } from '../src/main/model-test/score.ts';
import { benchmarkById } from '../src/shared/model-test.ts';

const ROOT = path.join(__dirname, '..');
const FAKE = path.join(ROOT, 'fixtures', 'model-test', 'fake-lerobot');
let sources: KernelSources;
beforeAll(async () => {
  sources = await readKernelSources(path.join(ROOT, 'sim'));
});

const spec: KernelSpec = {
  runId: 'mt-finetune-0001',
  models: [{ label: 'a', id: 'lerobot/smolvla_base', revision: '5'.repeat(40), renameMap: {} }],
  benchmark: benchmarkById('libero-spatial')!,
  episodesPerTask: 40,
  seed: 1000,
  extras: ['evaluation', 'smolvla', 'libero', 'training'],
  train: { dataset: 'lerobot/libero', episodes: [0, 1, 2, 3, 4], steps: 500, batchSize: 8 },
};

function run(job: KernelSpec, env: Record<string, string>): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-finetune-'));
  writeFileSync(path.join(folder, 'k.py'), buildEvalKernel(job, sources));
  const out = path.join(folder, 'out');
  const done = spawnSync('python3', [path.join(folder, 'k.py')], {
    env: { ...process.env, PYTHONPATH: FAKE, FAKE_TASKS: '4', KEPLER_OUT: out, KEPLER_WORK: path.join(folder, 'w'), KEPLER_SKIP_INSTALL: '1', KEPLER_PYTHON: 'python3', ...env },
    encoding: 'utf8',
  });
  if (done.status !== 0) throw new Error(done.stderr);
  return out;
}

describe('fine-tune, then test', () => {
  it('trains with LeRobot’s trainer on the chosen demonstrations and keeps the loss curve', () => {
    const out = run(spec, { FAKE_SKILL_smolvla_base: '3', FAKE_SKILL_pretrained_model: '1000' });
    const receipt = JSON.parse(readFileSync(path.join(out, 'run.json'), 'utf8')) as {
      status: string;
      training: { dataset: string; episodes: number[]; curve: { step: number; loss: number }[] };
      steps: { name: string; argv: string[] }[];
    };
    expect(receipt.status).toBe('done');
    expect(receipt.training.dataset).toBe('lerobot/libero');
    expect(receipt.training.curve.length).toBeGreaterThanOrEqual(4);
    expect(receipt.training.curve.at(-1)!.loss).toBeLessThan(receipt.training.curve[0]!.loss);
    const train = receipt.steps.find((entry) => entry.name === 'train')!.argv;
    expect(train).toContain('--dataset.episodes=[0, 1, 2, 3, 4]');
    expect(train).toContain('--policy.push_to_hub=false');
    expect(JSON.parse(readFileSync(path.join(out, 'checkpoint', 'config.json'), 'utf8'))).toMatchObject({ type: 'smolvla' });
  });

  it('tests the base and the fine-tuned checkpoint on the same episodes and names the winner', async () => {
    const out = run(spec, { FAKE_SKILL_smolvla_base: '3', FAKE_SKILL_pretrained_model: '1000' });
    const result = await compareModelTests({ folder: out, label: 'a' }, { folder: out, label: 'b' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.second.modelId).toBe('lerobot/smolvla_base fine-tuned');
    expect(result.line).toMatch(/^smolvla_base fine-tuned is better/);
  });

  it('records a failed fine-tune with its log and tests nothing', () => {
    const broken = { ...spec, runId: 'mt-finetune-0002' };
    const out = run(broken, { PYTHONPATH: '/nowhere' });
    const receipt = JSON.parse(readFileSync(path.join(out, 'run.json'), 'utf8')) as { status: string; reason: string };
    expect(receipt).toMatchObject({ status: 'failed', reason: 'fine-tuning failed; its log is logs/train.txt' });
  });

  it('refuses a fine-tune spec that is out of shape', () => {
    expect(() => buildEvalKernel({ ...spec, train: { ...spec.train!, dataset: 'not a dataset' } }, sources)).toThrow(/not a Hugging Face dataset id/);
    expect(() => buildEvalKernel({ ...spec, train: { ...spec.train!, steps: 5 } }, sources)).toThrow(/10 to 200,000/);
  });
});
