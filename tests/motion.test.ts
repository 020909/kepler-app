/**
 * The motion scale, held against every stylesheet this lane owns.
 *
 * Two durations are the product's own: 120 ms for a hover or a colour change and 140 ms for a
 * panel. Everything else is a literal somebody typed, and a literal is how a fourth duration
 * arrives without anyone deciding it. The grep is over files, not over a running window, so it
 * catches a new literal the first time the test runs rather than the first time someone notices
 * the interface feels inconsistent.
 *
 * Exempt, deliberately: `tokens.generated.css` (it is the registry's output) and `0ms`, which is
 * not a duration but a decision that something does not animate.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(process.cwd(), 'src/renderer/src');

const OWNED = [
  'shell.css',
  'design',
  'components',
  'stations/project',
  'stations/record',
  'stations/train',
  'stations/episode',
  'stations/actions',
  'stations/adopt',
];

function cssFiles(path: string): string[] {
  const full = join(ROOT, path);
  let info;
  try {
    info = statSync(full);
  } catch {
    return [];
  }
  if (info.isFile()) return path.endsWith('.css') ? [full] : [];
  const found: string[] = [];
  for (const entry of readdirSync(full)) {
    if (entry === 'tokens.generated.css') continue;
    found.push(...cssFiles(join(path, entry)));
  }
  return found;
}

const FILES = OWNED.flatMap(cssFiles);

describe('the motion scale', () => {
  it('finds the stylesheets it is auditing', () => {
    expect(FILES.length).toBeGreaterThan(10);
  });

  it('has no literal duration in a stylesheet this lane owns', () => {
    const offenders: string[] = [];
    for (const file of FILES) {
      const text = readFileSync(file, 'utf8');
      // `transition: ... 120ms` and `animation: spin 0.8s` are both literals; the token form is
      // `var(--motion-hover)` and never has a unit attached.
      for (const match of text.matchAll(/(?:^|[\s:(,])(\d*\.?\d+)(ms|s)\b/g)) {
        if (match[1] === '0') continue;
        const line = text.slice(0, match.index ?? 0).split('\n').length;
        offenders.push(`${file.slice(ROOT.length + 1)}:${line} uses ${match[1]}${match[2]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('still declares the two durations the product decided on', () => {
    const tokens = readFileSync(join(ROOT, 'design/tokens.generated.css'), 'utf8');
    expect(tokens).toContain('--motion-hover: 120ms;');
    expect(tokens).toContain('--motion-panel: 140ms;');
  });

  it('draws one focus ring and nothing else', () => {
    const shell = readFileSync(join(ROOT, 'shell.css'), 'utf8');
    const rings = [...shell.matchAll(/:focus-visible\s*\{[^}]*outline:\s*([^;]+);/g)];
    expect(rings).toHaveLength(1);
    expect(rings[0]?.[1], 'A3: the ring is the blue, not the retired accent').toContain('var(--focus)');
    // Nothing in this lane removes the ring without painting a replacement.
    const stripped = FILES.filter((file) => /outline:\s*none/.test(readFileSync(file, 'utf8')));
    expect(stripped.map((file) => file.slice(ROOT.length + 1))).toEqual([]);
  });
});
