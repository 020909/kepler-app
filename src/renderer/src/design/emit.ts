/**
 * Emits the token stylesheet from the registry in ./tokens.ts.
 *
 * Run `pnpm tokens:emit` after editing the registry, and `pnpm tokens:check`
 * (which the build runs) to prove the stylesheet still matches it.
 */
import {
  colorTokens,
  density,
  fonts,
  fontWeights,
  frameRates,
  motion,
  radii,
  shell,
  spaceScale,
  themeValues,
  typeScale,
} from './tokens.ts';

const HEADER = `/*
 * Generated from src/renderer/src/design/tokens.ts by scripts/emit-tokens.mjs.
 * Do not edit: edit the registry and run \`pnpm tokens:emit\`.
 *
 * Two themes, one set of names. Dark is the default. Light is selected by the operating
 * system's \`prefers-color-scheme\` and overridden by an explicit \`data-theme\` on the root
 * element, which is the appearance setting's own switch: \`dark\` or \`light\` pins the theme,
 * and its absence follows the system.
 */
`;

/** The colour declarations for one theme, in the registry's own order. */
function colorBlock(values: Readonly<Record<string, string>>): string {
  return Object.keys(colorTokens)
    .map((name) => `  --${name}: ${values[name]};`)
    .join('\n');
}

function typeBlock(): string {
  return Object.entries(typeScale)
    .map(([name, token]) => `  --type-${name}: ${token.size}px;\n  --leading-${name}: ${token.line}px;`)
    .join('\n');
}

function spaceBlock(): string {
  const steps = spaceScale.map((step) => `  --space-${step}: ${step}px;`).join('\n');
  const weight = fontWeights.map((weight) => `  --weight-${weight}: ${weight};`).join('\n');
  const radius = Object.entries(radii)
    .map(([name, value]) => `  --radius-${name}: ${value}px;`)
    .join('\n');
  const shellVars = Object.entries(shell)
    .map(([name, value]) => `  --${camelToKebab(name)}: ${value}px;`)
    .join('\n');
  return [steps, weight, radius, shellVars].join('\n');
}

/** A duration group with the two numbers a surface that also leaves needs. `out` and `rise` are optional. */
interface MotionGroup {
  readonly duration: number;
  readonly easing: string;
  readonly out?: number;
  readonly rise?: number;
}

function motionBlock(): string {
  const groups: Record<string, MotionGroup> = motion;
  return Object.entries(groups)
    .map(([name, token]) => {
      const lines = [`  --motion-${name}: ${token.duration}ms;`, `  --ease-${name}: ${token.easing};`];
      if (token.out !== undefined) lines.push(`  --motion-${name}-out: ${token.out}ms;`);
      if (token.rise !== undefined) lines.push(`  --motion-${name}-rise: ${token.rise}px;`);
      return lines.join('\n');
    })
    .join('\n');
}

/**
 * The 30 fps resource mode, as the stylesheet's half of it.
 *
 * A frame at 30 fps is 33.3 ms, so every duration in the scale is rounded up onto that grid: a
 * 120 ms hover becomes 133.3 ms, four frames instead of seven. The numbers are computed here rather
 * than written in a stylesheet, because a duration with a frame rate is a token and a token has one
 * owner. `--frame-ms` is the grid itself, and the renderer's own paint gate reads the same rate from
 * the registry through `design/frame-budget.ts`.
 */
function frameBlock(): string {
  const frameMs = 1000 / frameRates.power;
  const groups: Record<string, MotionGroup> = motion;
  const rounded = Object.entries(groups)
    .filter(([, token]) => token.duration > 0)
    .map(([name, token]) => `  --motion-${name}: ${roundTo(frameMs, token.duration)}ms;`)
    .join('\n');
  return `:root[data-frame-cap='${frameRates.power}'] {
  --frame-ms: ${Math.round(frameMs * 10) / 10}ms;
  --frame-cap: ${frameRates.power};
${rounded}
}

:root[data-frame-cap='${frameRates.full}'] {
  --frame-ms: ${Math.round((1000 / frameRates.full) * 10) / 10}ms;
  --frame-cap: ${frameRates.full};
}`;
}

