// @vitest-environment node
/**
 * The sequential stop runs in two places (ENG-D2): Kepler's Rust sidecar, which the app reads, and
 * a Python port inside the Kaggle job, which stops the job. If they disagreed, a job could stop on
 * a comparison the app would call undecided. This runs both on the same counts and requires the
 * same boundary and the same decision.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sequence } from '../src/main/stats/index.ts';

const PORT = path.join(__dirname, '..', 'sim', 'kepler_seq.py');

/** Every reading in one Python process, so 200 cases cost one interpreter start. */
function pythonReadings(cases: readonly [number, number][]): { low: number; high: number; decided: boolean; side: string | null }[] {
  const script = [
    'import json, sys',
    `sys.path.insert(0, ${JSON.stringify(path.dirname(PORT))})`,
    'import kepler_seq',
    `cases = json.loads(${JSON.stringify(JSON.stringify(cases))})`,
    'print(json.dumps([kepler_seq.read(w, l) for w, l in cases]))',
  ].join('\n');
  const run = spawnSync('python3', ['-c', script], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(run.stderr);
  return JSON.parse(run.stdout) as { low: number; high: number; decided: boolean; side: string | null }[];
}

/** A fixed stream of counts, the same on every run: a small LCG rather than Math.random. */
function cases(count: number): [number, number][] {
  let state = 20261204;
  const next = (bound: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state % bound;
  };
  const out: [number, number][] = [[0, 0], [1, 0], [0, 1], [5, 0], [0, 5], [12, 1], [1, 12], [30, 30], [40, 10]];
  while (out.length < count) out.push([next(60), next(60)]);
  return out;
}

describe('the sequential stop, Python port against the Rust sidecar', () => {
  it('reads the same boundary and makes the same decision on 200 count pairs', async () => {
    const all = cases(200);
    const python = pythonReadings(all);
    for (const [index, [wins, losses]] of all.entries()) {
      const rust = await sequence({ wins, losses, ties: 0, budget: 500 });
      const port = python[index]!;
      expect(port.low, `low at ${String(wins)}/${String(losses)}`).toBeCloseTo(rust.low, 9);
      expect(port.high, `high at ${String(wins)}/${String(losses)}`).toBeCloseTo(rust.high, 9);
      expect(port.decided, `decided at ${String(wins)}/${String(losses)}`).toBe(rust.decided);
      expect(port.side, `side at ${String(wins)}/${String(losses)}`).toBe(rust.side);
    }
  }, 120_000);

  it('does not decide on no evidence, and decides on a lopsided record', () => {
    const [none, lopsided] = pythonReadings([
      [0, 0],
      [14, 0],
    ]);
    expect(none).toMatchObject({ low: 0, high: 1, decided: false, side: null });
    expect(lopsided?.decided).toBe(true);
    expect(lopsided?.side).toBe('ahead');
  });
});
