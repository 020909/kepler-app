// @vitest-environment node
/**
 * The landing page: one self-contained file, no third-party script, no analytics, and the
 * simulation-only label beside the robot claim. A page that loads a CDN is a page that can change
 * under the reader.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');

/**
 * The hashes the page prints, and the hashes the dmgs beside it actually have.
 *
 * The page used to be checked against one literal hash, which is a fact about a build rather
 * than about the page: every rebuild broke the test and the fix was to paste the new number, so
 * the test could never catch a page quoting a file that had changed underneath it. This reads
 * the `.sha256` files the packager writes beside each dmg and requires the page to quote them,
 * which is the invariant that matters — a download whose checksum is wrong is worse than none.
 * On a clean clone with no `dist/`, the page still has to carry a full 64-character hash.
 */
function shippedHashes(): readonly { readonly name: string; readonly hash: string }[] {
  return ['Kepler-arm64.dmg', 'Kepler-x64.dmg'].flatMap((name) => {
    const file = path.join(ROOT, 'dist', `${name}.sha256`);
    if (!existsSync(file)) return [];
    const hash = readFileSync(file, 'utf8').trim().split(/\s+/)[0] ?? '';
    return /^[0-9a-f]{64}$/.test(hash) ? [{ name, hash }] : [];
  });
}

describe('the landing page', () => {
  it('loads nothing from a third party and labels the beta simulation-only', () => {
    const html = readFileSync(path.join(ROOT, 'site', 'index.html'), 'utf8');
    expect(html).toContain('Simulation only beta');
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/analytics|googletagmanager|plausible|segment/i);
    expect(html).not.toMatch(/cdn\./i);
    expect(html).toMatch(/sha-?256/i);
    expect(html).toMatch(/\b[0-9a-f]{64}\b/);
    expect(html).toContain('release-notes-0.9.0-beta.1.md');
  });

  it('quotes the checksum each shipped dmg actually has', () => {
    const html = readFileSync(path.join(ROOT, 'site', 'index.html'), 'utf8');
    const shipped = shippedHashes();
    // A machine that has packaged the beta is the only one that can answer this; on a clone the
    // page's own 64-character hash above is the whole contract.
    for (const { name, hash } of shipped) {
      expect(html, `${name} is quoted on the page`).toContain(hash);
    }
  });

  it('puts a simulation-only label beside every robot image', () => {
    const html = readFileSync(path.resolve(import.meta.dirname, '..', 'site', 'index.html'), 'utf8');
    expect(html.toLowerCase().match(/<img/g) ?? []).not.toHaveLength(0);
    const figures = [...html.matchAll(/<figure>([\s\S]*?)<\/figure>/g)].map((match) => match[1] ?? '');
    const withImage = figures.filter((figure) => /<img/i.test(figure));
    expect(withImage.length).toBeGreaterThan(0);
    // The count is the assertion: a still added later without its label fails here rather than
    // shipping a robot picture that does not say what kind of beta produced it.
    expect(withImage.length).toBe(html.toLowerCase().match(/<img/g)?.length);
    expect(withImage.filter((figure) => !figure.includes('data-sim-only'))).toEqual([]);
    expect((html.match(/data-sim-only/g) ?? []).length).toBe(withImage.length);
  });
});