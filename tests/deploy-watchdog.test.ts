// @vitest-environment node
/**
 * K13.17: the watchdog, timed over a hundred iterations.
 *
 * The threshold is a decision — the first tick whose heartbeat is stale latches the stop — so the
 * assertion that belongs to the code is that **every** iteration latched. The latency is a sample of
 * the machine, so it is judged only when the machine is not already busier than its cores, and the
 * load it was measured at is printed either way. Tonight this laptop runs five other lanes; a number
 * reported without its load is a number somebody compares across machines and cannot.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const available = existsSync(PYTHON);

interface Bench {
  readonly iterations: number;
  readonly latched: number;
  readonly unlatched: number;
  readonly haltMs: { readonly min: number; readonly p50: number; readonly p95: number; readonly max: number };
  readonly overshootMs: { readonly min: number; readonly p50: number; readonly p95: number; readonly max: number };
  readonly allUnderWatchdog: boolean;
  readonly watchdogMs: number;
  readonly tickMs: number;
  readonly samples: readonly number[];
  readonly load: { readonly one: number; readonly cores: number };
}

const bench = (iterations = 100): Bench => {
  const printed = execFileSync(PYTHON, [path.join(ROOT, 'sim', 'watchdog_bench.py'), '--iterations', String(iterations), '--tick-ms', '1', '--watchdog-ms', '50'], {
    encoding: 'utf8',
    timeout: 120_000,
  });
  return JSON.parse(printed.trim()) as Bench;
};

describe.skipIf(!available)('K13.17 the watchdog halts a heartbeat that stopped', () => {
  it('latches on every one of a hundred iterations, and is judged under 50 ms when the machine is quiet', () => {
    const result = bench(100);
    const cores = result.load.cores || os.cpus().length;
    const busy = result.load.one > cores;
    const where = `load ${result.load.one} on ${cores} cores, halt p50 ${result.haltMs.p50} ms, p95 ${result.haltMs.p95} ms, max ${result.haltMs.max} ms, overshoot max ${result.overshootMs.max} ms`;
    console.log(`watchdog: ${where}`);

    /** The countable fact, asserted whatever the machine is doing. */
    expect(result.iterations).toBe(100);
    expect(result.latched).toBe(100);
    expect(result.unlatched).toBe(0);
    expect(result.samples).toHaveLength(100);

    if (busy) {
      console.log(`not judged: ${where} — the machine was busier than its cores`);
      return;
    }
    expect(result.haltMs.max).toBeLessThan(50);
    expect(result.allUnderWatchdog).toBe(true);
  }, 180_000);
});
