// @vitest-environment node
/**
 * The envelope: a signature over the manifest, and the difference between integrity and authorship.
 *
 * A manifest hash proves the files agree with each other. A stranger can rewrite every file, recompute
 * every hash and rewrite the root, and produce a bundle that verifies perfectly against itself — so the
 * question the envelope answers is the one a hash chain cannot: **who wrote this.**
 *
 * Five things are held here: a signed bundle verifies and says "signed, not notarized"; an unsigned
 * bundle is refused by name rather than passed with a note; a manifest edited after signing fails; a
 * signature from another key fails; and the person's key comes from the keychain, created once, never
 * written into the bundle.
 */
import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeBundle, type BundleManifest } from '../src/main/bundle/index.ts';
import { writeClaim } from '../src/main/claim/index.ts';
import {
  ENVELOPE_FILE,
  ENVELOPE_SERVICE,
  envelopeKey,
  fingerprint,
  newEnvelopeKey,
  signManifest,
  signingKey,
  signatureSentence,
  verifyEnvelope,
} from '../src/main/envelope/index.ts';
import type { KeychainRun } from '../src/main/keychain/index.ts';
import type { Claim, ClaimNumber } from '../src/shared/claim.ts';

/** A person at the machine, standing in for the press that writes a bundle in the application. */
const HUMAN = { present: true, how: 'a person at this machine' } as const;

const run = promisify(execFile);

const ROOT = path.resolve(import.meta.dirname, '..');
const VERIFY = path.join(ROOT, 'bin/kepler-verify.mjs');

const number: ClaimNumber = {
  metric: 'success rate',
  successes: 327,
  trials: 500,
  rate: 0.654,
  low: 0.611,
  high: 0.694,
  confidence: 0.95,
  method: 'wilson-score',
  reported: 0.654,
  recomputed: 0.654,
};

let workspace: string;
let evidence: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-envelope-'));
  evidence = path.join(workspace, 'eval_info.json');
  await writeFile(evidence, `${JSON.stringify({ evaluations: [], rmse: 0.31 })}\n`);
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

async function completeClaim(): Promise<Claim> {
  const written = await writeClaim({
    policyHash: 'blake3-policy',
    checkpointHash: 'blake3-checkpoint',
    referenceSetRoot: 'blake3-reference',
    evidenceHash: 'blake3-evidence',
    number,
    design: { pairing: 'single-arm', stopping: 'fixed-horizon', strata: 1, preregistered: true },
    rigDigest: 'blake3-rig',
    assistedBy: null,
    proposals: [],
    into: path.join(workspace, 'claims'),
    writtenAt: '2026-11-26T00:00:00.000Z',
  });
  return written.claim;
}

async function verify(directory: string): Promise<{ code: number; lines: string[] }> {
  try {
    const { stdout } = await run(process.execPath, [VERIFY, directory], { cwd: ROOT });
    return { code: 0, lines: stdout.trim().split('\n') };
  } catch (error) {
    const failed = error as { code: number; stdout: string };
    return { code: failed.code, lines: failed.stdout.trim().split('\n') };
  }
}

