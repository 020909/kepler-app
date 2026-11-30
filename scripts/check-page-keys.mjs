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
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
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

const NAME_PATTERN = /\b\d+\.\d+[a-z]?\b|\b[A-Z]\d+[a-z]?\b/g;

/**
 * Whether a row opens its assertions with bolded markers.
 *
 * This is the mode decision, and it is taken from **one** row and applied to both sides of a
 * comparison — see `droppedNames`. Deciding it per row made the check fail for a change that removed
 * nothing: KEPL-75 bolded one clause in the `1.21–1.23, 1.27` row, which had no bold spans before, so
 * the head flipped to marker mode while the base was read as prose, and every plain name in the row
 * read as dropped. A gate that fails for a reason other than the defect it exists for is a gate people
 * switch off.
 */
export function hasMarkers(text) {
  for (const match of text.matchAll(/\*\*([^:*]{1,40}?):?\*\*/g)) {
    if ((match[1]?.match(NAME_PATTERN) ?? []).length > 0) return true;
  }
  return false;
}

/**
 * The item names a row *asserts* under one reading, rather than the ones it lists.
 *
 * A status row opens with the shape `**2.11:** what shipped`. That bolded marker is the row's claim
 * that the item is recorded; the plain names in the row's second cell — `(2.1, 2.2, … 3.9)` — are the
 * row's title, and they survive any sentence being deleted. A check that counted the title would pass
 * the exact incident this exists for: the probe's sentence was removed from the `RB` row while its
 * name stayed in the list. So a row with markers is judged on its markers, and a row without any is
 * judged on the plain names it carries, which is the only reading left for prose.
 *
 * `bold` is the mode, and a caller comparing two versions of a row passes the mode it read from the
 * **base** row into both. Left out, the mode is decided from the text in hand, which is only right for
 * a single row with nothing to compare it against.
 */
export function itemNames(text, bold = hasMarkers(text)) {
  if (bold) {
    const bolded = new Set();
    for (const match of text.matchAll(/\*\*([^:*]{1,40}?):?\*\*/g)) {
      for (const name of match[1]?.match(NAME_PATTERN) ?? []) bolded.add(name);
    }
    return bolded;
  }
  const plain = new Set();
  for (const match of text.matchAll(NAME_PATTERN)) plain.add(match[0]);
  return plain;
}

/** Every keyed row of the context page and every heading of the defects page, with its text. */
function itemsOf({ context, defects }) {
  const items = new Map();
  let inTable = false;
  let rowsSeen = 0;
  context.split('\n').forEach((line, index) => {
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
    if (key === null) return;
    items.set(`${CONTEXT_PAGE}:${key}`, { key, page: CONTEXT_PAGE, line: index + 1, text: line });
  });
  let heading = null;
  let headingLine = 0;
  const lines = defects.split('\n');
  lines.forEach((line, index) => {
    const key = headingKey(line);
    if (key === null) {
      if (heading !== null) item_body(heading, lines, headingLine);
      return;
    }
    if (heading !== null) item_body(heading, lines, headingLine);
    heading = key;
    headingLine = index + 1;
  });
  if (heading !== null) item_body(heading, lines, headingLine);
  function item_body(key, all, line) {
    const start = line;
    let end = start;
    while (end < all.length && !/^##\s/.test(all[end] ?? '')) end += 1;
    items.set(`${DEFECTS_PAGE}:${key}`, { key, page: DEFECTS_PAGE, line: start, text: all.slice(start - 1, end).join(' ') });
  }
  return items;
}

/**
 * Names a branch dropped from a row `main` carries.
 *
 * This is the check for the failure the duplicate-key check cannot see: with `merge=union` two copies
 * of a row are not identical — the older is a strict subset of the newer — so deleting "the stale
 * copy" by a marker it lacks also deletes whatever only that copy said. KEPL-81 lost `2.11` from the
 * `RB` row exactly that way, and `main` claimed the bench while omitting the probe until a correction
 * went up. Nothing raised a conflict; the duplicate check printed nothing.
 *
 * A row whose names cannot be read at all is a failure rather than a pass: a checker that silently
 * ignores what it does not understand passes every page it cannot parse.
 */
export function droppedNames({ base, branch, allowed = new Set() }) {
  const report = [];
  const branchItems = itemsOf(branch);
  for (const [id, before] of itemsOf(base)) {
    // One mode for both sides, decided by the row the branch inherited. Reading each row on its own
    // terms fails a branch that bolds a clause and removes nothing.
    const bold = hasMarkers(before.text);
    const names = itemNames(before.text, bold);
    if (names.size === 0) continue;
    // The reading is carried on every report, so a lane that trips this can see in one line that the
    // names were read off bolded markers or off plain prose — which is what turns a false positive
    // from an hour of suspicion into a minute.
    const mode = bold ? 'bold markers' : 'plain names';
    const after = branchItems.get(id);
    if (after === undefined) {
      /** A row may be removed on purpose; the allowlist is the same escape for a whole row. */
      const lost = [...names].filter((name) => !allowed.has(name));
      if (lost.length > 0) {
        report.push({ id, page: before.page, key: before.key, line: before.line, dropped: lost, mode, reason: 'the row is gone' });
      }
      continue;
    }
    const now = itemNames(after.text, bold);
    if (now.size === 0) {
      report.push({ id, page: before.page, key: before.key, line: after.line, dropped: [...names], mode, reading: [], reason: 'the row carries no names this check can read' });
      continue;
    }
    const lost = [...names].filter((name) => !now.has(name) && !allowed.has(name));
    if (lost.length > 0) {
      report.push({ id, page: before.page, key: before.key, line: after.line, wasAt: before.line, dropped: lost, mode, reading: [...now].sort(), reason: 'the name is gone from the row' });
    }
  }
  return report;
}

/**
 * The allowlist, read from one file at the repository root.
 *
 * A legitimate removal exists — a row split in two, a name superseded — so the branch edits
 * `.pages-allowlist` in the same commit it lands, one `<name> because <reason>` per line. That is
 * chosen over reading the pull request body because the gate has no network and no token in CI, and
 * a check that needs either is a check that gets skipped on the runner where it matters most.
 */
export async function readAllowlist(file) {
  if (!existsSync(file)) return new Set();
  const text = await readFile(file, 'utf8');
  const names = new Set();
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const [name] = trimmed.split(/\s+/);
    if (name !== undefined && name !== '') names.add(name);
  }
  return names;
}

