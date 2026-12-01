/**
 * The launch gate, read rather than remembered.
 *
 * Twenty rows live in `docs/launch-gate.md`. This prints them and exits 1 while any is
 * unchecked, so a release is a command a person runs rather than a list somebody meant to
 * read. It is deliberately separate from `release:check`, which boots the packaged app and
 * answers a different question.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const file = path.join(root, 'docs', 'launch-gate.md');
let text;
try {
  text = await readFile(file, 'utf8');
} catch {
  console.error('launch:gate: docs/launch-gate.md is missing, so nothing can be checked.');
  process.exit(1);
}

const rows = [...text.matchAll(/^- \[( |x)\] (\d+)\. (.+)$/gm)].map((match) => ({
  checked: match[1] === 'x',
  number: match[2],
  text: match[3],
}));

if (rows.length !== 20) {
  console.error(`launch:gate: expected 20 rows, found ${rows.length}. A gate with the wrong count is not the gate.`);
  process.exit(1);
}

for (const row of rows) console.log(`${row.checked ? 'x' : ' '} ${row.number.padStart(2)}. ${row.text}`);
const open = rows.filter((row) => !row.checked).length;
console.log(`\nlaunch:gate: ${20 - open} of 20 checked, ${open} open.`);
process.exit(open === 0 ? 0 : 1);