describe('the signature itself', () => {
  it('verifies a manifest it signed, and refuses one edited afterwards', () => {
    const key = newEnvelopeKey('somebody');
    const manifest: BundleManifest = {
      version: 1,
      claimId: 'blake3-claim',
      root: 'blake3-root',
      files: [{ path: 'claim.json', hash: 'blake3-one', size: 3 }],
      egress: [],
      createdAt: '2026-11-26T00:00:00.000Z',
    };
    const envelope = signManifest(manifest, key, '2026-11-26T00:00:01.000Z');
    expect(verifyEnvelope(manifest, envelope).ok).toBe(true);

    /** One character in the manifest, and the signature no longer covers it. */
    const edited: BundleManifest = { ...manifest, root: 'blake3-other' };
    const refused = verifyEnvelope(edited, envelope);
    expect(refused.ok).toBe(false);
    expect(refused.reason).toContain('the signature does not cover this manifest');
  });

  it('refuses a signature made by a different key', () => {
    const manifest: BundleManifest = { version: 1, claimId: 'c', root: 'r', files: [], egress: [], createdAt: '2026-11-26T00:00:00.000Z' };
    const signed = signManifest(manifest, newEnvelopeKey('one'));
    const other = signManifest(manifest, newEnvelopeKey('two'));
    const mixed = { ...signed, signature: other.signature };
    expect(verifyEnvelope(manifest, mixed).ok).toBe(false);
  });

  it('names the key its holder would recognise, and never claims a notary', () => {
    const key = newEnvelopeKey('somebody');
    const manifest: BundleManifest = { version: 1, claimId: 'c', root: 'r', files: [], egress: [], createdAt: '2026-11-26T00:00:00.000Z' };
    const envelope = signManifest(manifest, key);
    const sentence = signatureSentence(envelope);
    expect(sentence).toContain(`fingerprint ${fingerprint(envelope.publicKey)}`);
    expect(sentence).toContain('signed, not notarized');
    expect(sentence.toLowerCase()).not.toContain('apple');
    expect(envelope.notarized).toBe(false);
  });
});

describe('a bundle', () => {
  it('carries its signature, verifies, and says it is signed rather than notarized', async () => {
    const claim = await completeClaim();
    const key = newEnvelopeKey('somebody');
    const bundle = await writeBundle({ human: HUMAN, claim, evidence: [evidence], into: path.join(workspace, 'signed'), key });

    const written = JSON.parse(await readFile(path.join(bundle.directory, ENVELOPE_FILE), 'utf8'));
    expect(written.algorithm).toBe('ed25519');
    expect(written.signer).toBe('somebody');
    expect(written.notarized).toBe(false);
    /** The private half never enters the bundle, and neither does anything derived from it. */
    expect(JSON.stringify(written)).not.toContain('private');

    const result = await verify(bundle.directory);
    expect(result.code).toBe(0);
    expect(result.lines.join('\n')).toContain('signed, not notarized');
    expect(result.lines[result.lines.length - 1]).toMatch(/^verdict {2}ok$/);
  });

  it('is refused by name when it carries no signature, rather than passed for being self-consistent', async () => {
    const claim = await completeClaim();
    const bundle = await writeBundle({ human: HUMAN, claim, evidence: [evidence], into: path.join(workspace, 'unsigned'), key: newEnvelopeKey('somebody') });
    await rm(path.join(bundle.directory, ENVELOPE_FILE));

    const result = await verify(bundle.directory);
    expect(result.code).toBe(1);
    expect(result.lines.join('\n')).toContain('this bundle is unsigned');
    expect(result.lines[result.lines.length - 1]).toMatch(/^verdict {2}refused:/);
  });

  it('is refused when the manifest was rewritten after it was signed', async () => {
    const claim = await completeClaim();
    const bundle = await writeBundle({ human: HUMAN, claim, evidence: [evidence], into: path.join(workspace, 'edited'), key: newEnvelopeKey('somebody') });

    /** A stranger who recomputes the root to match their own edit still cannot re-sign it. */
    const manifest = JSON.parse(await readFile(path.join(bundle.directory, 'bundle.json'), 'utf8'));
    manifest.files[0].hash = 'blake3-something-else';
    await writeFile(path.join(bundle.directory, 'bundle.json'), `${JSON.stringify(manifest, null, 2)}\n`);

    const result = await verify(bundle.directory);
    expect(result.code).toBe(1);
    expect(result.lines.join('\n')).toContain('the signature does not cover this manifest');
  });
});

