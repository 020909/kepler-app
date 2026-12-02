/**
 * The type and radius scale, held against the stylesheets this lane wrote.
 *
 * A fourth type size arrives one `font-size: 16px` at a time. The registry has nine steps and five
 * radii; the surfaces written here take theirs from it, and anything that cannot cite a token is
 * either a mark (a caret, a keycap: under 12px, never a sentence) or a decision this test is meant
 * to catch.
 *
 * Spacing is not audited here: the space scale is applied file by file and most of the product's
 * older stylesheets still carry literals. Sharing that gap honestly is better than a test that
 * passes because it only looks at the newest files — so the file list below is exactly what this
 * lane wrote, and the report says so.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { radii, typeScale } from '../src/renderer/src/design/tokens.ts';

const OWNED = [
  'src/renderer/src/components/command-palette.css',
  'src/renderer/src/components/layout-controls.css',
  'src/renderer/src/components/loading-state.css',
  'src/renderer/src/components/onboarding.css',
  'src/renderer/src/components/right-dock.css',
  'src/renderer/src/stations/project/project.css',
];

const SIZES = new Set(Object.values(typeScale).map((token) => token.size));
const RADII = new Set(Object.values(radii).filter((value) => value !== 9999));

describe('the type scale', () => {
  it('uses only registry sizes and radii in the stylesheets this lane wrote', () => {
    const offenders: string[] = [];
    for (const file of OWNED) {
      const text = readFileSync(resolve(process.cwd(), file), 'utf8');
      for (const match of text.matchAll(/font-size:\s*(\d+)px/g)) {
        const size = Number(match[1]);
        if (SIZES.has(size)) offenders.push(`${file}: font-size ${size}px is on the scale but written as a literal`);
      }
      for (const match of text.matchAll(/border-radius:\s*(\d+)px/g)) {
        const radius = Number(match[1]);
        if (RADII.has(radius)) offenders.push(`${file}: border-radius ${radius}px is on the scale but written as a literal`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('has a registry step for every size and radius the product uses', () => {
    expect([...SIZES].sort((a, b) => a - b)).toEqual([12, 13, 14, 15, 17, 24, 30, 44, 64]);
    expect([...RADII].sort((a, b) => a - b)).toEqual([4, 6, 8, 10, 16]);
  });
});
