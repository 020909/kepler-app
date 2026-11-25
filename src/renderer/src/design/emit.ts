/**
 * Emits the token stylesheet from the registry in ./tokens.ts.
 *
 * Run `pnpm tokens:emit` after editing the registry, and `pnpm tokens:check`
 * (which the build runs) to prove the stylesheet still matches it.
 */
import {
  DEFAULT_THEME,
  THEMES,
  THEME_ATTRIBUTE,
  categoricalRamp,
  colorTokens,
  density,
  fonts,
  fontWeights,
  motion,
  radii,
  shell,
  spaceScale,
  typeScale,
  type ThemeName,
} from './tokens.ts';

const HEADER = `/*
 * Generated from src/renderer/src/design/tokens.ts by scripts/emit-tokens.mjs.
 * Do not edit: edit the registry and run \`pnpm tokens:emit\`.
 */
`;

function colorBlock(theme: ThemeName): string {
  const lines = Object.entries(colorTokens).map(([name, token]) => `  --${name}: ${token[theme]};`);
  return lines.join('\n');
}

function themeSelector(theme: ThemeName): string {
  return theme === DEFAULT_THEME ? ':root' : `:root[${THEME_ATTRIBUTE}='${theme}']`;
}

function themeBlock(theme: ThemeName): string {
  return `${themeSelector(theme)} {
  color-scheme: ${theme};
${colorBlock(theme)}
}`;
}

function typeBlock(): string {
  return Object.entries(typeScale)
    .map(([name, token]) => `  --type-${name}: ${token.size}px;\n  --leading-${name}: ${token.line}px;`)
    .join('\n');
}

function spaceBlock(): string {
  const steps = spaceScale.map((step) => `  --space-${step}: ${step}px;`).join('\n');
  const weight = fontWeights.map((w) => `  --weight-${w}: ${w};`).join('\n');
  const radius = Object.entries(radii)
    .map(([name, value]) => `  --radius-${name}: ${value}px;`)
    .join('\n');
  const shellVars = Object.entries(shell)
    .map(([name, value]) => `  --${camelToKebab(name)}: ${value}px;`)
    .join('\n');
  const ramp = categoricalRamp.map((hex, i) => `  --cat-${i + 1}: ${hex};`).join('\n');
  return [steps, weight, radius, shellVars, ramp].join('\n');
}

function motionBlock(): string {
  return Object.entries(motion)
    .map(([name, token]) => `  --motion-${name}: ${token.duration}ms;\n  --ease-${name}: ${token.easing};`)
    .join('\n');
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

export function emitTokensCss(): string {
  const bases = THEMES.map(themeBlock).join('\n\n');
  return [
    HEADER,
    bases,
    `:root {
${typeBlock()}
${spaceBlock()}
${motionBlock()}
  --row-height: ${density.compact}px;
}

@media (min-width: ${density.compactBelow}px) {
  :root {
    --row-height: ${density.regular}px;
  }
}
`,
    tailwindThemeBlock(),
    '',
  ].join('\n');
}
