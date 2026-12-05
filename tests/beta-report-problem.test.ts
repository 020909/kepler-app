import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildDiagnostics, DIAGNOSTICS_REPORT_ENTRY } from '../src/main/diagnostics/bundle';

function profile(lines: string[]): string {
  const userData = mkdtempSync(path.join(tmpdir(), 'kepler-report-'));
  mkdirSync(path.join(userData, 'logs'), { recursive: true });
  writeFileSync(path.join(userData, 'logs', 'kepler.log'), `${lines.join('\n')}\n`);
  return userData;
}

const base = {
  version: '0.9.0-beta.1',
  commit: 'abc1234',
  channel: 'manual',
  signed: false,
  platform: 'darwin 25.5.0',
  runtime: { electron: '1', chrome: '2', node: '3' },
  safeMode: { on: false, sentence: 'off' },
  now: Date.UTC(2026, 11, 5),
};

describe('Report a problem (beta)', () => {
  it('puts the note and the page first, writes the home folder as ~, and drops keys', () => {
    const userData = profile(['opened /Users/tester/data/bag.mcap', 'api_key = sk-abcdefghijklmnop', 'ok']);
    const bundle = buildDiagnostics({ ...base, userData, home: '/Users/tester', note: 'Data froze on /Users/tester/data/bag.mcap', station: 'data' });
    const names = bundle.entries.map((entry) => entry.name);
    expect(names[0]).toBe(DIAGNOSTICS_REPORT_ENTRY);
    expect(names).toEqual([DIAGNOSTICS_REPORT_ENTRY, 'README.txt', 'build-info.json', 'kepler.log']);
    const all = bundle.entries.map((entry) => String(entry.data)).join('\n');
    expect(all).not.toContain('/Users/tester');
    expect(all).toContain('~/data/bag.mcap');
    expect(all).not.toContain('sk-abcdefghijklmnop');
    expect(String(bundle.entries[0]!.data)).toContain('Page: data');
    expect(String(bundle.entries[0]!.data)).toContain('Data froze on ~/data/bag.mcap');
  });

  it('adds no report entry when there is no note and no page', () => {
    const bundle = buildDiagnostics({ ...base, userData: profile(['ok']) });
    expect(bundle.entries.map((entry) => entry.name)).toEqual(['README.txt', 'build-info.json', 'kepler.log']);
  });
});
