// @vitest-environment node
/**
 * K31: sim/kepler_rows.py, the ten-line writer docs/your-eval.md tells teams to copy, writes rows
 * Kepler's own reader takes, and refuses a seed reported twice.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { rowsFrom } from '../src/main/watch/command-eval.ts';

const SIM = path.join(__dirname, '..', 'sim');

describe('kepler_rows.py', () => {
  it('writes rows Kepler reads, and refuses a duplicate seed', () => {
    const out = mkdtempSync(path.join(tmpdir(), 'kepler-rows-py-'));
    const script = [
      'import sys',
      `sys.path.insert(0, ${JSON.stringify(SIM)})`,
      'from kepler_rows import KeplerRows',
      `with KeplerRows(${JSON.stringify(out)}) as rows:`,
      '    for i, seed in enumerate(range(1000, 1010)):',
      '        rows.add(task="pick" if i % 2 else "place", episode=i, seed=seed, success=i % 3 == 0)',
      '    rows.add(task="pick", episode=10, seed=2000, success=0.75, reward=0.75)',
      '    try:',
      '        rows.add(task="pick", episode=11, seed=2000, success=True)',
      '    except ValueError as error:',
      '        print("refused", error)',
    ].join('\n');
    const done = spawnSync('python3', ['-c', script], { encoding: 'utf8' });
    expect(done.status, done.stderr).toBe(0);
    expect(done.stdout).toMatch(/refused pick seed 2000 is reported twice/);
    const rows = rowsFrom(readFileSync(path.join(out, 'kepler_rows.jsonl'), 'utf8'));
    expect(rows).toHaveLength(11);
    expect(rows.filter((row) => row.success).length).toBe(5);
    expect(rows[10]).toEqual(expect.objectContaining({ task_group: 'pick', seed: 2000, success: true, sum_reward: 0.75 }));
  });
});
