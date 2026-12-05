// @vitest-environment node
/**
 * K31: Kepler as a CI gate, run the way a workflow runs it: `node bin/kepler-gate.mjs baseline
 * candidate`, exit code and all. A clear regression fails, noise passes, a non-inferiority margin is
 * honoured, runs on different starts are refused, and the report lands in GITHUB_STEP_SUMMARY.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.join(__dirname, '..');
const GATE = path.join(ROOT, 'bin', 'kepler-gate.mjs');

const coin = (key: string): number => {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 1000) / 1000;
};

/** kepler_rows.jsonl for 4 tasks × 50 seeds; a start's difficulty is shared by both checkpoints. */
function rows(skill: number, seeds = 50, from = 0): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-gate-rows-'));
  const lines: string[] = [];
  for (const task of ['pick', 'place', 'stack', 'open']) {
    for (let i = 0; i < seeds; i += 1) {
      const seed = from + i;
      lines.push(JSON.stringify({ task, episode: i, seed, success: coin(`${task}-${String(seed)}`) < skill }));
    }
  }
  writeFileSync(path.join(folder, 'kepler_rows.jsonl'), `${lines.join('\n')}\n`);
  return folder;
}

function run(args: string[], env: Record<string, string> = {}): { code: number; out: string; err: string } {
  const done = spawnSync(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', GATE, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 60_000,
  });
  return { code: done.status ?? -1, out: done.stdout, err: done.stderr };
}

describe('kepler gate in CI', () => {
  it('fails a clear regression and writes the report to the step summary', () => {
    const summary = path.join(mkdtempSync(path.join(tmpdir(), 'kepler-gate-summary-')), 'summary.md');
    writeFileSync(summary, '');
    const answer = run([rows(0.8), rows(0.5)], { GITHUB_STEP_SUMMARY: summary });
    expect(answer.code, answer.err).toBe(1);
    expect(answer.out).toMatch(/^FAIL: the candidate is worse than the baseline · −\d+\.\d pts \(95% -?\d+\.\d to -\d+\.\d, 200 pairs\)/);
    const markdown = readFileSync(summary, 'utf8');
    expect(markdown).toMatch(/^\*\*Kepler gate: FAIL/);
    expect(markdown).toContain('| Task | baseline | candidate |');
  }, 60_000);

  it('passes the same checkpoint run twice, and an improvement', () => {
    const base = rows(0.6);
    expect(run([base, rows(0.6)]).out).toMatch(/^PASS: no regression shown/);
    const better = run([base, rows(0.85)]);
    expect(better.code).toBe(0);
    expect(better.out).toMatch(/^PASS: the candidate is better/);
  }, 60_000);

  it('holds a non-inferiority margin: a small drop passes only when the interval rules out a big one', () => {
    const base = rows(0.6);
    const same = run([base, rows(0.6), '--non-inferior', '5']);
    expect(same.code).toBe(0);
    expect(same.out).toMatch(/^PASS: within 5 points/);
    const worse = run([base, rows(0.5), '--non-inferior', '5']);
    expect(worse.code).toBe(1);
    expect(worse.out).toMatch(/^FAIL: not shown to be within 5 points/);
  }, 60_000);

  it('refuses runs on different starts, and a path that is not a result', () => {
    const different = run([rows(0.6, 50, 0), rows(0.6, 50, 500)]);
    expect(different.code).toBe(3);
    expect(different.out).toMatch(/^Kepler could not compare/);
    const empty = mkdtempSync(path.join(tmpdir(), 'kepler-gate-empty-'));
    mkdirSync(path.join(empty, 'nothing'));
    const bad = run([empty, rows(0.6)]);
    expect(bad.code).toBe(3);
    expect(bad.err).toMatch(/is not a result Kepler reads/);
    expect(run([rows(0.6)]).code).toBe(3);
  }, 60_000);
});
