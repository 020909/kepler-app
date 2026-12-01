/**
 * Update manifests: signed, verified, and never installed silently.
 *
 * The app is unsigned, so a silent auto-update would be a remote-code-execution path. The manifest
 * is signed with Ed25519; the app verifies the signature and the download's SHA-256, then reveals the
 * dmg in Finder for a person to install. `channelFor` is the rule that an unsigned build is `manual`,
 * not `stable`, so a build cannot claim an update path it cannot secure.
 */
import { createHash, sign, verify } from 'node:crypto';

export interface UpdateManifest {
  readonly version: string;
  readonly channel: 'stable' | 'manual';
  readonly url: string;
  readonly sha256: string;
  readonly minimumVersion: string;
  readonly notes: string;
}

export function canonicalManifest(manifest: UpdateManifest): string {
  return JSON.stringify({ version: manifest.version, channel: manifest.channel, url: manifest.url, sha256: manifest.sha256, minimumVersion: manifest.minimumVersion, notes: manifest.notes });
}

export function signManifest(manifest: UpdateManifest, privateKeyPem: string): string {
  return sign(null, Buffer.from(canonicalManifest(manifest), 'utf8'), privateKeyPem).toString('base64');
}

export function verifyManifest(manifest: UpdateManifest, signatureBase64: string, publicKeyPem: string): { readonly ok: boolean; readonly sentence: string } {
  try {
    const ok = verify(null, Buffer.from(canonicalManifest(manifest), 'utf8'), publicKeyPem, Buffer.from(signatureBase64, 'base64'));
    return ok ? { ok: true, sentence: `update ${manifest.version} is signed and can be offered` } : { ok: false, sentence: 'the update manifest signature does not match its bytes; the download is discarded' };
  } catch (error) {
    return { ok: false, sentence: `the update manifest could not be verified: ${error instanceof Error ? error.message : String(error)}` };
  }
}

export function verifyDownload(bytes: Buffer, expectedSha256: string): { readonly ok: boolean; readonly sentence: string } {
  const digest = createHash('sha256').update(bytes).digest('hex');
  return digest === expectedSha256.toLowerCase()
    ? { ok: true, sentence: 'the download matches its published SHA-256' }
    : { ok: false, sentence: `the download hashes to ${digest}, not ${expectedSha256}; it is discarded` };
}

export function channelFor(signed: boolean): 'stable' | 'manual' {
  return signed ? 'stable' : 'manual';
}
