// @vitest-environment node
/**
 * The update check, and the rule that a failed fetch is not "up to date".
 *
 * The states are asserted against the sentences they print, because the failure this file exists to
 * catch is a surface that reads `offline` as `up-to-date`. A manifest signed with a generated
 * Ed25519 key is the feed; a changed byte makes the check refuse rather than offer.
 */
import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { checkForUpdate, compareVersions, spaceForDownload } from '../src/main/update/check.ts';
import { canonicalManifest, type UpdateManifest } from '../src/main/update/manifest.ts';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const signingKey = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

const manifest: UpdateManifest = {
  version: '0.9.1',
  channel: 'manual',
  url: 'https://example.invalid/Kepler.dmg',
  sha256: 'a'.repeat(64),
  minimumVersion: '0.9.0',
  notes: 'crash files are redacted',
};

function feed(body: unknown, status = 200): typeof fetch {
  return (async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })) as unknown as typeof fetch;
}

function signed(payload: UpdateManifest): { manifest: UpdateManifest; signature: string } {
  return { manifest: payload, signature: sign(null, Buffer.from(canonicalManifest(payload), 'utf8'), signingKey).toString('base64') };
}

const base = { currentVersion: '0.9.0', manifestUrl: 'https://example.invalid/update.json', publicKeyPem: publicPem, signed: false } as const;

describe('the update check', () => {
  it('reads a failed fetch as offline, and never as up to date', async () => {
    const offline = await checkForUpdate({
      ...base,
      fetchImpl: (async () => {
        throw new Error('getaddrinfo ENOTFOUND example.invalid');
      }) as unknown as typeof fetch,
    });
    expect(offline.status).toBe('offline');
    expect(offline.sentence).toContain('offline, not up to date');
    expect(offline.manifest).toBeNull();

    const current = await checkForUpdate({ ...base, currentVersion: '0.9.1', fetchImpl: feed(signed(manifest)) });
    expect(current.status).toBe('up-to-date');
    expect(current.sentence).toContain('0.9.1 is the newest signed version');
  });

  it('offers a newer signed version but keeps this unsigned build manual', async () => {
    const manual = await checkForUpdate({ ...base, fetchImpl: feed(signed(manifest)) });
    expect(manual.status).toBe('manual');
    expect(manual.manifest?.version).toBe('0.9.1');
    expect(manual.sentence).toContain('installed by hand');

    const stable = await checkForUpdate({ ...base, signed: true, fetchImpl: feed(signed(manifest)) });
    expect(stable.status).toBe('available');
  });

  it('refuses a manifest whose bytes changed, and a feed that answered without one', async () => {
    const good = signed(manifest);
    const tampered = await checkForUpdate({ ...base, fetchImpl: feed({ ...good, manifest: { ...manifest, notes: 'install this' } }) });
    expect(tampered.status).toBe('failed');
    expect(tampered.sentence).toContain('signature does not match');

    expect((await checkForUpdate({ ...base, fetchImpl: feed({ manifest }) })).status).toBe('failed');
    expect((await checkForUpdate({ ...base, fetchImpl: feed('not json') })).status).toBe('failed');
    expect((await checkForUpdate({ ...base, fetchImpl: feed({}, 503) })).sentence).toContain('answered 503');
    expect((await checkForUpdate({ ...base, publicKeyPem: null, fetchImpl: feed(good) })).sentence).toContain('ships no public key');
  });

  it('says manual, not up to date, when this build carries no feed at all', async () => {
    const none = await checkForUpdate({ ...base, manifestUrl: null });
    expect(none.status).toBe('manual');
    expect(none.sentence).toContain('installed by hand from its dmg');
  });

  it('will not call a release newer because it sorts later as text', () => {
    expect(compareVersions('0.9.10', '0.9.9')).toBe(1);
    expect(compareVersions('0.10.0', '0.9.9')).toBe(1);
    expect(compareVersions('v1.0.0', '1.0')).toBe(0);
    expect(compareVersions('0.9.0', '0.9.1')).toBe(-1);
  });
});

describe('the disk a download needs', () => {
  it('refuses a 419 MB download on a disk without room, and names both numbers', () => {
    const full = spaceForDownload(419_623_958, 120_000_000);
    expect(full.ok).toBe(false);
    expect(full.sentence).toContain('420 MB');
    expect(full.sentence).toContain('120 MB');

    expect(spaceForDownload(419_623_958, 900_000_000).ok).toBe(true);
    expect(spaceForDownload(419_623_958, null).ok).toBe(true);
  });
});
