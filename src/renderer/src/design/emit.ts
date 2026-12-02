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

function motionBlock(): string {
  return Object.entries(motion)
    .map(([name, token]) => `  --motion-${name}: ${token.duration}ms;\n  --ease-${name}: ${token.easing};`)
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
  const rounded = Object.entries(motion)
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
  return `:root {
  color-scheme: dark;
${colorBlock(themeValues.dark)}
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