/** The shortest whole number of frames at `frameMs` that still holds `durationMs`. */
function roundTo(frameMs: number, durationMs: number): number {
  return Math.round(Math.ceil(durationMs / frameMs) * frameMs * 10) / 10;
}

/**
 * Tailwind 4 reads its theme from `@theme`. Only the type and font tokens are
 * mapped here: colour is read through the custom properties directly so that a
 * token has exactly one name, and the shell never grows a second vocabulary.
 */
function tailwindThemeBlock(): string {
  const text = Object.entries(typeScale)
    .map(
      ([name]) =>
        `  --text-${name}: var(--type-${name});\n  --text-${name}--line-height: var(--leading-${name});`,
    )
    .join('\n');
  return `@theme inline {
  --font-sans: ${fonts.interface.stack};
  --font-mono: ${fonts.mono.stack};
${text}
}`;
}

function camelToKebab(value: string): string {
  return value.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

/**
 * The variables a stylesheet reads that nothing defines, as `file: --name` lines.
 *
 * A declaration whose variable resolves to nothing is dropped by the browser whole, so
 * the failure is invisible: an overlay keeps a scrim it never paints and the surface just
 * looks calmer than the design says. Comparing the emitted stylesheet against the registry
 * proves the registry is written down; only this proves the sheets are reading what it wrote.
 *
 * A variable a sheet declares itself counts as defined — a component is allowed a local one
 * — and the generated stylesheet is the registry's own voice, so pass the other sheets.
 */
export function unemittedReads(
  sheets: readonly { readonly path: string; readonly text: string }[],
): string[] {
  const declared = new Set(
    [...emitTokensCss().matchAll(/^\s+(--[a-z0-9-]+):/gm)].map((match) => match[1]!),
  );
  for (const sheet of sheets) {
    for (const match of sheet.text.matchAll(/(--[a-z0-9-]+)\s*:/g)) declared.add(match[1]!);
  }
  const missing: string[] = [];
  for (const sheet of sheets) {
    for (const match of sheet.text.matchAll(/var\((--[a-z0-9-]+)/g)) {
      const name = match[1]!;
      if (!declared.has(name)) missing.push(`${sheet.path}: ${name}`);
    }
  }
  return missing;
}

function themeBlock(): string {
  const light = colorBlock(themeValues.light);
  const dark = colorBlock(themeValues.dark);
  return `:root {
  color-scheme: dark;
${dark}
${typeBlock()}
${spaceBlock()}
${motionBlock()}
  --row-height: ${density.compact}px;
  --field-height: ${density.field}px;
}

/*
 * The system's preference, unless the appearance setting has pinned a theme. The \`not\` is what
 * makes an explicit \`data-theme="dark"\` survive a light operating system.
 */
@media (prefers-color-scheme: light) {
  :root:not([data-theme='dark']) {
    color-scheme: light;
${indent(light, 4)}
  }
}

/* The explicit setting. It wins over the media query by coming last, at the same specificity. */
:root[data-theme='light'] {
  color-scheme: light;
${indent(light, 2)}
}

/*
 * A subtree may pin a theme.
 *
 * The two blocks above are the document's theme; these are the same values reachable from any
 * element. A custom property an element declares beats the one it inherits, so a dark island
 * inside a light page is one attribute rather than an override of every token — which is how the
 * gallery holds the dark kit and the light kit in one frame, and the reason a component's states
 * can be judged in both themes without two windows.
 */
[data-theme='dark'] {
  color-scheme: dark;
${indent(dark, 2)}
}

[data-theme='light'] {
  color-scheme: light;
${indent(light, 2)}
}

@media (min-width: ${density.compactBelow}px) {
  :root {
    --row-height: ${density.regular}px;
  }
}`;
}

/** Re-indents an emitted block so a nested theme reads as nested rather than as pasted. */
function indent(block: string, spaces: number): string {
  const pad = ' '.repeat(spaces);
  return block
    .split('\n')
    .map((line) => pad + line)
    .join('\n');
}

export function emitTokensCss(): string {
  return [HEADER, themeBlock(), '', frameBlock(), '', tailwindThemeBlock(), ''].join('\n');
}

/**
 * A raw colour: a value written in a stylesheet that the registry does not own.
 *
 * `tokens:check` already proves the generated stylesheet matches the registry, and `unemittedReads`
 * proves a sheet reads variables that exist. Neither can see the other failure, which is the one that
 * actually happened on this build: a colour typed straight into a rule. A hex in a stylesheet is a
 * value with no theme, no contrast assertion and no owner, so it survives every gate and paints the
 * same in both themes until somebody notices one screen at a time.
 */
export interface RawColour {
  /** The sheet, relative to the repository root. */
  readonly path: string;
  /** 1-based, so a report points at the line an editor jumps to. */
  readonly line: number;
  /** The declaration, trimmed, as the failure message shows it. */
  readonly declaration: string;
}

/** The functions that mean a colour literal, whatever property they appear in. */
const COLOUR_FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;
/** A hex literal. `url(#id)` is a fragment, not a colour, and is stripped before this runs. */
const HEX = /#[0-9a-f]{3,8}\b/i;
/** The properties a named colour may appear in. A word in `font-family` is not a colour. */
const COLOUR_PROPERTY = /color|background|border|outline|shadow|fill|stroke/i;
/** Keywords that are not a colour a person chose. */
const NOT_A_COLOUR = new Set(['transparent', 'currentcolor', 'none', 'inherit', 'initial', 'unset', 'revert', 'auto']);

/**
 * The 148 named colours of CSS Color 4. Listed rather than guessed at, because "a named colour"
 * has to mean every one of them or the check is a rule about the colours somebody remembered.
 */
const NAMED_COLOURS = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown
  burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan
  darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid
  darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet
  deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro
  ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki
  lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow
  lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray
  lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine
  mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise
  mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab
  orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru
  pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown
  seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan
  teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen`.split(/\s+/),
);

/**
 * Every raw colour in the sheets, as `path:line`, in file order.
 *
 * Selectors are not scanned — only declaration values are — so an id like `#root` is not a colour,
 * and a hex inside a comment is not either: comments are blanked before anything is read, with their
 * newlines kept so a line number still points at the line somebody is about to edit.
 */
export function rawColours(
  sheets: readonly { readonly path: string; readonly text: string }[],
): readonly RawColour[] {
  const found: RawColour[] = [];
  for (const sheet of sheets) {
    const text = sheet.text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
    for (const rule of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const body = rule[2] ?? '';
      const bodyStart = (rule.index ?? 0) + (rule[1]?.length ?? 0) + 1;
      for (const declaration of body.matchAll(/([a-z-]+)\s*:\s*([^;]+)/gi)) {
        const property = declaration[1] ?? '';
        const value = (declaration[2] ?? '').trim();
        const offset = bodyStart + (declaration.index ?? 0);
        if (!isRawColour(property, value)) continue;
        found.push({
          path: sheet.path,
          line: countLines(text, offset),
          declaration: `${property}: ${value.replace(/\s+/g, ' ')}`,
        });
      }
    }
  }
  return found;
}

/** Whether one declaration carries a colour the registry does not own. */
function isRawColour(property: string, value: string): boolean {
  const withoutFragments = value.replace(/url\([^)]*\)/g, '');
  if (HEX.test(withoutFragments) || COLOUR_FUNCTION.test(withoutFragments)) return true;
  if (!COLOUR_PROPERTY.test(property)) return false;
  return [...withoutFragments.toLowerCase().matchAll(/[a-z]+/g)].some(
    (word) => NAMED_COLOURS.has(word[0]) && !NOT_A_COLOUR.has(word[0]),
  );
}

/** The 1-based line an offset falls on. */
function countLines(text: string, offset: number): number {
  let line = 1;
  for (let index = 0; index < offset && index < text.length; index += 1) {
    if (text[index] === '\n') line += 1;
  }
  return line;
}
