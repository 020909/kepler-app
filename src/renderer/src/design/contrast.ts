/**
 * Contrast, as arithmetic rather than an opinion.
 *
 * The registry fixes the palette; whether two of its colours are readable together is a ratio, and
 * a ratio can be computed. This module holds the WCAG relative-luminance formula and the pairs the
 * product actually puts on screen, so "the text is readable" is a number a test can check against
 * the AA threshold instead of a claim in a design document.
 *
 * Every pair is judged per theme, because there are two palettes and one of them reads on #1F1F1F
 * while the other reads on #E9E9E9. A value that passes in one theme says nothing about the other:
 * the dark palette's amber is 13:1 on its own card and 1.5:1 on the light one.
 *
 * `ash` and `stone` are deliberately outside the information pairs: the registry says they are for
 * disabled text and for marks, never for information, so they are exempt from the body-text
 * threshold in the same way a disabled control is exempt from WCAG. Anything that carries a word a
 * person must read is in the table below and must pass.
 */
import { THEME_NAMES, themeValues, type ColorTokenName, type ThemeName } from './tokens.ts';

export type Rgb = { readonly r: number; readonly g: number; readonly b: number };

/** Parses the registry's hex colours. A translucent colour is composited over its backdrop first. */
export function parseColor(value: string): Rgb & { readonly alpha: number } {
  if (value.startsWith('#')) {
    const hex = value.slice(1);
    const full = hex.length === 3 ? hex.split('').map((character) => character + character).join('') : hex;
    const number = Number.parseInt(full, 16);
    return { r: (number >> 16) & 255, g: (number >> 8) & 255, b: number & 255, alpha: 1 };
  }
  const match = /^rgba?\(([^)]+)\)$/.exec(value);
  if (match === null) throw new Error(`Cannot read colour ${value}`);
  const parts = (match[1] ?? '').split(',').map((part) => Number.parseFloat(part.trim()));
  return { r: parts[0] ?? 0, g: parts[1] ?? 0, b: parts[2] ?? 0, alpha: parts[3] ?? 1 };
}

/** Compositing a translucent foreground over an opaque backdrop, which is what a browser paints. */
export function composite(foreground: Rgb & { readonly alpha: number }, backdrop: Rgb): Rgb {
  const mix = (front: number, back: number): number => Math.round(front * foreground.alpha + back * (1 - foreground.alpha));
  return { r: mix(foreground.r, backdrop.r), g: mix(foreground.g, backdrop.g), b: mix(foreground.b, backdrop.b) };
}

function channel(value: number): number {
  const scaled = value / 255;
  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2.1 relative luminance. */
export function luminance(color: Rgb): number {
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

/** The contrast ratio between two opaque colours, from 1 to 21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const first = luminance(a);
  const second = luminance(b);
  const [high, low] = first > second ? [first, second] : [second, first];
  return (high + 0.05) / (low + 0.05);
}

/** The AA thresholds: 4.5 for body text, 3 for large text and for a non-text mark. */
export const AA = { text: 4.5, large: 3 } as const;

export const THEMES: readonly ThemeName[] = THEME_NAMES;

/** The surfaces text is painted on. */
const SURFACES = ['canvas', 'well', 'surface', 'elevated', 'card'] as const;

/** The colours that carry a word, a number or a selected state. */
const INFORMATION = ['ink', 'body', 'mute', 'accent', 'pass', 'warn', 'fail', 'info'] as const;

export interface ContrastPair {
  readonly foreground: string;
  readonly background: string;
  readonly ratio: number;
  readonly threshold: number;
  readonly passes: boolean;
}

/** Every information colour on every surface, in one theme: the table the test judges. */
export function contrastPairs(theme: ThemeName = 'dark'): readonly ContrastPair[] {
  const values = themeValues[theme];
  const pairs: ContrastPair[] = [];
  for (const backdrop of SURFACES) {
    const background = parseColor(values[backdrop]);
    for (const name of INFORMATION) {
      const foreground = composite(parseColor(values[name]), background);
      const ratio = contrastRatio(foreground, background);
      pairs.push({ foreground: name, background: backdrop, ratio, threshold: AA.text, passes: ratio >= AA.text });
    }
  }
  return pairs;
}

/** The pairs that fail AA in a theme, which the test asserts is empty. */
export function failingPairs(theme: ThemeName = 'dark'): readonly ContrastPair[] {
  return contrastPairs(theme).filter((pair) => !pair.passes);
}

/**
 * The label on a control filled with a token, which is a pair the surface table cannot see.
 *
 * A filled primary is a light fill in the dark theme and a dark one in the light theme, so its
 * label is the one colour in the ramp that has to invert with it. `--on-accent` exists for this
 * pair and nothing else.
 */
export function filledPairs(theme: ThemeName = 'dark'): readonly ContrastPair[] {
  const values = themeValues[theme];
  const background = parseColor(values.accent);
  const foreground = parseColor(values['on-accent']);
  const ratio = contrastRatio(foreground, background);
  return [{ foreground: 'on-accent on accent', background: 'accent', ratio, threshold: AA.text, passes: ratio >= AA.text }];
}

/**
 * The blue, at the threshold a non-text mark owes: 3:1, not 4.5:1.
 *
 * A focus ring, a selected chip's rule and a playhead are shapes rather than words, so the rule that
 * governs them is WCAG's large-and-graphical threshold. This is the pair table for `--focus` and it
 * is judged against every surface in both themes, because a ring lands on whichever rung the thing
 * it focuses happens to sit on.
 */
export function focusPairs(theme: ThemeName = 'dark'): readonly ContrastPair[] {
  const values = themeValues[theme];
  return SURFACES.map((backdrop) => {
    const background = parseColor(values[backdrop]);
    const foreground = parseColor(values.focus);
    const ratio = contrastRatio(foreground, background);
    return { foreground: 'focus', background: backdrop, ratio, threshold: AA.large, passes: ratio >= AA.large };
  });
}

/** The value of one token in one theme, for a test that needs the string. */
export function tokenValue(theme: ThemeName, name: ColorTokenName): string {
  return themeValues[theme][name];
}
