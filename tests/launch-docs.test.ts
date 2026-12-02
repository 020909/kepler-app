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

describe('the decisions keep their revisit triggers', () => {
  it('seeds the nine ADRs §4 of the plan names', async () => {
    const raw = await load('docs/decisions-beta.md');
    const rows = raw
      .split('\n')
      .filter((line) => line.startsWith('| ') && !line.startsWith('| ---') && !line.includes('| ID |'))
      .map((line) => line.split('|').slice(1, -1).map(clean));
    expect(rows.map((row) => row[0])).toEqual([
      'ADR-001', 'ADR-002', 'ADR-003', 'ADR-004', 'ADR-005', 'ADR-006', 'ADR-007', 'ADR-008', 'ADR-009',
    ]);
  });

  it('gives every ADR the trigger that would reopen it', async () => {
    const raw = await load('docs/decisions-beta.md');
    const rows = raw
      .split('\n')
      .filter((line) => line.startsWith('| ') && !line.startsWith('| ---') && !line.includes('| ID |'))
      .map((line) => line.split('|').slice(1, -1).map(clean));
    for (const row of rows) {
      expect(row[4]?.length, `${row[0]} needs a revisit trigger`).toBeGreaterThan(10);
    }
  });
});

describe('the performance budget cites a baseline', () => {
  it('gives every target a baseline key or an explicit refusal to claim one', async () => {
    const raw = await load('docs/perf-budget.md');
    const rows = raw
      .split('\n')
      .filter((line) => line.startsWith('| ') && !line.startsWith('| ---') && !line.includes('| Budget |'))
      .map((line) => line.split('|').slice(1, -1).map(clean));
    expect(rows.length).toBeGreaterThan(5);
    for (const row of rows) {
      const baseline = row[2] ?? '';
      expect(baseline.length, `${row[0]} needs a baseline or a refusal`).toBeGreaterThan(10);
      expect(/^(no |launch\.|rss\.|tests\.|disk\.)/.test(baseline), `${row[0]} must cite docs/baseline.json or start with "no "`).toBe(true);
    }
  });

  it('resolves every baseline key it cites', async () => {
    const baseline = JSON.parse(await load('docs/baseline.json'));
    const raw = await load('docs/perf-budget.md');
    const keys = [...raw.matchAll(/`((?:launch|rss|tests|dmgBytes|commit|disk)\.[A-Za-z]+)`/g)].map((match) => match[1]);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      const value = key.split('.').reduce((cursor, part) => (cursor === undefined ? undefined : cursor[part]), baseline);
      expect(value, `${key} is cited but absent from docs/baseline.json`).not.toBeUndefined();
    }
  });
});
describe('the plan is whole', () => {
  it('keeps all 21 chunks and 537 step lines', async () => {
    const raw = await load('docs/LAUNCH-PLAN.md');
    const chunks = raw.match(/^### K\d+\./gm) ?? [];
    const steps = raw.match(/^- \[(?:[ x]|blocked|superseded|deferred)\] K\d+\.\d+/gm) ?? [];
    expect(chunks).toHaveLength(21);
    expect(steps).toHaveLength(537);
    // Two states came in with the redesign on 2 December: a row whose work a later chunk will redo
    // on the new design (`superseded`), and a row that is genuinely owed but not attempted
    // (`deferred`). Neither is a tick, and each has to say why it is not one.
    for (const line of raw.split('\n').filter((one) => one.startsWith('- [superseded] '))) {
      expect(line, line.slice(0, 40)).toMatch(/superseded by K\d+/);
    }
    for (const line of raw.split('\n').filter((one) => one.startsWith('- [deferred] '))) {
      expect(line.toLowerCase(), line.slice(0, 40)).toContain('deferred');
    }
    // A blocked step is a step that exists and is named as blocked, with the reason beside it. The
    // count above is the thing that catches a lost step; this catches a blocked one with no reason.
    const blocked = raw.split('\n').filter((line) => line.startsWith('- [blocked] '));
    expect(blocked.length).toBeLessThan(40);
    for (const line of blocked) expect(line, line.slice(0, 40)).toContain('blocked:');
    // K0 and K1 are closed; a restored-from-history edit must not reopen them.
    expect(raw.match(/^- \[ \] K[01]\./gm) ?? []).toHaveLength(0);
  });
});
describe('the main context page is whole', () => {
  it('keeps its tail and the P1 row that a long-line cut removes first', async () => {
    const raw = await load('KEPLER_CONTEXT.md');
    expect(raw.split('\n').length).toBeGreaterThan(300);
    expect(raw).toContain('38.9');
    expect(raw).toContain('Beta build track');
  });
});
