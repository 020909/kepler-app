/**
 * Contrast: every information colour on every surface, computed rather than eyeballed.
 *
 * The step asks for an axe-core pass. axe would need a browser and a rendered page, and this lane
 * has no capture pass; what it can prove is the arithmetic underneath the same rule — the WCAG
 * relative-luminance formula applied to the registry's own values. A pair that fails here fails in
 * any renderer.
 *
 * Exempt, by the registry's own wording: `ash` and `stone` are disabled text and marks, never
 * information. They are asserted to be *only* that, so the exemption cannot quietly absorb a label.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AA,
  THEMES,
  contrastPairs,
  contrastRatio,
  failingPairs,
  filledPairs,
  luminance,
  parseColor,
} from '../src/renderer/src/design/contrast.ts';
import { colorTokens, semanticTokens, textTokens, themeValues } from '../src/renderer/src/design/tokens.ts';

describe('contrast', () => {
  it('computes the ratios WCAG publishes', () => {
    // Black on white is the published 21:1 and white on white is 1:1.
    expect(contrastRatio({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(21, 1);
    expect(contrastRatio({ r: 255, g: 255, b: 255 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5);
    expect(luminance({ r: 0, g: 0, b: 0 })).toBe(0);
    expect(parseColor('#0A0F1F')).toMatchObject({ r: 10, g: 15, b: 31, alpha: 1 });
    expect(parseColor('rgba(255, 255, 255, 0.72)')).toMatchObject({ alpha: 0.72 });
  });

  it('paints every information colour at AA on every surface, in both themes', () => {
    for (const theme of THEMES) {
      const failures = failingPairs(theme);
      expect(
        failures.map((pair) => `${theme}: ${pair.foreground} on ${pair.background} is ${pair.ratio.toFixed(2)}:1`),
      ).toEqual([]);
    }
  });

  it('judges all five surfaces and all eight information colours, in both themes', () => {
    for (const theme of THEMES) {
      const pairs = contrastPairs(theme);
      expect(pairs, theme).toHaveLength(5 * 8);
      for (const pair of pairs) expect(pair.ratio, `${theme}: ${pair.foreground} on ${pair.background}`).toBeGreaterThanOrEqual(AA.text);
    }
  });

  it('paints the label on a filled primary at AA, and inverts it with the theme', () => {
    for (const theme of THEMES) {
      for (const pair of filledPairs(theme)) expect(pair.ratio, `${theme}: ${pair.foreground}`).toBeGreaterThanOrEqual(AA.text);
    }
    // The label is the one token that has to flip: dark text on a light fill, light on a dark one.
    expect(luminance(parseColor(themeValues.dark['on-accent']))).toBeLessThan(luminance(parseColor(themeValues.dark.accent)));
    expect(luminance(parseColor(themeValues.light['on-accent']))).toBeGreaterThan(luminance(parseColor(themeValues.light.accent)));
  });

  it('keeps ash and stone out of the information set', () => {
    const information: readonly string[] = ['ink', 'body', 'mute', 'accent', ...Object.keys(semanticTokens)];
    for (const name of ['ash', 'stone']) {
      expect(information, name).not.toContain(name);
      expect(textTokens[name as 'ash' | 'stone'].role).toMatch(/never information|disabled/i);
    }
  });

  /**
   * The other side of the contract, which the table alone could not see.
   *
   * `contrastPairs()` proves every information token passes; it cannot prove a stylesheet paints an
   * information label in `ash`, and on 2 December 2026 seventy-eight declarations did — the rail's
   * group heading and key hints, the search affordance, rig readings, the run bar's captions, the
   * palette's footer. axe found them in a browser and nothing in this suite could have. So the
   * rule is asserted where the drift happened, in the stylesheets: a text colour from `ash` or
   * `stone` is legal only on a control that is disabled or a placeholder, where the token's own
   * role — text nobody has to read — is what is on screen.
   */
  it('paints no label in a token the registry keeps for disabled text', () => {
    const DISABLED = /:disabled\b|\[disabled\]|aria-disabled|is-disabled|placeholder/;
    const offenders: string[] = [];
    for (const file of stylesheets(join(process.cwd(), 'src', 'renderer', 'src'))) {
      const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selector = (rule[1] ?? '').replace(/@media[^{]*/g, '').trim();
        if (!/^\s*color:\s*var\(--(ash|stone)\)/m.test(rule[2] ?? '')) continue;
        if (DISABLED.test(selector)) continue;
        offenders.push(`${relative(process.cwd(), file)}: ${selector.replace(/\s+/g, ' ')}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('reads the selected state at AA too, because selection is information', () => {
    const selected = contrastRatio(parseColor(colorTokens.ink.value), parseColor(colorTokens.card.value));
    expect(selected).toBeGreaterThanOrEqual(AA.text);
    const accentOnSurface = contrastRatio(parseColor(colorTokens.accent.value), parseColor(colorTokens.surface.value));
    expect(accentOnSurface).toBeGreaterThanOrEqual(AA.text);
    for (const theme of THEMES) {
      const values = themeValues[theme];
      expect(contrastRatio(parseColor(values.ink), parseColor(values.card)), theme).toBeGreaterThanOrEqual(AA.text);
      expect(contrastRatio(parseColor(values.accent), parseColor(values.surface)), theme).toBeGreaterThanOrEqual(AA.text);
    }
  });
});

/** Every stylesheet the renderer ships, walked rather than listed, so a new one cannot opt out. */
function stylesheets(directory: string): readonly string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) found.push(...stylesheets(path));
    else if (entry.endsWith('.css')) found.push(path);
  }
  return found;
}
