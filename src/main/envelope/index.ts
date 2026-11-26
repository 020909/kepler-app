/**
 * The envelope: who wrote this bundle, proved by a key rather than by a hash chain.
 *
 * A manifest hash proves the files agree with each other. It says nothing about who wrote them: a
 * stranger can edit every file, recompute every hash, rewrite the root and produce a bundle that
 * verifies perfectly against itself. That is the difference between integrity and authorship, and it
 * is the one a claim carried between two people actually needs.
 *
 * So the manifest is signed with **Ed25519**, and the private key lives in the login keychain where
 * the person's own key belongs — not in the bundle, not in the profile, not in a file this build
 * writes. The public key travels inside the bundle, which is what lets `kepler verify` check the
 * signature on a machine that has never met us.
 *
 * What this is not: Apple's notary. A self-signed envelope proves the bundle came from the holder of
 * that key, and it says nothing about whether macOS will open the application that wrote it. Every
 * sentence this module prints says so, because a signature that gets quietly upgraded to
 * "verified by Apple" in a person's head is worse than no signature at all.
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import path from 'node:path';
import { readSecret, writeSecret, type KeychainRun } from '../keychain/index.ts';
import type { BundleManifest } from '../bundle/index.ts';

/** The signature file inside a bundle. */
export const ENVELOPE_FILE = 'envelope.json';

/** The keychain item: the person's signing key, one per machine user. */
export const ENVELOPE_SERVICE = 'kepler-envelope-key';

/**
 * What is signed. A domain separator, so a signature made over a manifest can never be replayed as a
 * signature over some other document that happens to canonicalise the same way.
 */
export const ENVELOPE_DOMAIN = 'kepler-envelope-v1\n';

export interface EnvelopeSignature {
  readonly version: 1;
  readonly algorithm: 'ed25519';
  /** The public key, base64 SPKI DER: what a stranger needs and nothing more. */
  readonly publicKey: string;
  /** Base64 over the domain separator and the manifest's canonical JSON. */
  readonly signature: string;
  /** The machine user whose keychain holds the private half. */
  readonly signer: string;
  readonly signedAt: string;
  /** Always false in this build. A field rather than an omission, because an omission reads as unknown. */
  readonly notarized: false;
}

/** A signing key: the private half, which never leaves this process except into the keychain. */
export interface EnvelopeKey {
  readonly signer: string;
  readonly privateKey: KeyObject;
}

/** Sorted keys at every depth, because the verifier has to reproduce these bytes exactly. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`);
  return `{${entries.join(',')}}`;
}

/** The bytes a signature covers: the domain separator and the manifest, in canonical form. */
export function signedBytes(manifest: BundleManifest): Buffer {
  return Buffer.from(`${ENVELOPE_DOMAIN}${canonicalJson(manifest)}`, 'utf8');
}

/** A short name for a key, so a person can tell two of theirs apart without reading base64. */
export function fingerprint(publicKey: string): string {
  const hex = createHash('sha256').update(Buffer.from(publicKey, 'base64')).digest('hex');
  return hex.slice(0, 16).replace(/(.{4})(?=.)/g, '$1 ');
}

/** Sign a manifest. The private key stays here; only the signature leaves. */
export function signManifest(manifest: BundleManifest, key: EnvelopeKey, signedAt = new Date().toISOString()): EnvelopeSignature {
  const publicKey = createPublicKey(key.privateKey).export({ format: 'der', type: 'spki' }).toString('base64');
  return {
    version: 1,
    algorithm: 'ed25519',
    publicKey,
    signature: sign(null, signedBytes(manifest), key.privateKey).toString('base64'),
    signer: key.signer,
    signedAt,
    notarized: false,
  };
}

/**
 * Check a signature over a manifest, against the public key the envelope carries.
 *
 * Three things can be wrong and each says which: the envelope names a different algorithm, the
 * public key is malformed, or the signature does not cover these bytes. Everything else — whether
 * the signer is anybody a person should trust — is not a question cryptography can answer, and this
 * function does not pretend to.
 */
export function verifyEnvelope(manifest: BundleManifest, envelope: EnvelopeSignature): { ok: boolean; reason: string | null } {
  if (envelope.algorithm !== 'ed25519') {
    return { ok: false, reason: `the envelope says its algorithm is ${String(envelope.algorithm)}, and this build only knows ed25519` };
  }
  let key: KeyObject;
  try {
    key = createPublicKey({ key: Buffer.from(envelope.publicKey, 'base64'), format: 'der', type: 'spki' });
  } catch (error) {
    return { ok: false, reason: `the envelope's public key does not parse: ${error instanceof Error ? error.message : String(error)}` };
  }
  const covered = verify(null, signedBytes(manifest), key, Buffer.from(envelope.signature, 'base64'));
  if (!covered) {
    return {
      ok: false,
      reason: 'the signature does not cover this manifest: either the manifest was edited after signing, or it was signed by a different key',
    };
  }
  return { ok: true, reason: null };
}

