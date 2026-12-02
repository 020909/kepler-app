/**
 * Contrast, as arithmetic rather than an opinion.
 *
 * The registry fixes the palette; whether two of its colours are readable together is a ratio, and
 * a ratio can be computed. This module holds the WCAG relative-luminance formula and the pairs the
 * product actually puts on screen, so "the text is readable" is a number a test can check against
 * the AA threshold instead of a claim in a design document.
 *
 * `ash` and `stone` are deliberately outside the information pairs: the registry says they are for
 * disabled text and for marks, never for information, so they are exempt from the body-text
 * threshold in the same way a disabled control is exempt from WCAG. Anything that carries a word a
 * person must read is in the table below and must pass.
 */
import { colorTokens } from './tokens.ts';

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

/** Every information colour on every surface: the table the test judges. */
export function contrastPairs(): readonly ContrastPair[] {
  const pairs: ContrastPair[] = [];
  for (const backdrop of SURFACES) {
    const background = parseColor(colorTokens[backdrop].value);
    for (const name of INFORMATION) {
      const foreground = composite(parseColor(colorTokens[name].value), background);
      const ratio = contrastRatio(foreground, background);
      pairs.push({ foreground: name, background: backdrop, ratio, threshold: AA.text, passes: ratio >= AA.text });
    }
  }
  return pairs;
}

/** The pairs that fail AA, which the test asserts is empty. */
export function failingPairs(): readonly ContrastPair[] {
  return contrastPairs().filter((pair) => !pair.passes);
}
