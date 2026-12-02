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

  it('has no light theme to switch to', () => {
    for (const token of Object.values(colorTokens)) {
      expect(Object.keys(token)).not.toContain('light');
      expect(Object.keys(token)).not.toContain('dark');
    }
  });

  it('carries the surface ladder as four steps, lightest last', () => {
    const ladder = [surfaceTokens.canvas, surfaceTokens.surface, surfaceTokens.elevated, surfaceTokens.card];
    const values = ladder.map((token) => luminance(token.value));
    expect([...values].sort((a, b) => a - b)).toEqual(values);
    expect(elevation.model).toBe('surface-ladder');
    expect(elevation.levels).toEqual(['canvas', 'surface', 'elevated', 'card']);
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
    expect(Object.keys(accentTokens)).toEqual(['accent', 'accent-pressed', 'accent-soft']);
    expect(accentTokens.accent.value).toBe('#EDEDED');
    // A3: the chrome is grey. Any channel that is not equal to its neighbours is a tint.
    for (const token of [accentTokens.accent, accentTokens['accent-pressed']]) {
      const hex = token.value.slice(1);
      expect(hex.slice(0, 2), token.value).toBe(hex.slice(2, 4));
      expect(hex.slice(2, 4), token.value).toBe(hex.slice(4, 6));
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
        const spread = Math.max(r, g, b) - Math.min(r, g, b);
        expect(spread, `${name} is ${token.value}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('keeps the information ramp at 4.5 to 1 on every surface it is used on', () => {
    const planes = ['canvas', 'surface', 'elevated', 'card'] as const;
    for (const plane of planes) {
      for (const text of ['ink', 'body', 'charcoal', 'mute'] as const) {
        const ratio = contrast(textTokens[text].value, surfaceTokens[plane].value);
        expect(ratio, `${text} on ${plane}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('keeps disabled and least emphasis text out of the information ramp', () => {
    expect(contrast(textTokens.ash.value, surfaceTokens.canvas.value)).toBeLessThan(4.5);
    expect(contrast(textTokens.stone.value, surfaceTokens.canvas.value)).toBeLessThan(4.5);
  });
});

describe('type, space, radii and motion', () => {
  it('ships Geist and Geist Mono inside the application, under the OFL', () => {
    expect(fonts.interface.stack).toContain('Geist');
    expect(fonts.mono.stack).toContain('Geist Mono');
    for (const font of Object.values(fonts)) {
      expect(font.licence).toContain('Open Font License');
    }
  });

  it('keeps the design document scaling, compressed to tool sizes', () => {
    const sizes = Object.values(typeScale).map((token) => token.size);
    expect(sizes).toEqual([12, 13, 14, 15, 17, 24, 30, 44, 64]);
    expect(fontWeights).toEqual([400, 500, 600]);
  });

  it('keeps the eight pixel spacing base and the document tight steps', () => {
    expect(spaceScale).toEqual([2, 4, 8, 12, 16, 24, 32]);
  });

  it('keeps the radius vocabulary between 4 and 16, plus full', () => {
    expect(radii).toEqual({ xs: 4, sm: 6, md: 8, lg: 10, xl: 16, full: 9999 });
  });

  it('changes density without changing type size', () => {
    expect(density.compact).toBe(30);
    expect(density.regular).toBe(32);
    expect(density.compactBelow).toBe(1440);
  });

  it('never tweens the transport', () => {
    expect(motion.transport.duration).toBe(0);
    for (const name of ['hover', 'panel', 'row', 'verdict'] as const) {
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
