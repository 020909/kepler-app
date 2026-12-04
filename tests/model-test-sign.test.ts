// @vitest-environment node
/**
 * Signing a model test (K31 Task 1.9): the bundle verifies with the real `bin/kepler-verify.mjs`,
 * offline, and stops verifying when one byte of LeRobot's own result changes. An unverified pair is
 * refused before anything is written.
 */
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildEvalKernel, readKernelSources, type KernelSources } from '../src/main/model-test/kernel.ts';
import { signModelTest } from '../src/main/model-test/sign.ts';
import { verifierOpinion } from '../src/main/verifier/index.ts';
import { benchmarkById } from '../src/shared/model-test.ts';

const ROOT = path.join(__dirname, '..');
const FAKE = path.join(ROOT, 'fixtures', 'model-test', 'fake-lerobot');
const VERIFIER = path.join(ROOT, 'bin', 'kepler-verify.mjs');
const KEY = { signer: 'tester', privateKey: generateKeyPairSync('ed25519').privateKey };
const HUMAN = { present: true, how: 'test' };
let sources: KernelSources;
beforeAll(async () => {
  sources = await readKernelSources(path.join(ROOT, 'sim'));
});

function finishedRun(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-sign-'));
  const job = buildEvalKernel(
    {
      runId: 'mt-sign-0001',
      models: [{ label: 'a', id: 'lerobot/fake_a', revision: '1'.repeat(40), renameMap: {} }],
      benchmark: benchmarkById('libero-spatial')!,
      episodesPerTask: 6,
      seed: 1000,
      extras: ['evaluation', 'libero'],
    },
    sources,
  );
  writeFileSync(path.join(folder, 'kernel.py'), job);
  const out = path.join(folder, 'out');
  const done = spawnSync('python3', [path.join(folder, 'kernel.py')], {
    env: { ...process.env, PYTHONPATH: FAKE, FAKE_TASKS: '5', KEPLER_OUT: out, KEPLER_WORK: path.join(folder, 'work'), KEPLER_SKIP_INSTALL: '1', KEPLER_PYTHON: 'python3' },
    encoding: 'utf8',
  });
  if (done.status !== 0) throw new Error(done.stderr);
  return out;
}

describe('signing a model test', () => {
  it('writes a complete claim and a bundle the offline verifier passes', async () => {
    const folder = finishedRun();
    const signed = await signModelTest({ folder, verified: true, key: KEY, human: HUMAN, verifier: VERIFIER, now: new Date('2026-12-04T20:00:00Z') });
    expect(signed.signed, signed.sentence).toBe(true);
    expect(signed.verdict).toMatch(/verdict\s+ok$/);
    expect(signed.line).toBe('Signed · verifies');
    expect(signed.sentence).toMatch(/not that the job ran the model/);
    const evidence = JSON.parse(readFileSync(path.join(folder, 'claims', 'model-test-a.evidence.json'), 'utf8')) as {
      model: { revision: string };
      lerobot: string;
      episodes: unknown[];
    };
    expect(evidence.model.revision).toBe('1'.repeat(40));
    expect(evidence.lerobot).toBe('0.7.0');
    expect(evidence.episodes).toHaveLength(30);
  }, 60_000);

  it('stops verifying when one byte of LeRobot’s own result changes in the bundle', async () => {
    const folder = finishedRun();
    const signed = await signModelTest({ folder, verified: true, key: KEY, human: HUMAN, verifier: VERIFIER });
    const bundle = signed.bundle!;
    const find = (dir: string): string | null => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          const inside = find(full);
          if (inside !== null) return inside;
        } else if (entry.name === 'eval_info.json') return full;
      }
      return null;
    };
    const file = find(bundle);
    expect(file !== null && existsSync(file)).toBe(true);
    const bytes = readFileSync(file!);
    bytes[2] = bytes[2]! ^ 1;
    writeFileSync(file!, bytes);
    const opinion = await verifierOpinion(VERIFIER, bundle);
    expect(opinion.verdict ?? opinion.refused ?? '').not.toMatch(/verdict\s+ok$/);
  }, 60_000);

  it("refuses an unverified pair and writes nothing (D4)", async () => {
    const folder = finishedRun();
    const signed = await signModelTest({ folder, verified: false, key: KEY, human: HUMAN, verifier: VERIFIER });
    expect(signed.signed).toBe(false);
    expect(signed.line).toBe("Unverified setups can't be signed");
    expect(existsSync(path.join(folder, 'bundle'))).toBe(false);
  });
});