/**
 * The commit the branch is compared against: the merge base, not the tip of the base branch.
 *
 * Comparing against the tip accuses a branch of dropping a name that `main` gained after the branch
 * was cut — every lane that is merely behind fails, and a gate that fails for being behind is a gate
 * people switch off. The merge base is the last point the two trees agreed, so a difference against
 * it is a difference this branch made.
 */
function baseFor(base, root) {
  try {
    return execFileSync('git', ['merge-base', 'HEAD', base], { cwd: root, encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

/** A page as the merge base holds it, or an empty string when the base has no copy. */
function pageAt(base, file, root) {
  try {
    return execFileSync('git', ['show', `${base}:${file}`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return '';
  }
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

  // The second check: a branch may not lose an item name that the base carries. Run only where the
  // base is reachable, because a checkout without it cannot answer the question and a check that
  // guesses is worse than a check that says it did not run.
  const base = process.argv[2] ?? process.env['PAGES_BASE'] ?? 'origin/main';
  const compared = baseFor(base, root);
  if (compared === null) {
    console.log(`pages: ${base} is not reachable here, so the dropped-name check did not run.`);
    process.exit(0);
  }
  const baseContext = pageAt(compared, CONTEXT_PAGE, root);
  const baseDefects = pageAt(compared, DEFECTS_PAGE, root);
  if (baseContext === '' && baseDefects === '') {
    console.log(`pages: the merge base with ${base} holds neither page, so the dropped-name check did not run.`);
    process.exit(0);
  }
  const allowed = await readAllowlist(path.join(root, '.pages-allowlist'));
  const dropped = droppedNames({
    base: { context: baseContext, defects: baseDefects },
    branch: { context, defects },
    allowed,
  });
  if (dropped.length > 0) {
    console.error(`pages: ${dropped.length} row${dropped.length === 1 ? '' : 's'} lost an item name that ${base} carries:`);
    console.error(`  compared against the merge base with ${base} (${compared.slice(0, 8)})`);
    for (const row of dropped) {
      const reads = row.reading === undefined ? '' : `, the branch carries ${row.reading.length === 0 ? 'none' : row.reading.join(', ')}`;
      console.error(`  ${row.id}: ${row.dropped.join(', ')} — ${row.reason} (was line ${row.wasAt ?? row.line}, now ${row.line}) · read off ${row.mode} in the base row${reads}`);
    }
    console.error('pages: a legitimate removal goes in .pages-allowlist as `<name> because <reason>` in the same commit.');
    console.error('pages: the reading mode is decided by the base row and applied to both, so bolding a clause never moves a name.');
    process.exit(1);
  }
  console.log(`pages: no row lost an item name the merge base with ${base} carries.`);
}
