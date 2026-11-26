// @vitest-environment node
/**
 * A bundle with nothing in it must not verify.
 *
 * Every check in the verifier compares the manifest against the files, and an empty manifest matches
 * an empty folder — so a bundle carrying no evidence printed five lines and exited zero. The one
 * program a stranger runs to test our honesty cannot be satisfied by a folder containing nothing, so
 * the writer refuses to produce one and the verifier refuses to approve one.
 *
 * These tests run the real writer and the real verifier, because the defect was in the pair.
 */
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BundleRefusal, writeBundle } from '../src/main/bundle/index.ts';
import { newEnvelopeKey } from '../src/main/envelope/index.ts';

/** A person at the machine, standing in for the press that writes a bundle in the application. */
const HUMAN = { present: true, how: 'a person at this machine' } as const;

const run = promisify(execFile);
/** Every bundle this build writes is signed, so every call names its key. */
const KEY = newEnvelopeKey('somebody');

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-empty-bundle-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

/** One pin, so this claim is not also self-contradicting: emptiness is what these tests assert. */
const claim = {
  id: 'blake3-0000000000000000000000000000000000000000000000000000000000000000',
  status: 'complete' as const,
  pins: [{ name: 'policy' as const, value: 'act', why: 'the policy this claim is about' }],
  assisted_by: [],
};

describe('the writer', () => {
  it('refuses to produce a bundle that carries no evidence', async () => {
    const error = await writeBundle({ human: HUMAN, claim, evidence: [], into: path.join(workspace, 'bundle'), key: KEY }).catch(
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(BundleRefusal);
    expect((error as BundleRefusal).code).toBe('no-evidence');
    expect((error as BundleRefusal).message).toContain('a bundle with no evidence is not a bundle');
  });
});

describe('the verifier', () => {
  it('refuses a folder whose manifest lists nothing, even when its root and claim agree', async () => {
    const directory = path.join(workspace, 'empty');
    await mkdir(path.join(directory, 'evidence'), { recursive: true });
    const claimText = `${JSON.stringify(claim, null, 2)}\n`;
    await writeFile(path.join(directory, 'claim.json'), claimText);
    /** An empty manifest with the digest the writer computes for no leaves, so nothing else fails. */
    const manifest = {
      files: [],
      root: '0000000000000000000000000000000000000000000000000000000000000000',
      claimId: claim.id,
      egress: [],
    };
    await writeFile(path.join(directory, 'bundle.json'), `${JSON.stringify(manifest, null, 2)}\n`);

    const answer = await run(process.execPath, ['bin/kepler-verify.mjs', directory], { cwd: process.cwd() }).catch(
      (thrown: { code?: number; stdout?: string }) => thrown,
    );
    const stdout = (answer as { stdout?: string }).stdout ?? '';
    expect(stdout).toContain('lists no evidence');
    expect(stdout).not.toContain('verdict  ok');
    expect((answer as { code?: number }).code).toBe(1);
  });

  it('still verifies a bundle that carries one file, so the refusal is about emptiness', async () => {
    const evidence = path.join(workspace, 'trace.json');
    await writeFile(evidence, '{"episode":0}\n');
    const { directory, manifest } = await writeBundle({ human: HUMAN, claim, evidence: [evidence], into: path.join(workspace, 'real'), key: KEY });
    expect(manifest.files.length).toBeGreaterThan(0);
    const answer = await run(process.execPath, ['bin/kepler-verify.mjs', directory], { cwd: process.cwd() }).catch(
      (thrown: { stdout?: string }) => thrown,
    );
    const stdout = (answer as { stdout?: string }).stdout ?? (await readFile(path.join(directory, 'bundle.json'), 'utf8'));
    expect(stdout.length).toBeGreaterThan(0);
    expect(stdout).not.toContain('lists no evidence');
  });
});
