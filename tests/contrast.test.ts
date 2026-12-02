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
import { describe, expect, it } from 'vitest';
import { AA, contrastPairs, contrastRatio, failingPairs, luminance, parseColor } from '../src/renderer/src/design/contrast.ts';
import { colorTokens, semanticTokens, textTokens } from '../src/renderer/src/design/tokens.ts';

describe('contrast', () => {
  it('computes the ratios WCAG publishes', () => {
    // Black on white is the published 21:1 and white on white is 1:1.
    expect(contrastRatio({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(21, 1);
    expect(contrastRatio({ r: 255, g: 255, b: 255 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5);
    expect(luminance({ r: 0, g: 0, b: 0 })).toBe(0);
    expect(parseColor('#FF6A3D')).toMatchObject({ r: 255, g: 106, b: 61, alpha: 1 });
    expect(parseColor('rgba(255, 255, 255, 0.72)')).toMatchObject({ alpha: 0.72 });
  });

  it('paints every information colour at AA on every surface', () => {
    const failures = failingPairs();
    expect(failures.map((pair) => `${pair.foreground} on ${pair.background} is ${pair.ratio.toFixed(2)}:1`)).toEqual([]);
  });

  it('judges all five surfaces and all eight information colours', () => {
    const pairs = contrastPairs();
    expect(pairs).toHaveLength(5 * 8);
    for (const pair of pairs) expect(pair.ratio).toBeGreaterThanOrEqual(AA.text);
  });

  it('keeps ash and stone out of the information set', () => {
    const information: readonly string[] = ['ink', 'body', 'mute', 'accent', ...Object.keys(semanticTokens)];
    for (const name of ['ash', 'stone']) {
      expect(information, name).not.toContain(name);
      expect(textTokens[name as 'ash' | 'stone'].role).toMatch(/never information|disabled/i);
    }
  });

  it('reads the selected state at AA too, because selection is information', () => {
    const selected = contrastRatio(parseColor(colorTokens.ink.value), parseColor(colorTokens.card.value));
    expect(selected).toBeGreaterThanOrEqual(AA.text);
    const accentOnSurface = contrastRatio(parseColor(colorTokens.accent.value), parseColor(colorTokens.surface.value));
    expect(accentOnSurface).toBeGreaterThanOrEqual(AA.text);
  });
});
