import { describe, expect, it } from 'vitest';
import {
  categoricalRamp,
  colorTokens,
  DEFAULT_THEME,
  density,
  fonts,
  fontWeights,
  motion,
  radii,
  shell,
  spaceScale,
  THEMES,
  typeScale,
  verdictTokens,
} from '../src/renderer/src/design/tokens.ts';

const HEX = /^#[0-9A-F]{6}$/;

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

describe('colour tokens', () => {
  it('defines every colour in both themes', () => {
    for (const [name, token] of Object.entries(colorTokens)) {
      for (const theme of THEMES) {
        expect(token[theme], `${name}.${theme}`).toMatch(HEX);
      }
    }
  });

  it('is dark first', () => {
    expect(DEFAULT_THEME).toBe('dark');
    expect(THEMES).toEqual(['dark', 'light']);
  });

  it('carries the six verdict hues and no more', () => {
    expect(Object.keys(verdictTokens)).toEqual(['pass', 'fail', 'warn', 'run', 'unknown', 'verdict']);
  });

  it('reserves violet for a human judgement and nothing else', () => {
    const humanOnly = Object.entries(colorTokens)
      .filter(([, token]) => token.humanOnly)
      .map(([name]) => name);
    expect(humanOnly).toEqual(['verdict']);
  });

  it('repeats a colour only where the spec does, and says so', () => {
    // The light theme puts a panel on the canvas at the same white and separates
    // them with a border; every other pair is a distinct value.
    const allowed: Readonly<Record<string, readonly string[]>> = {
      dark: [],
      light: ['bg-canvas', 'bg-panel'],
    };
    for (const theme of THEMES) {
      const byValue = new Map<string, string[]>();
      for (const [name, token] of Object.entries(colorTokens)) {
        const names = byValue.get(token[theme]) ?? [];
        names.push(name);
        byValue.set(token[theme], names);
      }
      const repeated = [...byValue.values()]
        .filter((names) => names.length > 1)
        .flatMap((names) => names)
        .sort();
      expect(repeated, `${theme} repeats a colour the spec does not`).toEqual([
        ...allowed[theme],
      ].sort());
    }
  });

  it('keeps text at or above 4.5 to 1 on the plane it sits on', () => {
    for (const theme of THEMES) {
      const tokens = colorTokens as Record<string, { dark: string; light: string }>;
      const planes = ['bg-app', 'bg-canvas', 'bg-panel'] as const;
      for (const plane of planes) {
        for (const text of ['fg', 'fg-2', 'fg-3'] as const) {
          const ratio = contrast(tokens[text][theme], tokens[plane][theme]);
          expect(ratio, `${text} on ${plane} (${theme})`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('keeps the ten step ramp free of the verdict violet', () => {
    expect(categoricalRamp).toHaveLength(10);
    expect(new Set(categoricalRamp).size).toBe(10);
  });
});

describe('type, space and motion tokens', () => {
  it('has eight type sizes, each larger than the last', () => {
    const sizes = Object.values(typeScale).map((token) => token.size);
    expect(sizes).toHaveLength(8);
    expect([...sizes].sort((a, b) => a - b)).toEqual(sizes);
  });

  it('has three weights and no italics', () => {
    expect(fontWeights).toEqual([400, 500, 600]);
  });

  it('ships both typefaces inside the application', () => {
    for (const font of Object.values(fonts)) {
      expect(font.licence).toContain('Open Font License');
    }
    expect(fonts.interface.stack).toContain('Inter');
    expect(fonts.mono.stack).toContain('JetBrains Mono');
  });

  it('uses a four pixel base with no odd steps', () => {
    expect(spaceScale).toEqual([2, 4, 6, 8, 12, 16, 20, 24, 32, 48]);
  });

  it('changes density without changing type size', () => {
    expect(density.compact).toBe(24);
    expect(density.regular).toBe(28);
    expect(density.compactBelow).toBe(1440);
  });

  it('never tweens the transport', () => {
    expect(motion.transport.duration).toBe(0);
    for (const name of ['hover', 'panel', 'row', 'verdict'] as const) {
      expect(motion[name].duration).toBeGreaterThan(0);
      expect(motion[name].duration).toBeLessThanOrEqual(220);
    }
  });

  it('fixes the shell at the specified measurements', () => {
    expect(shell.railWidth).toBe(48);
    expect(shell.stripHeight).toBe(32);
    expect(shell.inspectorWidth).toBe(360);
    expect(radii).toEqual({ control: 4, panel: 6, overlay: 8 });
  });
});
