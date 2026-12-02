// @vitest-environment node
/**
 * The capability matrix is a claim per cell, and a claim has to be checkable.
 *
 * Every cell either names a test file that exists, points at the cell above it in the same column
 * with "the same test", or says **not demonstrated**. Anything else — a cell that names a chip, a
 * type, or a surface with no test behind it — is the failure this repository has paid for twice: a
 * capability that reads as proven because it was written down.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');
const PAGE = path.join(ROOT, 'docs', 'capability-matrix.md');

/** The operations the header promises, in order. */
const OPERATIONS = ['Open', 'View', 'Check', 'Simulate', 'Train', 'Evaluate', 'Deploy'];

interface Row {
  readonly domain: string;
  readonly cells: readonly string[];
  readonly line: number;
}

function rows(text: string): readonly Row[] {
  const lines = text.split('\n');
  const header = lines.findIndex((line) => line.startsWith('| Robot or domain'));
  expect(header, 'the matrix has no header row').toBeGreaterThanOrEqual(0);
  const out: Row[] = [];
  for (let index = header + 2; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (!line.startsWith('|')) break;
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    out.push({ domain: cells[0] ?? '', cells: cells.slice(1), line: index + 1 });
  }
  return out;
}

describe('the capability matrix', () => {
  const text = readFileSync(PAGE, 'utf8');
  const table = rows(text);

  it('lists a domain per row and the seven operations per column', () => {
    expect(table.length).toBeGreaterThan(4);
    for (const row of table) {
      expect(row.domain.length, `line ${row.line}`).toBeGreaterThan(3);
      expect(row.cells.length, `${row.domain} on line ${row.line}`).toBe(OPERATIONS.length);
    }
    const header = text.split('\n').find((line) => line.startsWith('| Robot or domain'))!;
    const named = header.split('|').slice(2, -1).map((cell) => cell.trim());
    expect(named).toEqual(OPERATIONS);
  });

  it('gives every cell a test that exists, an above-cell reference, or the words not demonstrated', () => {
    const named = new Map<string, string>();
    for (const row of table) {
      row.cells.forEach((cell, column) => {
        const where = `${row.domain} / ${OPERATIONS[column]} (line ${row.line})`;
        if (/not demonstrated/i.test(cell)) return;
        if (/^the same test/i.test(cell)) {
          expect(named.has(OPERATIONS[column]!), `${where} says "the same test" with none above it`).toBe(true);
          return;
        }
        const files = [...cell.matchAll(/`(tests\/[^`]+\.(?:ts|tsx))`/g)].map((match) => match[1]!);
        expect(files.length, `${where} names no test file and does not say not demonstrated`).toBeGreaterThan(0);
        for (const file of files) {
          expect(existsSync(path.join(ROOT, file)), `${where} names ${file}, which does not exist`).toBe(true);
        }
        named.set(OPERATIONS[column]!, files[0]!);
      });
    }
  });
});
