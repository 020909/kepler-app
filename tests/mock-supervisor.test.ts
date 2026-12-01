// @vitest-environment node
/**
 * The supervisor's decisions through its own process, and the arm gate in front of it.
 *
 * The process is plain Python with no dependencies. A missing python skips rather than pretending;
 * the decisions are asserted from the JSON it prints, not from a reimplementation here.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { armRefusal } from '../src/main/deploy/arm.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const available = existsSync(PYTHON);

function run(lines: readonly unknown[]): Record<string, unknown>[] {
  const result = spawnSync(PYTHON, [path.join(ROOT, 'sim', 'supervisor.py')], { input: lines.map((line) => JSON.stringify(line)).join('\n') + '\n', encoding: 'utf8' });
  return result.stdout.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe.skipIf(!available)('the mock supervisor', () => {
  it('clamps a command and latches a stop past the watchdog until acknowledged', () => {
    const [clamped, halted, stillHalted, acked, resumed] = run([
      { id: 1, heartbeat_age_ms: 10, watchdog_ms: 50, value: 5, lower: -1, upper: 1 },
      { id: 2, heartbeat_age_ms: 60, watchdog_ms: 50, value: 0.5, lower: -1, upper: 1 },
      { id: 3, heartbeat_age_ms: 10, watchdog_ms: 50, value: 0.5, lower: -1, upper: 1 },
      { id: 4, op: 'ack' },
      { id: 5, heartbeat_age_ms: 10, watchdog_ms: 50, value: 0.5, lower: -1, upper: 1 },
    ]);
    expect(clamped).toMatchObject({ halted: false, value: 1, clamped: true });
    expect(halted).toMatchObject({ halted: true, value: 0 });
    expect(stillHalted).toMatchObject({ halted: true });
    expect(acked).toMatchObject({ acknowledged: true });
    expect(resumed).toMatchObject({ halted: false, value: 0.5 });
  });
});

describe('the arm gate', () => {
  it('refuses without acknowledgement, a clean envelope or a passing dry run', () => {
    expect(armRefusal({ acknowledged: false, envelopeFindings: 0, dryRunPassed: true })).toContain('acknowledged');
    expect(armRefusal({ acknowledged: true, envelopeFindings: 2, dryRunPassed: true })).toContain('2 finding');
    expect(armRefusal({ acknowledged: true, envelopeFindings: 0, dryRunPassed: false })).toContain('dry run');
    expect(armRefusal({ acknowledged: true, envelopeFindings: 0, dryRunPassed: true })).toBeNull();
  });
});
