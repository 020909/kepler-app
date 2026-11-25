#!/usr/bin/env node
/**
 * Fails a set of renders that contains the same picture twice.
 *
 * A directory of screenshots that silently holds a duplicate looks complete and
 * proves less than it claims: two states that are meant to differ get one
 * picture, and the report says both were checked. Same class of defect as a
 * fixture that exists on disk and not in git.
 *
 *   node scripts/check-renders.mjs renders/KEPL-75
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? 'renders');
const files = readdirSync(dir)
  .filter((name) => name.endsWith('.png'))
  .sort();

const seen = new Map();
const duplicates = [];
for (const name of files) {
  const bytes = readFileSync(path.join(dir, name));
  const digest = createHash('md5').update(bytes).digest('hex');
  const first = seen.get(digest);
  if (first !== undefined) {
    duplicates.push({ digest, first, second: name, bytes: statSync(path.join(dir, name)).size });
  } else {
    seen.set(digest, name);
  }
}

console.log(`check-renders: ${files.length} images, ${seen.size} distinct`);
for (const duplicate of duplicates) {
  console.error(
    `check-renders: ${duplicate.second} is byte identical to ${duplicate.first} (${duplicate.digest}, ${duplicate.bytes} bytes)`,
  );
}
process.exit(duplicates.length === 0 ? 0 : 1);
