// @vitest-environment node
/**
 * The trust root: a DSSE envelope over an in-toto statement, the identity this build is entitled to
 * print, and the structural reason an agent cannot sign.
 *
 * Four things are asserted here and each is a claim the row makes: the pre-authentication encoding is
 * byte for byte DSSE's, a signed statement verifies and a tampered one does not, identity is a pin
 * rather than a certificate, and no source file outside this module can produce a signature.
 */
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createPublicKey, verify } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  ATTESTATION_FILE,
  DSSE_PAYLOAD_TYPE,
  PREDICATE_FIELDS,
  PREDICATE_TYPE,
  STATEMENT_TYPE,
  pae,
  signStatement,
  statementIn,
  statementOf,
  keyId,
  type RecomputeResult,
} from '../src/main/attestation/index.ts';
import { pinKey, pinsFile, readPins, sayIdentity } from '../src/main/attestation/pins.ts';
import { presenceLine, requestHuman } from '../src/main/attestation/presence.ts';
import { newEnvelopeKey } from '../src/main/envelope/index.ts';
import { writeBundle } from '../src/main/bundle/index.ts';
import type { BundleManifest } from '../src/main/bundle/index.ts';
import type { Claim } from '../src/shared/claim.ts';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-attestation-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
  delete process.env['KEPLER_PINNED_KEYS'];
});

const RECOMPUTE: RecomputeResult = {
  ok: true,
  files: 2,
  matched: 2,
  root: 'a'.repeat(64),
  claimId: 'blake3-claim',
  verdict: 'ok',
};

function claim(): Claim {
  return {
    id: 'blake3-claim',
    status: 'complete',
    pins: [{ name: 'policy', value: 'blake3-act', why: 'the policy this number is about' }],
    missing: [],
    interval: '65.4% [61.1%, 69.4%] · wilson-score',
    assisted_by: [],
  } as unknown as Claim;
}

function manifest(): BundleManifest {
  return { version: 1, claimId: 'blake3-claim', root: 'a'.repeat(64), files: [], egress: [], createdAt: '2026-11-26T09:00:00.000Z' };
}

function statement(human = { present: true, how: 'osascript-dialog' }) {
  return statementOf({
    claim: claim(),
    manifest: manifest(),
    recompute: RECOMPUTE,
    signer: 'aly',
    fingerprint: 'aaaa bbbb cccc dddd',
    name: 'bundle',
    human,
  });
}

describe('the pre-authentication encoding', () => {
  it('is DSSE byte for byte, lengths and all', () => {
    const payload = Buffer.from('{"a":1}', 'utf8');
    expect(pae('application/vnd.in-toto+json', payload).toString('utf8')).toBe(
      'DSSEv1 28 application/vnd.in-toto+json 7 {"a":1}',
    );
  });

  it('cannot be forged by concatenation, because the type length is inside the bytes', () => {
    const first = pae('application/vnd.in-toto+json', Buffer.from('{"a":1}', 'utf8'));
    const second = pae('application/vnd.in-toto+js', Buffer.from('on {"a":1}', 'utf8'));
    expect(first.equals(second)).toBe(false);
  });
});

describe('the statement', () => {
  it('names the three facts the row is about, and the layout it carries them in', () => {
    const one = statement();
    expect(one._type).toBe(STATEMENT_TYPE);
    expect(one.predicateType).toBe(PREDICATE_TYPE);
    expect(one.subject[0]?.digest.blake3).toBe(RECOMPUTE.root);
    expect(one.predicate.claim.id).toBe('blake3-claim');
    expect(one.predicate.evidence.root).toBe(RECOMPUTE.root);
    expect(one.predicate.recompute.ok).toBe(true);
    expect(PREDICATE_FIELDS).toEqual(['claim', 'evidence', 'recompute', 'signedBy']);
  });
});

