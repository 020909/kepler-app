#!/usr/bin/env node
/**
 * Writes src/renderer/src/design/tokens.generated.css from the registry, or with
 * --check, exits 1 when the file on disk has drifted from it, or when a stylesheet
 * in the renderer reads a variable the registry does not emit, or when a stylesheet
 * writes a colour the registry does not own.
 *
 * Three checks, because each is blind to the other two. A generated stylesheet can match
 * the registry exactly while eleven sheets read `var(--void)` and the browser drops every
 * declaration that mentions it; and both of those pass while a rule carries a hex, which
 * has no theme, no contrast assertion and no owner.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const target = path.join(root, 'src/renderer/src/design/tokens.generated.css');
const renderer = path.join(root, 'src/renderer/src');

const { emitTokensCss, rawColours, unemittedReads } = await import(
  path.join(root, 'src/renderer/src/design/emit.ts').replace(/\\/g, '/')
);

const expected = emitTokensCss();
const check = process.argv.includes('--check');

if (check) {
  let actual = '';
  try {
    actual = await readFile(target, 'utf8');
  } catch {
    console.error(`tokens: ${path.relative(root, target)} is missing. Run \`pnpm tokens:emit\`.`);
    process.exit(1);
  }
  if (actual !== expected) {
    console.error(
      `tokens: ${path.relative(root, target)} does not match the registry. Run \`pnpm tokens:emit\`.`,
    );
    process.exit(1);
  }
  const sheets = await stylesheets();
  const unreadable = unemittedReads(sheets);
  if (unreadable.length > 0) {
    console.error(
      `tokens: ${unreadable.length} declaration${unreadable.length === 1 ? '' : 's'} read${unreadable.length === 1 ? 's' : ''} a variable the registry does not emit, so the browser drops the whole declaration:`,
    );
    for (const line of unreadable) console.error(`  ${line}`);
    process.exit(1);
  }
  const raw = rawColours(sheets);
  if (raw.length > 0) {
    console.error(
      `tokens: ${raw.length} declaration${raw.length === 1 ? '' : 's'} ${raw.length === 1 ? 'carries' : 'carry'} a raw colour, which has no theme, no contrast assertion and no owner. Use a token from the registry, or color-mix over one:`,
    );
    for (const one of raw) console.error(`  ${one.path}:${one.line}: ${one.declaration}`);
    process.exit(1);
  }
  console.log('tokens: stylesheet matches the registry, every variable a stylesheet reads is emitted, and no stylesheet writes a raw colour.');
} else {
  await writeFile(target, expected);
  console.log(`tokens: wrote ${path.relative(root, target)}`);
}

/** Every stylesheet under the renderer except the generated one, which is the registry's own voice. */
async function stylesheets() {
  const sheets = [];
  for (const entry of await readdir(renderer, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.css')) continue;
    const file = path.join(entry.parentPath ?? entry.path, entry.name);
    if (file === target) continue;
    sheets.push({ path: path.relative(root, file), text: await readFile(file, 'utf8') });
  }
  return sheets.sort((a, b) => a.path.localeCompare(b.path));
}
