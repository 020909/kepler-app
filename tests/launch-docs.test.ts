// @vitest-environment node
/**
 * The launch documents agree with the plan.
 *
 * `docs/beta-scope.md` says it reproduces §5, and `docs/duplication.md` says it decides every §5
 * capability. Both claims are checkable, so they are checked: a row that drifts, disappears or
 * changes tag fails here rather than being discovered at the landing page. The parser is shared
 * by the assertions so the two files are read the same way.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');

type Row = { feature: string; tag: string; rest: string[] };

function clean(cell: string): string {
  return cell.replace(/\*\*/g, '').replace(/`/g, '').trim();
}

function tableRows(text: string, start: string, end: string, header: string): Row[] {
  const lines = text.split('\n');
  const from = lines.findIndex((line) => line.startsWith(start));
  const to = lines.findIndex((line, index) => index > from && line.startsWith(end));
  return lines
    .slice(from, to) 
    .filter((line) => line.startsWith('| ') && !line.startsWith('| ---') && !line.includes(header))
    .map((line) => line.split('|').slice(1, -1).map(clean))
    .filter((cells) => cells.length >= 2 && cells[1] !== '')
    .map((cells) => ({ feature: cells[0], tag: cells[1], rest: cells.slice(2) }));
}

async function load(file: string): Promise<string> {
  return readFile(path.join(ROOT, file), 'utf8');
}

describe('the launch documents agree with the plan', () => {
  it('has the plan, the scope and the duplication table at the same 60 rows', async () => {
    const plan = tableRows(await load('docs/LAUNCH-PLAN.md'), '## 5.', '## 6.', '| Feature | Tag |');
    const scope = tableRows(await load('docs/beta-scope.md'), '# Beta scope', '## Counts', '| Feature | Tag |');
    const dup = tableRows(await load('docs/duplication.md'), '# Duplication', '## ', '| Capability | Decision |');
    expect(plan).toHaveLength(60);
    expect(scope).toHaveLength(60);
    expect(dup).toHaveLength(60);

    // The scope is the plan's table, in the plan's order, with the same tag. A row that moves is a
    // decision somebody made silently.
    expect(scope.map((row) => [row.feature, row.tag])).toEqual(plan.map((row) => [row.feature, row.tag]));
    expect(new Set(dup.map((row) => row.feature))).toEqual(new Set(plan.map((row) => row.feature)));
  });

  it('gives every shipping row a chunk and every duplication row a decision', async () => {
    const scope = tableRows(await load('docs/beta-scope.md'), '# Beta scope', '## Counts', '| Feature | Tag |');
    const dup = tableRows(await load('docs/duplication.md'), '# Duplication', '## ', '| Capability | Decision |');

    const shipping = scope.filter((row) => row.tag.startsWith('core'));
    expect(shipping.length).toBeGreaterThan(20);
    for (const row of shipping) {
      expect(row.rest.join(' '), `${row.feature} must name a K-chunk`).toMatch(/K\d+/);
    }
    for (const row of dup) {
      expect(['build', 'integrate', 'ignore'], `${row.feature} has decision ${row.tag}`).toContain(row.tag);
      expect(row.rest.join(' ').length, `${row.feature} needs a reason`).toBeGreaterThan(20);
    }
  });
});

describe('the glossary says what a word does not mean', () => {
  it('holds the nine core terms with a positive and a negative meaning', async () => {
    const raw = await load('docs/glossary.md');
    const rows = raw
      .split('\n')
      .filter((line) => line.startsWith('| ') && !line.startsWith('| ---') && !line.includes('| Term |'))
      .map((line) => line.split('|').slice(1, -1).map(clean));
    expect(rows).toHaveLength(9);
    expect(rows.map((row) => row[0])).toEqual(['workspace', 'embodiment', 'world', 'suite', 'run', 'policy', 'target', 'claim', 'receipt']);
    for (const row of rows) {
      expect(row[1].length, `${row[0]} needs a positive meaning`).toBeGreaterThan(30);
      expect(row[2].length, `${row[0]} needs what it does not mean`).toBeGreaterThan(20);
    }
  });
});