describe('signing and reading a DSSE envelope', () => {
  it('signs the payload, and the signature checks out against the key it names', () => {
    const key = newEnvelopeKey('aly');
    const publicKey = createPublicKey(key.privateKey).export({ format: 'der', type: 'spki' }).toString('base64');
    const envelope = signStatement(statement(), key, publicKey);
    expect(envelope.payloadType).toBe(DSSE_PAYLOAD_TYPE);
    expect(envelope.signatures[0]?.keyid).toBe(keyId(publicKey));

    const payload = Buffer.from(envelope.payload, 'base64');
    const checked = verify(
      null,
      pae(DSSE_PAYLOAD_TYPE, payload),
      createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' }),
      Buffer.from(envelope.signatures[0]!.sig, 'base64'),
    );
    expect(checked).toBe(true);
    const read = statementIn(envelope);
    expect(read.refusal).toBeNull();
    expect(read.statement?.predicate.recompute.files).toBe(2);
  });

  it('refuses a payload edited after signing, because the bytes are what was signed', () => {
    const key = newEnvelopeKey('aly');
    const publicKey = createPublicKey(key.privateKey).export({ format: 'der', type: 'spki' }).toString('base64');
    const envelope = signStatement(statement(), key, publicKey);
    const tampered = JSON.parse(Buffer.from(envelope.payload, 'base64').toString('utf8'));
    tampered.predicate.recompute.ok = false;
    const payload = Buffer.from(JSON.stringify(tampered), 'utf8');
    const checked = verify(
      null,
      pae(DSSE_PAYLOAD_TYPE, payload),
      createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' }),
      Buffer.from(envelope.signatures[0]!.sig, 'base64'),
    );
    expect(checked).toBe(false);
  });

  it('refuses a payload type or a statement type it does not sign', () => {
    const key = newEnvelopeKey('aly');
    const publicKey = createPublicKey(key.privateKey).export({ format: 'der', type: 'spki' }).toString('base64');
    const envelope = signStatement(statement(), key, publicKey);
    expect(statementIn({ ...envelope, payloadType: 'application/json' }).refusal).toContain('payloadType');
    const other = { ...statement(), _type: 'https://in-toto.io/Statement/v0.1' };
    const bad = signStatement(other as never, key, publicKey);
    expect(statementIn(bad).refusal).toContain('statement');
  });
});

describe('the identity this build is entitled to claim', () => {
  it('says unverified for a key nobody recorded, and pins the date when somebody did', () => {
    expect(sayIdentity({ keyId: 'abc123', pin: null })).toBe(
      'signed by abc123 · identity unverified · pin this key to say whose it is',
    );
    const pinned = pinKey(workspace, { keyId: 'abc123', label: 'aly at lab a', fingerprint: 'aaaa', at: '2026-11-20T09:00:00.000Z' });
    expect(sayIdentity({ keyId: 'abc123', pin: pinned })).toBe('signed by abc123 · pinned by you on 2026-11-20');
  });

  it('never says a key is verified, because no CA has been asked about it', () => {
    const pinned = pinKey(workspace, { keyId: 'abc123', label: 'aly', fingerprint: 'aaaa' });
    for (const sentence of [sayIdentity({ keyId: 'abc123', pin: null }), sayIdentity({ keyId: 'abc123', pin: pinned })]) {
      expect(sentence).not.toContain('verified identity');
      expect(sentence).not.toMatch(/\bverified\b/);
      expect(sentence).not.toContain('Apple');
      expect(sentence).not.toContain('trusted');
    }
  });

  it('keeps the first pin date, because trust began when a person first wrote it down', () => {
    const first = pinKey(workspace, { keyId: 'abc', label: 'a', fingerprint: 'f', at: '2026-11-01T00:00:00.000Z' });
    const second = pinKey(workspace, { keyId: 'abc', label: 'a again', fingerprint: 'f', at: '2026-12-01T00:00:00.000Z' });
    expect(second.pinnedAt).toBe(first.pinnedAt);
    expect(readPins(workspace)).toHaveLength(1);
    expect(pinsFile(workspace).endsWith('pinned-keys.json')).toBe(true);
  });
});

