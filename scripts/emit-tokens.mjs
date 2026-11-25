#!/usr/bin/env node
/**
 * Writes src/renderer/src/design/tokens.generated.css from the registry, or with
 * --check, exits 1 when the file on disk has drifted from it.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const target = path.join(root, 'src/renderer/src/design/tokens.generated.css');

const { emitTokensCss } = await import(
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
  console.log('tokens: stylesheet matches the registry.');
} else {
  await writeFile(target, expected);
  console.log(`tokens: wrote ${path.relative(root, target)}`);
}
