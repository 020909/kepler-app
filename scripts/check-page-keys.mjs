#!/usr/bin/env node
/**
 * The two union-merged pages cannot hold the same key twice.
 *
 * `.gitattributes` sets `merge=union` on `KEPLER_CONTEXT.md` and `KNOWN-DEFECTS.md`, which is right
 * for two lanes editing their own rows: a collision keeps both sides instead of raising a conflict.
 * The cost is that the same row written twice lands twice and nobody is ever asked to look. KEPL-81
 * hit it in flight with two `RB` rows side by side, and this page has carried two adoption-scan rows
 * — `A2b` saying `done` and `A3` saying `not started` — for the same item since the same mechanism.
 *
 * So this is a gate rather than a warning: it reads both pages as they are on disk, extracts the key
 * each item is filed under, and exits non-zero naming the key and the lines it appears at.
 *
 * The two pages are keyed differently and are read separately, because one clever regex over both
 * would match nothing in one of them and a checker that silently matches nothing is worse than none:
 *
 * - `KEPLER_CONTEXT.md` is tables. A row's key is its first cell, and the header row and the
 *   `|---|` separator are not rows. Rows before the first table are prose and carry no key.
 * - `KNOWN-DEFECTS.md` is prose. An item is a `##` heading, and its key is the heading's text.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const CONTEXT_PAGE = 'KEPLER_CONTEXT.md';
export const DEFECTS_PAGE = 'KNOWN-DEFECTS.md';

/** A table row's first cell, or null when the line is not a keyed row. */
function tableKey(line) {
  if (!line.startsWith('|')) return null;
  const cells = line.split('|');
  if (cells.length < 3) return null;
  const key = (cells[1] ?? '').trim();
  if (key === '') return null;
  if (/^[-: ]+$/.test(key)) return null;
  return key;
}

/**
 * The keys of a page's tables, skipping each table's first row.
 *
 * Every table here starts with a header — `| Step | What it is | Status |` — and the same header
 * word heads three tables, so counting it would make every page look like a duplicate.
 */
function contextKeysOf(text) {
  const keys = [];
  let inTable = false;
  let rowsSeen = 0;
  text.split('\n').forEach((line, index) => {
    const isRow = line.startsWith('|');
    if (!isRow) {
      inTable = false;
      rowsSeen = 0;
      return;
    }
    if (!inTable) {
      inTable = true;
      rowsSeen = 0;
    }
    rowsSeen += 1;
    if (rowsSeen === 1) return;
    const key = tableKey(line);
    if (key !== null) keys.push({ key, line: index + 1 });
  });
  return keys;
}

/** The heading an item is filed under in the defects page. */
function headingKey(line) {
  const match = /^##\s+(.+?)\s*$/.exec(line);
  return match === null ? null : match[1];
}

/**
 * Every key that appears more than once, with the lines it appears at. An empty array means the
 * pages are consistent, which is the only state that should reach `main`.
 */
export function duplicateKeys({ context, defects }) {
  const report = [];
  const contextKeys = new Map();
  for (const { key, line } of contextKeysOf(context)) {
    const at = contextKeys.get(key) ?? [];
    at.push(line);
    contextKeys.set(key, at);
  }
  for (const [key, lines] of contextKeys) {
    if (lines.length > 1) report.push({ page: CONTEXT_PAGE, key, lines });
  }
  const defectKeys = new Map();
  defects.split('\n').forEach((line, index) => {
    const key = headingKey(line);
    if (key === null) return;
    const at = defectKeys.get(key) ?? [];
    at.push(index + 1);
    defectKeys.set(key, at);
  });
  for (const [key, lines] of defectKeys) {
    if (lines.length > 1) report.push({ page: DEFECTS_PAGE, key, lines });
  }
  return report;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const context = await readFile(path.join(root, CONTEXT_PAGE), 'utf8');
  const defects = await readFile(path.join(root, DEFECTS_PAGE), 'utf8');
  const duplicates = duplicateKeys({ context, defects });
  if (duplicates.length > 0) {
    console.error(`pages: ${duplicates.length} key${duplicates.length === 1 ? '' : 's'} written more than once, which merge=union cannot report:`);
    for (const duplicate of duplicates) {
      console.error(`  ${duplicate.page}: ${duplicate.key} at lines ${duplicate.lines.join(', ')}`);
    }
    process.exit(1);
  }
  console.log('pages: every row and heading in the two union-merged pages is keyed once.');
}
