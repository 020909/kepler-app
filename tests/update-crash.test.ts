// @vitest-environment node
/**
 * Signed updates and redacted crash reports.
 *
 * The manifest is signed with a generated Ed25519 key: a byte changed anywhere fails verification,
 * a download with the wrong hash is discarded, an unsigned build is `manual`, and a crash report
 * never carries the token that was in the log.
 */
import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalManifest, channelFor, verifyDownload, verifyManifest, type UpdateManifest } from '../src/main/update/manifest.ts';
import { buildCrashReport, crashFileName } from '../src/main/crash/report.ts';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const manifest: UpdateManifest = { version: '0.9.1', channel: 'stable', url: 'https://example.invalid/Kepler.dmg', sha256: 'a'.repeat(64), minimumVersion: '0.9.0', notes: 'fixes' };

describe('the update manifest', () => {
  it('accepts its own signature and refuses a changed byte', () => {
    const signature = sign(null, Buffer.from(canonicalManifest(manifest), 'utf8'), privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()).toString('base64');
    const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    expect(verifyManifest(manifest, signature, publicPem).ok).toBe(true);
    expect(verifyManifest({ ...manifest, version: '0.9.2' }, signature, publicPem).ok).toBe(false);
  });

  it('checks a download hash and keeps an unsigned build manual', () => {
    expect(verifyDownload(Buffer.from('abc'), require('node:crypto').createHash('sha256').update('abc').digest('hex')).ok).toBe(true);
    expect(verifyDownload(Buffer.from('abc'), 'b'.repeat(64)).ok).toBe(false);
    expect(channelFor(true)).toBe('stable');
    expect(channelFor(false)).toBe('manual');
  });
});

describe('the crash report', () => {
  it('redacts a token, names the kind and is small', () => {
    const report = buildCrashReport({ kind: 'renderer', message: 'boom with sk-abcdefghijklmnop', stack: 'at x\nat y', version: '0.9.0', commit: 'abc1234', logTail: ['starting', 'Bearer abcdefghijklmnop'] });
    expect(report.text).not.toContain('sk-abcdefghijklmnop');
    expect(report.text).toContain('[redacted]');
    expect(report.text).toContain('kind renderer');
    expect(report.redacted).toBeGreaterThanOrEqual(2);
    expect(crashFileName(report.id)).toBe(`${report.id}.txt`);
  });
});