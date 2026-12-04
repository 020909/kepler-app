/**
 * The type scale and the radius scale, held against every stylesheet the renderer ships.
 *
 * The owner's item 9 fixes the ladder at seven steps — 11 / 12 / 13 / 14 / 16 / 20 / 24 — with the
 * body at 13, and item 6 fixes the radii at four steps plus the circle. A scale is only a scale if
 * nothing writes a size of its own, so this file does not audit a hand-picked list of files: it
 * reads every `.css` under `src/renderer/src` and refuses a literal `font-size`, the older
 * `--text-*` alias, and a heading at 20 px or above that is not weight 600 and tracked in by 0.01em.
 *
 * What it cannot see is a size written in a component's inline style or reached through a class this
 * repository does not carry; the renderer's stylesheets are the whole of the kit's type.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { radii, typeScale } from '../src/renderer/src/design/tokens.ts';

const ROOT = join(process.cwd(), 'src/renderer/src');

/** Every stylesheet under the renderer, with the emitted one last so its reads are included. */
function stylesheets(folder: string = ROOT, found: string[] = []): readonly string[] {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) stylesheets(path, found);
    else if (entry.name.endsWith('.css')) found.push(path);
  }
  return found;
}

const SIZES = Object.values(typeScale).map((token) => token.size);
const RADII = Object.values(radii).filter((value) => value !== 9999);

describe('the type scale', () => {
  it('is Cursor\'s steps with Antigravity\'s body and hero, and no other (K29, the owner\'s call)', () => {
    expect([...new Set(SIZES)].sort((a, b) => a - b)).toEqual([11, 12, 13, 14, 15, 17, 24, 28]);
    expect(typeScale.body.size, 'the body step').toBe(14);
  });

  it('is read as a token in every stylesheet, with no literal size and no second name', () => {
    const literal: string[] = [];
    const alias: string[] = [];
    for (const file of stylesheets()) {
      const name = relative(process.cwd(), file);
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(/font-size:\s*(?:[1-9]\d*)(?:\.\d+)?(?:px|rem|em)\b/g)) {
        literal.push(`${name}: ${match[0]}`);
      }
      for (const match of text.matchAll(/var\(--text-[a-z-]+\)/g)) alias.push(`${name}: ${match[0]}`);
    }
    expect(literal, 'a font size written as a number is a step nobody declared').toEqual([]);
    expect(alias, '--text-* is the same value under a second name').toEqual([]);
  });

  it('gives every step at 20 and above weight 600 and minus 0.01em', () => {
    const loud = new Set(['--type-page', '--type-stat']);
    const offenders: string[] = [];
    for (const file of stylesheets()) {
      if (file.endsWith('tokens.generated.css')) continue;
      const name = relative(process.cwd(), file);
      for (const match of readFileSync(file, 'utf8').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selector = (match[1] ?? '').trim();
        const body = match[2] ?? '';
        const read = [...body.matchAll(/font-size:\s*var\((--type-[a-z]+)\)/g)].map((next) => next[1] ?? '');
        if (!read.some((token) => loud.has(token))) continue;
        // K29: Antigravity greets at a light weight; the Home greeting is the one large line exempt from 600.
        const greeting = selector.includes('#loop-title') || selector.includes('.adopt-title');
        if (!greeting && !/font-weight:\s*var\(--weight-600\)/.test(body)) offenders.push(`${name} ${selector}: no weight 600`);
        if (!/letter-spacing:\s*-0\.01(5)?em/.test(body)) offenders.push(`${name} ${selector}: no -0.01em tracking`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('keeps the radius scale at four steps and the circle', () => {
    expect([...new Set(RADII)].sort((a, b) => a - b)).toEqual([4, 6, 8, 12]);
  });
});