describe('the key a person holds', () => {
  /** An in-memory `security`, keyed the way the real one keys an item: service and account. */
  function fakeKeychain(): { run: KeychainRun; items: Map<string, string> } {
    const items = new Map<string, string>();
    const runner: KeychainRun = async (args, input) => {
      if (args[0] === '-i') {
        const words = (input ?? '').trim().split(' ');
        const word = (name: string): string => (words[words.indexOf(name) + 1] ?? '').replace(/^"|"$/g, '');
        items.set(word('-s'), word('-w'));
        return { code: 0, stdout: '', stderr: '' };
      }
      const service = args[args.indexOf('-s') + 1] ?? '';
      const here = items.get(service);
      if (args[0] === 'find-generic-password') {
        if (here === undefined) return { code: 44, stdout: '', stderr: 'not found' };
        /** The real tool prints attributes without `-w` and the secret with it. */
        return args.includes('-w')
          ? { code: 0, stdout: `${here}\n`, stderr: '' }
          : { code: 0, stdout: `    "acct"<blob>="somebody"\n`, stderr: '' };
      }
      if (args[0] === 'delete-generic-password') {
        const had = items.delete(service);
        return { code: had ? 0 : 44, stdout: '', stderr: '' };
      }
      return { code: 0, stdout: '', stderr: '' };
    };
    return { run: runner, items };
  }

  it('falls back to a 0600 key file where there is no login keychain, and keeps the same key', async () => {
    const folder = path.join(workspace, 'nokeychain');
    await mkdir(folder, { recursive: true });
    const file = path.join(folder, 'envelope-key');
    const saved = process.env['KEPLER_ENVELOPE_KEY_FILE'];
    process.env['KEPLER_ENVELOPE_KEY_FILE'] = file;
    try {
      const first = await signingKey({ signer: 'somebody', platform: 'linux' });
      const second = await signingKey({ signer: 'somebody', platform: 'linux' });

      /** The sentence names the file and says what protects it, rather than calling it a keychain. */
      expect(first.note).toContain(file);
      expect(first.note).toContain('only its owner can read');
      expect((await stat(file)).mode & 0o777).toBe(0o600);
      const manifest: BundleManifest = { version: 1, claimId: 'c', root: 'r', files: [], egress: [], createdAt: '2026-11-26T00:00:00.000Z' };
      expect(signManifest(manifest, second.key).publicKey).toBe(signManifest(manifest, first.key).publicKey);
    } finally {
      if (saved === undefined) delete process.env['KEPLER_ENVELOPE_KEY_FILE'];
      else process.env['KEPLER_ENVELOPE_KEY_FILE'] = saved;
    }
  });

  it('refuses a key file anybody can read instead of using it', async () => {
    const folder = path.join(workspace, 'loose');
    await mkdir(folder, { recursive: true });
    const file = path.join(folder, 'envelope-key');
    await writeFile(file, 'not-a-key', { mode: 0o600 });
    await chmod(file, 0o644);
    const saved = process.env['KEPLER_ENVELOPE_KEY_FILE'];
    process.env['KEPLER_ENVELOPE_KEY_FILE'] = file;
    try {
      await expect(signingKey({ signer: 'somebody', platform: 'linux' })).rejects.toThrow(/readable by others .*chmod 600/);
    } finally {
      if (saved === undefined) delete process.env['KEPLER_ENVELOPE_KEY_FILE'];
      else process.env['KEPLER_ENVELOPE_KEY_FILE'] = saved;
    }
  });

  it('is created once and comes back the same on the second ask', async () => {
    const keychain = fakeKeychain();
    const first = await envelopeKey({ signer: 'somebody', run: keychain.run });
    const second = await envelopeKey({ signer: 'somebody', run: keychain.run });

    expect(keychain.items.size).toBe(1);
    expect(keychain.items.has(ENVELOPE_SERVICE)).toBe(true);
    /** Same key, so a bundle signed yesterday and one signed today carry the same fingerprint. */
    const one = signManifest({ version: 1, claimId: 'c', root: 'r', files: [], egress: [], createdAt: '2026-11-26T00:00:00.000Z' }, first);
    const two = signManifest({ version: 1, claimId: 'c', root: 'r', files: [], egress: [], createdAt: '2026-11-26T00:00:00.000Z' }, second);
    expect(two.publicKey).toBe(one.publicKey);
  });
});
