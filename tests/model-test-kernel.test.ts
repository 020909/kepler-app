// @vitest-environment node
/**
 * The Kaggle job a model test becomes (K31 Task 1.3), built and then run here end to end against
 * the LeRobot stand-in (`fixtures/model-test/fake-lerobot`), with the install skipped. What a real
 * T4 adds (the install, CUDA, MuJoCo) is exercised by the probe and the M1 checkpoint run.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildEvalKernel, kernelConfig, readKernelSources, type KernelSources, type KernelSpec } from '../src/main/model-test/kernel.ts';
import { benchmarkById } from '../src/shared/model-test.ts';

const ROOT = path.join(__dirname, '..');
const FAKE = path.join(ROOT, 'fixtures', 'model-test', 'fake-lerobot');
const COMMIT_A = '1'.repeat(40);
const COMMIT_B = '2'.repeat(40);
const libero = benchmarkById('libero-spatial')!;

let sources: KernelSources;
beforeAll(async () => {
  sources = await readKernelSources(path.join(ROOT, 'sim'));
});

const single: KernelSpec = {
  runId: 'mt-single-0001',
  models: [{ label: 'a', id: 'lerobot/fake_a', revision: COMMIT_A, renameMap: { 'observation.images.image': 'observation.images.camera1' } }],
  benchmark: libero,
  episodesPerTask: 5,
  seed: 1000,
  extras: ['evaluation', 'smolvla', 'libero'],
};

interface Receipt {
  status: string;
  reason?: string;
  episodesPerTask: number;
  stop: { episodesPerTask: number; budget: number; side: string } | null;
  rounds: { episodesPerTask: number; reading: { wins: number; losses: number; decided: boolean } | null }[];
  steps: { name: string; argv: string[]; code: number | string }[];
}

interface EpisodeRow {
  label: string;
  task_id: number;
  seed: number;
  success: boolean;
  video: string | null;
}

function runKernel(spec: KernelSpec, skills: Record<string, string> = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-kernel-'));
  const kernel = path.join(folder, 'kernel.py');
  writeFileSync(kernel, buildEvalKernel(spec, sources));
  const out = path.join(folder, 'out');
  const run = spawnSync('python3', [kernel], {
    env: {
      ...process.env,
      PYTHONPATH: FAKE,
      KEPLER_OUT: out,
      KEPLER_WORK: path.join(folder, 'work'),
      KEPLER_SKIP_INSTALL: '1',
      KEPLER_PYTHON: 'python3',
      ...skills,
    },
    encoding: 'utf8',
  });
  const receipt = JSON.parse(readFileSync(path.join(out, 'run.json'), 'utf8')) as Receipt;
  const rows = (JSON.parse(readFileSync(path.join(out, 'kepler_episodes.json'), 'utf8')) as { rows: EpisodeRow[] }).rows;
  const manifest = JSON.parse(readFileSync(path.join(out, 'artefact.json'), 'utf8')) as {
    layout: string;
    entries: { path: string; bytes: number; digest: string }[];
  };
  return { run, out, receipt, rows, manifest };
}

describe('building the job', () => {
  it('fills the four values once and stays valid Python', () => {
    const text = buildEvalKernel(single, sources);
    expect(text).not.toMatch(/__KEPLER_(CONFIG|DRIVER|SEQ|AUDIT)__/);
    const parsed = spawnSync('python3', ['-c', 'import ast,sys; ast.parse(sys.stdin.read())'], { input: text, encoding: 'utf8' });
    expect(parsed.status, parsed.stderr).toBe(0);
  });

  it('pins the model to its commit and the run to LeRobot 0.7.0 on Python 3.12', () => {
    const config = kernelConfig(single);
    expect(config).toMatchObject({ pin: '0.7.0', python: '3.12', roundSize: 5, confidence: null });
    expect((config['models'] as { revision: string }[])[0]?.revision).toBe(COMMIT_A);
  });

  it('refuses anything typed that is not in the Hub shape, before a job exists', () => {
    const attempts: KernelSpec[] = [
      { ...single, models: [{ ...single.models[0]!, id: 'lerobot/x"); import os; ("' }] },
      { ...single, models: [{ ...single.models[0]!, revision: 'main' }] },
      { ...single, models: [{ ...single.models[0]!, renameMap: { 'observation.images.image': 'x"); os.system("id' } }] },
      { ...single, episodesPerTask: 51 },
      { ...single, extras: ['libero]; rm -rf /'] },
    ];
    for (const spec of attempts) expect(() => buildEvalKernel(spec, sources)).toThrow(/no job was built/);
  });
});

describe('running the job against the LeRobot stand-in', () => {
  it('writes one row per episode, keeps failures on video with three successes, and declares every file', () => {
    const { run, out, receipt, rows, manifest } = runKernel(single);
    expect(run.status, run.stderr).toBe(0);
    expect(receipt.status).toBe('done');
    expect(rows).toHaveLength(10);
    const command = receipt.steps.find((entry) => entry.name.startsWith('eval-a'))!.argv;
    expect(command).toContain(`--policy.pretrained_revision=${COMMIT_A}`);
    expect(command).toContain('--env.task=libero_spatial');
    expect(command.some((arg) => arg.startsWith('--rename_map='))).toBe(true);

    const kept = rows.filter((row) => row.video !== null);
    expect(kept.filter((row) => !row.success)).toHaveLength(rows.filter((row) => !row.success).length);
    expect(kept.filter((row) => row.success)).toHaveLength(3);
    for (const row of rows) {
      if (row.video !== null) expect(existsSync(path.join(out, row.video))).toBe(true);
    }
    expect(manifest.layout).toBe('kepler-model-test');
    for (const entry of manifest.entries) {
      const bytes = readFileSync(path.join(out, entry.path));
      expect(entry.bytes).toBe(bytes.byteLength);
      expect(entry.digest).toBe(`sha256:${createHash('sha256').update(bytes).digest('hex')}`);
    }
    expect(manifest.entries.map((entry) => entry.path)).toEqual(expect.arrayContaining(['run.json', 'kepler_episodes.json']));
  });

  it('runs a comparison in rounds on the same seeds and stops itself once the answer is clear', () => {
    const compare: KernelSpec = {
      ...single,
      runId: 'mt-compare-0001',
      models: [
        { label: 'a', id: 'lerobot/fake_a', revision: COMMIT_A, renameMap: {} },
        { label: 'b', id: 'lerobot/fake_b', revision: COMMIT_B, renameMap: {} },
      ],
      episodesPerTask: 50,
    };
    const { receipt, rows } = runKernel(compare, { FAKE_SKILL_fake_a: '3', FAKE_SKILL_fake_b: '1000' });
    expect(receipt.status).toBe('done');
    expect(receipt.stop).not.toBeNull();
    expect(receipt.stop!.side).toBe('ahead');
    expect(receipt.stop!.episodesPerTask).toBeLessThan(50);
    expect(receipt.episodesPerTask).toBe(receipt.stop!.episodesPerTask);
    const seeds = (label: string) => rows.filter((row) => row.label === label).map((row) => `${String(row.task_id)}/${String(row.seed)}`).sort();
    expect(seeds('a')).toEqual(seeds('b'));
    expect(receipt.rounds.every((round) => round.reading !== null)).toBe(true);
  });

  it('records a failed evaluation with its reason and still writes the receipt and manifest', () => {
    const { run, receipt, manifest } = runKernel(single, { FAKE_LEROBOT_VERSION: '0.6.1' });
    expect(run.status).toBe(0);
    expect(receipt.status).toBe('failed');
    expect(receipt.reason).toBe('lerobot/fake_a failed in round 0');
    expect(manifest.entries.some((entry) => entry.path.startsWith('logs/eval-a-0'))).toBe(true);
  });
});

describe('a policy server that asks for a token', () => {
  const TOKEN = 'not-a-real-token-0123456789';
  const gym = benchmarkById('gym:kepler-toy-env/KeplerReach-v0')!;
  /** A served model, as the Hub-shape checks allow it: no commit because there are no weights. */
  const served: KernelSpec = {
    ...single,
    runId: 'mt-served-0001',
    models: [
      {
        label: 'a',
        id: 'served:openpi:ws://127.0.0.1:18781',
        revision: '',
        renameMap: {},
        served: { protocol: 'openpi', url: 'ws://127.0.0.1:18781', obsMap: { 'observation/state': 'agent_pos' }, apiToken: TOKEN },
      },
    ],
    benchmark: gym,
  };

  it('carries the token into the job, and the kernel keeps it in the list it forwards', () => {
    const config = kernelConfig(served) as { models: { served: { apiToken?: string } }[] };
    expect(config.models[0]?.served.apiToken).toBe(TOKEN);
    /**
     * Carrying it in the config was never the whole bug: the kernel builds the driver's policy
     * object from a whitelist, and the token was missing from that list. The list is the fix.
     */
    expect(buildEvalKernel(served, sources)).toMatch(/"nest", "apiToken"/);
  });

  it('refuses a token that is not one printable line, by name', () => {
    const broken = {
      ...served,
      models: [{ ...served.models[0]!, served: { ...served.models[0]!.served!, apiToken: 'two\nlines' } }],
    };
    expect(() => buildEvalKernel(broken, sources)).toThrow(/one line of printable characters/);
  });

  it('fails by name when a served model has no simulator, and never writes the token into the receipt', () => {
    /** A request with no gymnasium simulator cannot be stepped at all; it used to raise a missing key. */
    const { gym: _dropped, ...noGym } = gym;
    const { run, receipt, out } = runKernel({ ...served, benchmark: noGym });
    expect(run.status, run.stderr).toBe(0);
    expect(receipt.status).toBe('failed');
    expect(receipt.reason).toMatch(/gymnasium simulator/);
    /** No round ran, so no evaluation step was even attempted. */
    expect(receipt.steps.filter((step) => step.name.startsWith('eval-'))).toEqual([]);
    /**
     * run.json is downloaded to the person's machine and attached to reports, so the credential
     * that went into the job is not one the job may write back out.
     */
    const written = readFileSync(path.join(out, 'run.json'), 'utf8');
    expect(written).not.toContain(TOKEN);
    expect(written).toContain('redacted');
  });
});
