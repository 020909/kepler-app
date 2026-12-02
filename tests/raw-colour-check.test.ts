/**
 * The raw-colour check, both of its halves: it has to name what it finds, and it has to find nothing
 * on the tree.
 *
 * K21.15's own test is the second half — the check exits zero on the tree and non-zero on a
 * stylesheet with a colour in it. This file holds the arithmetic underneath it, because a check that
 * only ever says "clean" is indistinguishable from a check that reads nothing, and a check that fails
 * on a comment or on an id selector is a check somebody turns off.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rawColours } from '../src/renderer/src/design/emit.ts';

const ROOT = join(process.cwd(), 'src', 'renderer', 'src');

/** Every stylesheet the renderer ships except the generated one, which is the registry's own voice. */
function stylesheets(): readonly { path: string; text: string }[] {
  const found: { path: string; text: string }[] = [];
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory)) {
      const path = join(directory, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (entry.endsWith('.css') && !entry.endsWith('tokens.generated.css')) {
        found.push({ path: relative(process.cwd(), path), text: readFileSync(path, 'utf8') });
      }
    }
  };
  walk(ROOT);
  return found;
}

describe('the raw-colour check', () => {
  it('names a hex, an rgb, an hsl and a named colour, with the line each is on', () => {
    const sheet = {
      path: 'probe.css',
      text: ['.one {', '  color: #FF0000;', '  background: rgb(0 0 0);', '}', '.two { border-color: hsl(0 0% 0%); }', '.three { outline-color: tomato; }'].join('\n'),
    };
    const found = rawColours([sheet]);
    expect(found.map((one) => `${one.line}: ${one.declaration}`)).toEqual([
      '2: color: #FF0000',
      '3: background: rgb(0 0 0)',
      '5: border-color: hsl(0 0% 0%)',
      '6: outline-color: tomato',
    ]);
  });

  it('reads a declaration value and never a selector, so an id is not a colour', () => {
    const sheet = { path: 'probe.css', text: "#cafe { color: var(--ink); }\n#station-title { color: var(--ink); }" };
    expect(rawColours([sheet])).toEqual([]);
  });

  it('leaves a comment alone, because a note about a colour is not a colour', () => {
    const sheet = { path: 'probe.css', text: '/* was #FF0000 before the blue */\n.a { color: var(--ink); }' };
    expect(rawColours([sheet])).toEqual([]);
  });

  it('accepts a mix over a token, which is how a translucent colour is written without one', () => {
    const sheet = {
      path: 'probe.css',
      text: '.a { background: color-mix(in srgb, var(--void) 55%, transparent); }',
    };
    expect(rawColours([sheet])).toEqual([]);
  });

  it('accepts the keywords that are not a colour a person chose', () => {
    const sheet = { path: 'probe.css', text: '.a { background: none; color: inherit; border-color: currentColor; }' };
    expect(rawColours([sheet])).toEqual([]);
  });

  it('does not mistake a fragment for a hex', () => {
    const sheet = { path: 'probe.css', text: '.a { fill: url(#arrowhead); }' };
    expect(rawColours([sheet])).toEqual([]);
  });

  it('finds no raw colour in any stylesheet the renderer ships', () => {
    expect(rawColours(stylesheets())).toEqual([]);
  });
});
