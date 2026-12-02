/**
 * The surfaces gate: every surface the shell mounts has a first state, a worst state and a way out.
 *
 * `docs/surfaces.md` is the claim and this is the check, in the same shape as
 * `tests/capability-matrix.test.ts` and for the same reason. A cell that reads as finished because
 * somebody wrote a sentence is the failure this repository has paid for twice, so a cell has to name
 * code: a file that exists, and — where the cell names one — a symbol that file actually declares.
 *
 * Four things fail here:
 *
 * - a cell with nothing in it;
 * - a cell naming a file that is not in the tree (a surface that moved or was never built);
 * - a cell naming a symbol the file does not contain (a cell that drifted from the code);
 * - a station `design/shell.ts` mounts with no row in the table.
 *
 * "Not built" is the one permitted escape, and it must be followed by what would be built: a gap
 * named honestly is the point of the audit, and a gap hidden behind a plausible sentence is what
 * this test exists to prevent.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { STATIONS } from '../src/renderer/src/design/shell.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const PAGE = path.join(ROOT, 'docs', 'surfaces.md');

/** The three claims the gate makes, in the table's column order. */
const COLUMNS = ['First state', 'Worst state', 'Way out'];

interface Row {
  readonly surface: string;
  readonly cells: readonly string[];
  readonly line: number;
}

function rows(text: string): readonly Row[] {
  const lines = text.split('\n');
  const header = lines.findIndex((line) => line.startsWith('| Surface |'));
  expect(header, 'the surfaces page has no table header').toBeGreaterThanOrEqual(0);
  const out: Row[] = [];
  for (let index = header + 2; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (!line.startsWith('|')) break;
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    out.push({ surface: cells[0] ?? '', cells: cells.slice(1), line: index + 1 });
  }
  return out;
}

/** Every repository path a cell names, in backticks. */
function filesIn(cell: string): readonly string[] {
  return [...cell.matchAll(/`((?:src|tests|shared|scripts|bin|sim)\/[^`]+)`/g)].map((match) => match[1]!);
}

/** Every `path` `Symbol` pair a cell names, which is the strongest form of citation the page uses. */
function symbolsIn(cell: string): readonly { readonly file: string; readonly symbol: string }[] {
  return [...cell.matchAll(/`((?:src|tests|shared|scripts|bin|sim)\/[^`]+)`\s+`([A-Za-z_][A-Za-z0-9_]*)`/g)].map((match) => ({
    file: match[1]!,
    symbol: match[2]!,
  }));
}

const NOT_BUILT = /^not built\b/i;

/** The station a row is about: the whole cell for a station, the part before the dash for a panel. */
function stationOf(surface: string): string {
  return (surface.split(' — ')[0] ?? '').trim().toLowerCase();
}

describe('the surfaces gate', () => {
  const text = readFileSync(PAGE, 'utf8');
  const table = rows(text);

  it('names a surface per row and a cell per column', () => {
    expect(table.length).toBeGreaterThan(4);
    for (const row of table) {
      expect(row.surface.length, `line ${row.line}`).toBeGreaterThan(3);
      expect(row.cells.length, `${row.surface} on line ${row.line}`).toBe(COLUMNS.length);
    }
    const header = text.split('\n').find((line) => line.startsWith('| Surface |'))!;
    expect(header.split('|').slice(2, -1).map((cell) => cell.trim())).toEqual(COLUMNS);
  });

  it('gives every cell either real code or an honest Not built', () => {
    for (const row of table) {
      row.cells.forEach((cell, column) => {
        const where = `${row.surface} / ${COLUMNS[column]} (line ${row.line})`;
        expect(cell.length, `${where} is empty`).toBeGreaterThan(0);
        if (NOT_BUILT.test(cell)) {
          // An escape that does not say what would be built leaves the gap exactly as invisible as
          // a blank cell would.
          expect(cell.length, `${where} says Not built and does not say what would be built`).toBeGreaterThan(20);
          return;
        }
        expect(filesIn(cell).length, `${where} names no file in the tree`).toBeGreaterThan(0);
      });
    }
  });

  it('names only files that exist', () => {
    for (const row of table) {
      for (const [column, cell] of row.cells.entries()) {
        for (const file of filesIn(cell)) {
          expect(existsSync(path.join(ROOT, file)), `${row.surface} / ${COLUMNS[column]} names ${file}, which does not exist`).toBe(true);
        }
      }
    }
  });

  it('names only symbols those files declare', () => {
    for (const row of table) {
      for (const [column, cell] of row.cells.entries()) {
        for (const { file, symbol } of symbolsIn(cell)) {
          const source = readFileSync(path.join(ROOT, file), 'utf8');
          expect(
            source.includes(symbol),
            `${row.surface} / ${COLUMNS[column]} says ${file} declares ${symbol}, and it does not`,
          ).toBe(true);
        }
      }
    }
  });

  it('has a row for every station the shell mounts', () => {
    const listed = new Set(table.map((row) => stationOf(row.surface)));
    for (const station of STATIONS) {
      expect(listed.has(station.title.toLowerCase()), `${station.id} is mounted and has no row`).toBe(true);
    }
    /**
     * And a row for something that is not mounted is a surface nobody can reach. A panel inside a
     * station is written `<Station> — <panel>`, so it is held to the same bar: the row has to name a
     * station the shell actually mounts, and the row's own cells have to name the code that draws it.
     */
    const mounted = new Set(STATIONS.map((station) => station.title.toLowerCase()));
    for (const row of table) {
      expect(mounted.has(stationOf(row.surface)), `${row.surface} on line ${row.line} is not a station the shell mounts`).toBe(true);
    }
  });
});
