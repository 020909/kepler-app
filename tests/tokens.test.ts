import { describe, expect, it } from 'vitest';
import {
  accentTokens,
  chromeTokens,
  colorTokens,
  density,
  elevation,
  fonts,
  fontWeights,
  judgementMark,
  judgementToken,
  motion,
  radii,
  semanticTokens,
  shell,
  spaceScale,
  surfaceTokens,
  textTokens,
  typeScale,
  THEME_NAMES,
  lightValues,
  themeValues,
} from '../src/renderer/src/design/tokens.ts';

const HEX = /^#[0-9A-F]{6}$/;
const RGBA = /^rgba\(\s*\d+,\s*\d+,\s*\d+,\s*[\d.]+\)$/;

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(value: string): number {
  if (!value.startsWith('#')) {
    throw new Error('Contrast is defined here for opaque colours only');
  }
  const r = Number.parseInt(value.slice(1, 3), 16);
  const g = Number.parseInt(value.slice(3, 5), 16);
  const b = Number.parseInt(value.slice(5, 7), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

describe('colour', () => {
  it('states every colour as a hex or an rgba, and nothing else', () => {
    for (const [name, token] of Object.entries(colorTokens)) {
      expect(token.value, name).toMatch(HEX.test(token.value) ? HEX : RGBA);
    }
  });

  it('carries two themes, dark and light, under one set of names', () => {
    expect(THEME_NAMES).toEqual(['dark', 'light']);
    // A token is one name and one role, and each theme supplies a value for it. There is no
    // `-light` suffix in the vocabulary and no separate light ramp for a sheet to reach for.
    for (const token of Object.values(colorTokens)) {
      expect(Object.keys(token)).not.toContain('light');
      expect(Object.keys(token)).not.toContain('dark');
    }
    const names = Object.keys(colorTokens).sort();
    expect(Object.keys(lightValues).sort()).toEqual(names);
    for (const theme of THEME_NAMES) expect(Object.keys(themeValues[theme]).sort(), theme).toEqual(names);
  });

  it('gives the light theme every token a value, and none of them empty', () => {
    for (const [name, value] of Object.entries(lightValues)) {
      expect(value, name).toMatch(HEX.test(value) ? HEX : RGBA);
    }
    const dark = Object.fromEntries(Object.entries(colorTokens).map(([name, token]) => [name, token.value]));
    expect(lightValues).not.toEqual(dark);
  });

  it('carries the surface ladder as four steps, and it runs the other way in the light theme', () => {
    expect(elevation.model).toBe('surface-ladder');
    expect(elevation.levels).toEqual(['canvas', 'surface', 'elevated', 'card']);
    const rungs = ['canvas', 'surface', 'elevated', 'card'] as const;
    const dark = rungs.map((rung) => luminance(themeValues.dark[rung]));
    expect([...dark].sort((a, b) => a - b), 'dark climbs from canvas').toEqual(dark);
    const light = rungs.map((rung) => luminance(themeValues.light[rung]));
    expect([...light].sort((a, b) => b - a), 'light descends from canvas').toEqual(light);
    // Well is a recess, not a rung: it sits below the surface it is cut into, in both themes.
    expect(luminance(themeValues.dark.well)).toBeLessThan(luminance(themeValues.dark.surface));
    expect(luminance(themeValues.light.well)).toBeLessThan(luminance(themeValues.light.surface));
  });

  it('carries the four semantic hues and only four', () => {
    expect(Object.keys(semanticTokens)).toEqual(['pass', 'warn', 'fail', 'info']);
  });

  it('never lets a semantic hue into chrome', () => {
    const hues = Object.values(semanticTokens).map((token) => token.value.toUpperCase());
    for (const [name, token] of Object.entries(chromeTokens)) {
      expect(hues, name).not.toContain(token.value.toUpperCase());
    }
  });

  it('marks a human judgement with one achromatic ring and nothing else', () => {
    const human = Object.entries(colorTokens).filter(([, token]) => 'human' in token && token.human);
    expect(human).toHaveLength(1);
    const [name, token] = human[0]!;
    expect(name).toBe('judgement');
    expect(token.role.toLowerCase()).toContain('human');
    const hex = token.value.slice(1);
    expect(hex.slice(0, 2)).toBe(hex.slice(2, 4));
    expect(hex.slice(2, 4)).toBe(hex.slice(4, 6));
    expect(judgementToken.judgement.human).toBe(true);
    expect(judgementMark).toEqual({ ringWidth: 4, shape: 'ring', token: 'judgement' });
  });

  it('reserves one chrome emphasis, and it is the neutral primary', () => {
    expect(Object.keys(accentTokens)).toEqual(['accent', 'accent-hover', 'accent-pressed', 'accent-soft']);
    expect(accentTokens.accent.value).toBe('#F5F5F7');
    // K29, after Antigravity: the chrome is a cool neutral. Blue may lead by a few steps; red and
    // green stay level, so the primary never leans warm or green.
    for (const token of [accentTokens.accent, accentTokens['accent-pressed']]) {
      const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(token.value.slice(at, at + 2), 16)) as [number, number, number];
      expect(Math.abs(r - g), token.value).toBeLessThanOrEqual(1);
      expect(b - Math.max(r, g), token.value).toBeGreaterThanOrEqual(0);
      expect(b - Math.max(r, g), token.value).toBeLessThanOrEqual(14);
    }
  });

  it('wears no warm tint anywhere on the ladder, in the ramp or on the primary', () => {
    const planes = [surfaceTokens, textTokens, accentTokens];
    for (const group of planes) {
      for (const [name, token] of Object.entries(group)) {
        if (!token.value.startsWith('#')) continue;
        const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(token.value.slice(at, at + 2), 16)) as [
          number,
          number,
          number,
        ];
        // Cool, never warm (K29, Antigravity's ladder): red and green level, blue at most 14 above.
        expect(Math.abs(r - g), `${name} is ${token.value}`).toBeLessThanOrEqual(1);
        expect(b - Math.max(r, g), `${name} is ${token.value}`).toBeGreaterThanOrEqual(0);
        expect(b - Math.max(r, g), `${name} is ${token.value}`).toBeLessThanOrEqual(14);
      }
    }
  });

  it('keeps the information ramp at 4.5 to 1 on every surface it is used on, in both themes', () => {
    const planes = ['canvas', 'surface', 'elevated', 'card'] as const;
    for (const theme of THEME_NAMES) {
      for (const plane of planes) {
        for (const text of ['ink', 'body', 'charcoal', 'mute'] as const) {
          const ratio = contrast(themeValues[theme][text], themeValues[theme][plane]);
          expect(ratio, `${theme}: ${text} on ${plane}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('keeps disabled and least emphasis text out of the information ramp', () => {
    for (const theme of THEME_NAMES) {
      expect(contrast(themeValues[theme].ash, themeValues[theme].canvas), theme).toBeLessThan(4.5);
      expect(contrast(themeValues[theme].stone, themeValues[theme].canvas), theme).toBeLessThan(4.5);
    }
  });
});

describe('type, space, radii and motion', () => {
  it('reads in the system face, as Cursor does, with a system monospace for code only (K29)', () => {
    expect(fonts.interface.stack.startsWith('-apple-system')).toBe(true);
    expect(fonts.mono.stack.startsWith('ui-monospace')).toBe(true);
    expect(fonts.interface.stack).not.toContain('Geist');
  });

  it('keeps the design document scaling, compressed to tool sizes', () => {
    const sizes = [...new Set(Object.values(typeScale).map((token) => token.size))];
    expect(sizes).toEqual([11, 12, 13, 14, 15, 17, 24, 28]);
    expect(fontWeights).toEqual([400, 500, 600]);
  });

  it('keeps the eight pixel spacing base and the document tight steps', () => {
    expect(spaceScale).toEqual([2, 4, 8, 12, 16, 24, 32]);
  });

  it('keeps the radius vocabulary between 4 and 16, plus full', () => {
    expect(radii).toEqual({ xs: 4, sm: 6, md: 8, lg: 12, full: 9999 });
  });

  it('changes density without changing type size', () => {
    expect(density.compact).toBe(28);
    expect(density.regular).toBe(32);
    expect(density.compactBelow).toBe(1440);
  });

  it('never tweens the transport', () => {
    expect(motion.transport.duration).toBe(0);
    for (const name of ['hover', 'panel', 'row', 'verdict', 'menu'] as const) {
      expect(motion[name].duration).toBeGreaterThan(0);
      expect(motion[name].duration).toBeLessThanOrEqual(220);
    }
  });

  it('fixes the shell at the measurements of 6.6', () => {
    expect(shell.railWidth).toBe(48);
    expect(shell.stripHeight).toBe(32);
    expect(shell.inspectorWidth).toBe(360);
  });
});
