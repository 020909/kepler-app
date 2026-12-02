/**
 * The gallery suite's view of the real stylesheets.
 *
 * The kit's rules live in CSS files, and a test that asserts a class name proves nothing about what
 * a person sees. So the suite loads the stylesheets the renderer actually ships — `app.css` and
 * everything it imports, expanded here because jsdom does not fetch `@import` — puts them in the
 * document, and reads `getComputedStyle`. Every number in `docs/design/audit.md` that a test can
 * reach is measured this way: the declaration the browser is given, resolved.
 *
 * Two limits, stated where they matter:
 *
 * - jsdom resolves `var()` and `color-mix()` in computed styles (proved on `color-mix` by a badge's
 *   background arriving as `color(srgb …)`), and it applies a `:focus-visible` rule once the element
 *   is focused. It does not lay anything out, so geometry — a row's height, a baseline — is measured
 *   in the Electron pass, never here.
 * - A media query is not evaluated, so `prefers-reduced-motion` and `max-height` are read from the
 *   stylesheet text rather than from a computed style.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const ROOT = process.cwd();
const ENTRY = join(ROOT, 'src/renderer/src/app.css');

/** The packages' imports: a fonts package and Tailwind's reset, neither of which this suite reads. */
const SKIPPED = /^(@fontsource|tailwindcss)/;

/** `@import './x.css';` in a file, as paths. Absolute, so a stylesheet can be read from anywhere. */
function importsOf(file: string): readonly string[] {
  const css = readFileSync(file, 'utf8');
  const found: string[] = [];
  for (const match of css.matchAll(/@import\s+['"]([^'"]+)['"]/g)) {
    const specifier = match[1] ?? '';
    if (SKIPPED.test(specifier)) continue;
    found.push(resolve(dirname(file), specifier));
  }
  return found;
}

/** Every stylesheet the renderer ships, in the order `app.css` loads them, family by family. */
function stylesheets(file: string = ENTRY, seen: readonly string[] = []): readonly string[] {
  if (seen.includes(file)) return [];
  const imported = importsOf(file);
  return [...imported.flatMap((next) => stylesheets(next, [...seen, file])), file];
}

let installed = false;

/** The renderer's whole cascade, in the test document once. */
export function installStyles(): void {
  if (installed) return;
  const text = stylesheets()
    .map((file) => `/* ${relative(ROOT, file)} */\n${stripComments(readFileSync(file, 'utf8'))}`)
    .filter((block) => !block.trimEnd().endsWith('.css */'))
    .join('\n');
  const style = document.createElement('style');
  style.setAttribute('data-kit-suite', 'styles');
  /**
   * Tailwind's `@theme inline` is where `--font-sans` and `--font-mono` are declared, and jsdom
   * cannot read an at-rule it does not know: without this the whole document computes `monospace`
   * and a test about which family a node reads would pass on nothing. Tailwind compiles the block
   * to `:root`, so the suite does the same rather than inventing a value.
   */
  style.textContent = text.replace(/@theme inline\s*\{/g, ':root {');
  document.head.append(style);
  installed = true;
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

export type Rgba = { readonly r: number; readonly g: number; readonly b: number; readonly alpha: number };

/** jsdom's computed colour: a hex, `rgb()`, `rgba()`, or `color(srgb r g b / a)` from a `color-mix()`. */
export function colourOf(value: string): Rgba {
  const text = value.trim();
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(text);
  if (hex !== null) {
    const digits = hex[1] ?? '';
    const full = digits.length === 3 ? digits.split('').map((one) => one + one).join('') : digits;
    const number = Number.parseInt(full, 16);
    return { r: (number >> 16) & 255, g: (number >> 8) & 255, b: number & 255, alpha: 1 };
  }
  const srgb = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)$/.exec(text);
  if (srgb !== null) {
    return {
      r: Math.round(Number(srgb[1]) * 255),
      g: Math.round(Number(srgb[2]) * 255),
      b: Math.round(Number(srgb[3]) * 255),
      alpha: srgb[4] === undefined ? 1 : Number(srgb[4]),
    };
  }
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)$/.exec(text);
  if (rgb === null) throw new Error(`cannot read the colour ${JSON.stringify(value)}`);
  return {
    r: Math.round(Number(rgb[1])),
    g: Math.round(Number(rgb[2])),
    b: Math.round(Number(rgb[3])),
    alpha: rgb[4] === undefined ? 1 : Number(rgb[4]),
  };
}

/** A colour painted over an opaque one, which is what a browser composites. */
export function over(foreground: Rgba, backdrop: Rgba): Rgba {
  const mix = (front: number, back: number): number => Math.round(front * foreground.alpha + back * (1 - foreground.alpha));
  return { r: mix(foreground.r, backdrop.r), g: mix(foreground.g, backdrop.g), b: mix(foreground.b, backdrop.b), alpha: 1 };
}

function channel(value: number): number {
  const scaled = value / 255;
  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

export function luminance(colour: Rgba): number {
  return 0.2126 * channel(colour.r) + 0.7152 * channel(colour.g) + 0.0722 * channel(colour.b);
}

/** WCAG 2.1, 1 to 21. */
export function contrastRatio(a: Rgba, b: Rgba): number {
  const [high, low] = luminance(a) > luminance(b) ? [a, b] : [b, a];
  return (luminance(high) + 0.05) / (luminance(low) + 0.05);
}

/**
 * OKLCH lightness, 0 to 100.
 *
 * The one number a "two steps are different" claim can rest on that survives a grey ladder: two
 * greys a person can tell apart have an L that differs, and sRGB distance does not say how much.
 * The matrix is Björn Ottosson's, applied to linear-light sRGB.
 */
export function oklchLightness(colour: Rgba): number {
  const linear = (value: number): number => channel(value);
  const r = linear(colour.r);
  const g = linear(colour.g);
  const b = linear(colour.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return 100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s);
}

/** The distance between two colours on that axis, in the same 0 to 100 units. */
export function lightnessStep(a: Rgba, b: Rgba): number {
  return Math.abs(oklchLightness(a) - oklchLightness(b));
}

/**
 * True for a colour a person would call blue: the blue channel carries it, and both other channels
 * are far enough below that it is a hue rather than a grey with a cast.
 */
export function isBlue(colour: Rgba): boolean {
  return colour.alpha > 0.05 && colour.b - Math.max(colour.r, colour.g) > 40;
}

/** The computed value of one property on one element, as jsdom resolves it. */
export function computed(element: Element, property: string, pseudo?: string): string {
  return getComputedStyle(element, pseudo ?? null).getPropertyValue(property);
}
