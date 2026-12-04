/**
 * The colour law: the one hue the chrome is allowed, and the only four places it may be used.
 *
 * The blue exists because a focus ring, the active tab, the selected chip and the playhead are the
 * four marks a person needs to find without reading. That is a narrow permission and it is the kind
 * that erodes: the next lane that wants "something noticeable" reaches for the only colour on the
 * chrome, and a build later half the surface is blue. A comment in the registry cannot stop that, so
 * this test reads every stylesheet in the renderer and fails on the fifth use.
 *
 * It is the other side of the contract `tests/contrast.test.ts` holds. That file proves the blue is
 * visible on every surface; this one proves it is not in places it has no business being, which no
 * ratio can see.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AA, focusPairs, parseColor, contrastRatio, THEMES } from '../src/renderer/src/design/contrast.ts';
import { chromeTokens, focusTokens, themeValues } from '../src/renderer/src/design/tokens.ts';

/** The only selectors allowed to reach the blue, and the use each one is. */
const LEGAL = [
  // K29: the glow at the top of an empty Home, as Antigravity lights its home (11 % of the blue).
  /\.loop-station\.is-idle$/,
  // K30: the same glow over the first launch, which is Home's welcome.
  /\.adopt$/,
  // A focus ring. The selector carries `:focus` or `:focus-visible` and nothing else does.
  /:focus(-visible|-within)?\b/,
  // Tailwind's ring colour, bridged for T3 Code's components: every use of it in components/ui
  // is gated on focus, which the test below reads from the components themselves.
  /^@theme inline$/,
  // The active tab, in a tab strip or a view switcher.
  /\[aria-selected='true'\]/,
  // The selected chip, in a filter bar, a suite picker or a pressed toggle.
  /\[aria-pressed='true'\]/,
  /\.is-chosen\b/,
  /\.is-on\b/,
  // The `live` chip's dot: the one mark inside a verdict that says "current" rather than "passed",
  // named by item 7 of the owner's brief. The dot is 6 px and it is a mark, never a fill.
  /\[data-variant='dot'\]\s+\.k-badge-dot/,
  // The current row, item or station.
  /\[aria-current='true'\]/,
  /\[data-selected='true'\]/,
  /\.rail-pip\b/,
  /\.worlds-dot-selected\b/,
  /\.onboarding-dot\b/,
  // The playhead: a scrub control, or the cursor drawn over a timeline.
  /scrub\b/,
  /timeline-bar\b/,
];

/** Every stylesheet the renderer ships except the generated one, walked so a new one cannot opt out. */
function stylesheets(): readonly string[] {
  const found: string[] = [];
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory)) {
      const path = join(directory, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (entry.endsWith('.css')) found.push(path);
    }
  };
  walk(join(process.cwd(), 'src', 'renderer', 'src'));
  return found.filter((file) => !file.endsWith('tokens.generated.css'));
}

/** `selector => declaration` for every rule that reads one of the blue's variables. */
function blueUses(): readonly { selector: string; declaration: string; file: string }[] {
  const uses: { selector: string; declaration: string; file: string }[] = [];
  for (const file of stylesheets()) {
    const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = (rule[1] ?? '').replace(/@media[^{]*/g, '').replace(/\s+/g, ' ').trim();
      for (const line of (rule[2] ?? '').split(';')) {
        if (!/var\(--focus(-soft)?\)/.test(line)) continue;
        uses.push({ selector, declaration: line.trim(), file: relative(process.cwd(), file) });
      }
    }
  }
  return uses;
}

