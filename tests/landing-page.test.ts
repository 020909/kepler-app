// @vitest-environment node
/**
 * The landing page: one self-contained file, no third-party script, no analytics, and the
 * simulation-only label beside the robot claim. A page that loads a CDN is a page that can change
 * under the reader.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('the landing page', () => {
  it('loads nothing from a third party and labels the beta simulation-only', () => {
    const html = readFileSync(path.resolve(import.meta.dirname, '..', 'site', 'index.html'), 'utf8');
    expect(html).toContain('Simulation only beta');
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/analytics|googletagmanager|plausible|segment/i);
    expect(html).not.toMatch(/cdn\./i);
    expect(html).toMatch(/sha-?256/i);
    expect(html).toContain('a92799fc2073aba6f6c239eeab3a7c65881fece989cd61e492b18fec4b7f62d5');
    expect(html).toContain('release-notes-0.9.0-beta.1.md');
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