describe('the person at the machine', () => {
  it('answers no when there is nobody to ask, and says why', async () => {
    const presence = await requestHuman({ platform: 'linux' });
    // The test runner has no terminal, which is exactly the CI case this must refuse.
    expect(presence.present).toBe(false);
    expect(presence.absent).toContain('a signature made without somebody present records a key rather than a decision');
    expect(presenceLine(presence)).toContain('no person at the machine');
  });

  it('cannot be told to ask nobody from a build a person is using', async () => {
    /**
     * The render's answer is gated on the window being hidden: the variable must be `absent` **and**
     * the process must be an automated render. Hiding is what makes it true — a window nobody can see
     * is a window nobody can answer a dialog on — and a packaged smoke needs it, because otherwise
     * every packaged run puts a real consent dialog on the owner's screen and records whichever
     * button he happens to press. Each half is checked by removing it and watching the machine go
     * back to asking.
     */
    const original = { ...process.env };
    try {
      process.env['KEPLER_PRESENCE'] = 'absent';
      delete process.env['KEPLER_HIDDEN'];
      const shown = await requestHuman({ platform: 'linux' });
      expect(shown.absent).not.toContain('this render asked nobody');

      process.env['KEPLER_HIDDEN'] = '1';
      const render = await requestHuman({ platform: 'linux' });
      expect(render.absent).toContain('this render asked nobody');
      expect(render.present).toBe(false);

      process.env['KEPLER_PRESENCE'] = 'present';
      const stillShown = await requestHuman({ platform: 'linux' });
      expect(stillShown.absent).not.toContain('this render asked nobody');
    } finally {
      process.env = original;
    }
  });

  it('writes the answer into the statement, so a verifier can read it', () => {
    const one = statement({ present: false, how: 'none' });
    expect(one.predicate.signedBy.human.present).toBe(false);
  });
});

describe('one signing path, structurally', () => {
  it('is the attestation module and nowhere else that calls sign', async () => {
    const files: string[] = [];
    const walk = async (relative: string): Promise<void> => {
      for (const entry of await readdirSafe(path.join(root, relative))) {
        const next = `${relative}/${entry.name}`;
        if (entry.isDirectory()) await walk(next);
        else if (/\.(ts|tsx|mjs)$/.test(entry.name)) files.push(next);
      }
    };
    await walk('src');
    const signers: string[] = [];
    for (const file of files) {
      const text = await readFile(path.join(root, file), 'utf8');
      // `sign(` as a call from node:crypto, or an import of it: a second signing path is what this
      // catches, and the envelope's own manifest signature is the one other site that may hold it.
      if (/\bimport\s*\{[^}]*\bsign\b[^}]*\}\s*from\s*['"]node:crypto['"]/.test(text)) signers.push(file);
    }
    expect(signers.sort()).toEqual(['src/main/attestation/index.ts', 'src/main/envelope/index.ts']);
  });
});

describe('a bundle written by the writer', () => {
  it('carries a DSSE attestation, and its payload is signed by the key the manifest names', async () => {
    const claimFile = path.join(workspace, 'claim.json');
    await writeFile(
      claimFile,
      JSON.stringify({
        id: 'blake3-x',
        status: 'complete',
        pins: [{ name: 'p', value: 'v', why: 'w' }],
        missing: [],
        interval: '50% [40%, 60%]',
        assisted_by: [],
      }),
    );
    const evidence = path.join(workspace, 'evidence.json');
    await writeFile(evidence, '{"rows":1}\n');
    const claimBody = JSON.parse(await readFile(claimFile, 'utf8')) as Claim;
    const key = newEnvelopeKey('aly');
    const written = await writeBundle({
      claim: claimBody,
      evidence: [evidence],
      into: path.join(workspace, 'bundle'),
      key,
      human: { present: true, how: 'terminal' },
    });
    const attestation = JSON.parse(await readFile(path.join(written.directory, ATTESTATION_FILE), 'utf8'));
    const read = statementIn(attestation);
    expect(read.refusal).toBeNull();
    expect(read.statement?.predicate.evidence.root).toBe(written.manifest.root);
    expect(read.statement?.predicate.signedBy.human.present).toBe(true);
    expect(read.statement?.predicate.recompute.ok).toBe(true);
  });
});

async function readdirSafe(directory: string): Promise<{ name: string; isDirectory(): boolean }[]> {
  try {
    const { readdir } = await import('node:fs/promises');
    return await readdir(directory, { withFileTypes: true });
  } catch {
    await mkdir(directory, { recursive: true });
    return [];
  }
}

void run;
