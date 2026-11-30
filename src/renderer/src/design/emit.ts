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
  motion,
  radii,
  shell,
  spaceScale,
  typeScale,
} from './tokens.ts';

const HEADER = `/*
 * Generated from src/renderer/src/design/tokens.ts by scripts/emit-tokens.mjs.
 * Do not edit: edit the registry and run \`pnpm tokens:emit\`.
 *
 * One theme. There is no light variant and no attribute switches these values.
 */
`;

function colorBlock(): string {
  return Object.entries(colorTokens)
    .map(([name, token]) => `  --${name}: ${token.value};`)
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

export function emitTokensCss(): string {
  return [
    HEADER,
    `:root {
  color-scheme: dark;
${colorBlock()}
${typeBlock()}
${spaceBlock()}
${motionBlock()}
  --row-height: ${density.compact}px;
  --field-height: ${density.field}px;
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