describe('the colour law', () => {
  it('reaches the bridged ring colour from T3 Code\'s components only on focus', () => {
    const folder = join(process.cwd(), 'src/renderer/src/components/ui');
    const loose: string[] = [];
    for (const name of readdirSync(folder).filter((file) => file.endsWith('.tsx'))) {
      const text = readFileSync(join(folder, name), 'utf8');
      for (const match of text.matchAll(/(\S*?)((?:ring|outline|border)-ring(?:\/\d+)?)(?=[\s"'])/g)) {
        const prefix = match[1] ?? '';
        // A colour-only `ring-ring/NN` paints nothing until a focus variant gives the ring a width.
        const focusGated = /focus/.test(prefix) || (prefix === '' && /^ring-ring\/\d+$/.test(match[2] ?? '') && /focus-visible:ring-\[?\d/.test(text));
        if (!focusGated) loose.push(`${name}: ${match[0].trim()}`);
      }
    }
    expect(loose).toEqual([]);
  });

  it('lets the blue reach only a focus ring, a tab, a chip or a playhead', () => {
    const offenders = blueUses()
      .filter((use) => !LEGAL.some((legal) => legal.test(use.selector)))
      .map((use) => `${use.file}: ${use.selector} { ${use.declaration} }`);
    expect(offenders).toEqual([]);
  });

  it('finds the blue in all four of its jobs, so a passing law means something', () => {
    const uses = blueUses();
    const jobs = {
      'focus ring': uses.some((use) => /:focus/.test(use.selector)),
      'active tab': uses.some((use) => /aria-selected/.test(use.selector)),
      'selected chip': uses.some((use) => /aria-(pressed|current)|data-selected|is-chosen|is-on/.test(use.selector)),
      playhead: uses.some((use) => /scrub|timeline-bar/.test(use.selector)),
    };
    for (const [job, found] of Object.entries(jobs)) expect(found, job).toBe(true);
  });

  it('states the blue once, as a token, and never as a colour in a stylesheet', () => {
    for (const file of stylesheets()) {
      expect(readFileSync(file, 'utf8').toUpperCase(), relative(process.cwd(), file)).not.toContain('3B82F6');
    }
    expect(focusTokens.focus.value).toBe('#3B82F6');
  });

  it('keeps the same blue in both themes, because a focus ring is not a theme', () => {
    for (const theme of THEMES) expect(themeValues[theme].focus, theme).toBe('#3B82F6');
  });

  it('stands off every surface in both themes at the non-text threshold', () => {
    for (const theme of THEMES) {
      for (const pair of focusPairs(theme)) expect(pair.ratio, `${theme}: focus on ${pair.background}`).toBeGreaterThanOrEqual(AA.large);
    }
  });

  it('keeps the chrome achromatic, the blue aside, because the orange is retired', () => {
    // The old chrome had one warm hue and this is the law that it does not come back. Every chrome
    // token is a grey except the blue, whose channels are allowed to differ because it is the one
    // colour the chrome owns. A token that is neither grey nor the blue is a hue nobody signed off.
    for (const theme of THEMES) {
      for (const name of Object.keys(chromeTokens)) {
        if (name.startsWith('focus')) continue;
        const value = themeValues[theme][name as keyof typeof themeValues.dark];
        if (!value.startsWith('#')) continue;
        const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(value.slice(at, at + 2), 16)) as [number, number, number];
        // K29: a cool neutral is allowed (Antigravity's ladder); a warm or green cast is not.
        expect(Math.abs(r - g), `${theme}: ${name} is ${value}`).toBeLessThanOrEqual(1);
        expect(b - Math.max(r, g), `${theme}: ${name} is ${value}`).toBeGreaterThanOrEqual(0);
        expect(b - Math.max(r, g), `${theme}: ${name} is ${value}`).toBeLessThanOrEqual(14);
      }
    }
  });

  it('hides no focus ring behind a 1:1 outline, which is the way this law is usually broken', () => {
    // An outline the same colour as the surface it sits on is a focus ring nobody can see, and the
    // ratio table above cannot catch it because the ring is legal — it is just invisible.
    for (const theme of THEMES) {
      const values = themeValues[theme];
      for (const surface of ['canvas', 'surface', 'elevated', 'card'] as const) {
        const ratio = contrastRatio(parseColor(values.focus), parseColor(values[surface]));
        expect(ratio, `${theme}: focus on ${surface}`).toBeGreaterThanOrEqual(AA.large);
      }
    }
  });
});