/** The sentence a surface may print. Never "notarized", never "trusted", never "Apple". */
export function signatureSentence(envelope: EnvelopeSignature): string {
  return `signed with an Ed25519 key ${envelope.signer} holds, fingerprint ${fingerprint(envelope.publicKey)}, on ${envelope.signedAt} — signed, not notarized`;
}

/** A fresh key that is not in any keychain. For a test, and for a demonstration of what signing is. */
export function newEnvelopeKey(signer = userInfo().username): EnvelopeKey {
  return { signer, privateKey: generateKeyPairSync('ed25519').privateKey };
}

/**
 * Where the key lives on a machine with no login keychain: a file only its owner can read.
 *
 * Overridable, because a harness wants its own rather than the person's.
 */
export function keyFile(): string {
  return process.env['KEPLER_ENVELOPE_KEY_FILE'] ?? path.join(homedir(), '.kepler', 'envelope-key');
}

const KEY_FILE_NOTE = (file: string): string =>
  `this machine has no login keychain, so the key is the file ${file}, which only its owner can read — weaker than a keychain, and named rather than hidden`;

/**
 * The key store on a machine with no OS keychain: `0600`, in the person's own folder.
 *
 * Weaker than the keychain in exactly one way — file permissions are enforced by the filesystem rather
 * than by an OS that asks before handing a key over — and the sentence this returns says so instead of
 * pretending the two are equivalent. A file somebody else can read is **refused**, because a key store
 * anyone can copy is not a key store and quietly using it would be the worse failure.
 */
function fileKey(signer: string): { key: EnvelopeKey; note: string } {
  const file = keyFile();
  if (!existsSync(file)) {
    const { privateKey } = generateKeyPairSync('ed25519');
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'), { mode: 0o600 });
    chmodSync(file, 0o600);
    return { key: { signer, privateKey }, note: KEY_FILE_NOTE(file) };
  }
  const mode = statSync(file).mode & 0o777;
  if ((mode & 0o077) !== 0) {
    throw new Error(`the key file ${file} is readable by others (mode ${mode.toString(8)}), so it is not a key store: chmod 600 it`);
  }
  const encoded = readFileSync(file, 'utf8').trim();
  if (encoded === '') throw new Error(`the key file ${file} is empty, so there is no key to sign with`);
  const privateKey = createPrivateKey({ key: Buffer.from(encoded, 'base64'), format: 'der', type: 'pkcs8' });
  return { key: { signer, privateKey }, note: KEY_FILE_NOTE(file) };
}

/**
 * The key this machine can sign with.
 *
 * On macOS that is the person's own, from the login keychain, where the OS asks before it hands a key
 * over. A Linux runner has no keychain, and a rehearsal that could not write its own bundle there would
 * be a test of the machine rather than of the product, so it falls back to a `0600` key file and **says
 * so**: the key persists, so authorship is stable across bundles, and the sentence states what protects
 * it rather than implying it is a keychain.
 */
export async function signingKey(
  options: { readonly signer?: string; readonly run?: KeychainRun; readonly platform?: NodeJS.Platform } = {},
): Promise<{ key: EnvelopeKey; note: string | null }> {
  const signer = options.signer ?? userInfo().username;
  if ((options.platform ?? process.platform) === 'darwin') return { key: await envelopeKey({ ...options, signer }), note: null };
  return fileKey(signer);
}

/**
 * The key this machine user signs with, from the login keychain, created the first time it is asked
 * for. One item per user: two bundles signed on this machine are signed by the same key, which is what
 * lets a person recognise their own work.
 *
 * The private key is stored as PKCS8 DER in base64, because a PEM carries line breaks and the
 * keychain item is a single value.
 */
export async function envelopeKey(options: { readonly signer?: string; readonly run?: KeychainRun } = {}): Promise<EnvelopeKey> {
  const signer = options.signer ?? userInfo().username;
  const stored = await readSecret(ENVELOPE_SERVICE, { account: signer, ...(options.run === undefined ? {} : { run: options.run }) });
  if (stored !== null) {
    const privateKey = createPrivateKey({ key: Buffer.from(stored, 'base64'), format: 'der', type: 'pkcs8' });
    return { signer, privateKey };
  }
  const { privateKey } = generateKeyPairSync('ed25519');
  const der = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
  await writeSecret(ENVELOPE_SERVICE, signer, der, options.run);
  return { signer, privateKey };
}
