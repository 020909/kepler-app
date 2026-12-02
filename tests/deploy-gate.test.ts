// @vitest-environment node
/**
 * K13.25, the gate: a policy exports, a mock target refuses to move out of bounds, and the halt is
 * timed.
 *
 * The three claims are the three things deployment in this beta can actually do, and each is measured
 * through the process or the file that would ship rather than through a reimplementation:
 *
 * 1. a checkpoint exports to a graph the checker accepts and that agrees with its weights;
 * 2. the mock supervisor clamps a command outside the limits, latches a stop past the watchdog, and
 *    refuses a new command while the stop is latched;
 * 3. a hundred halts are timed, and the countable fact — every one latched — holds whatever the
 *    machine is doing.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { exportPolicy, verifyParity } from '../src/main/deploy/onnx.ts';

const ROOT = path.resolve(__dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const hasStack = existsSync(PYTHON) && (() => {
  try {
    execFileSync(PYTHON, ['-c', 'import numpy, onnx, onnxruntime'], { timeout: 30_000, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const workspace = mkdtempSync(path.join(tmpdir(), 'kepler-deploy-gate-'));
afterAll(() => rmSync(workspace, { recursive: true, force: true }));

function trainedCheckpoint(): string {
  const takes = path.join(workspace, 'takes');
  mkdirSync(takes, { recursive: true });
  for (let episode = 0; episode < 4; episode += 1) {
    const states: number[][] = [];
    const actions: number[][] = [];
    for (let step = 0; step < 12; step += 1) {
      const phase = (step + episode) / 4;
      states.push([Math.sin(phase) * 0.4, Math.cos(phase) * 0.2]);
      actions.push([Math.sin(phase) * 0.9, Math.cos(phase) * 0.9]);
    }
    writeFileSync(
      path.join(takes, `episode-${String(episode).padStart(4, '0')}.json`),
      JSON.stringify({ episode, seed: 1000 + episode, env: 'gym_pusht/PushT-v0', policy: 'expert', params: {}, success: false, coverage: 0.2, bestCoverage: 0.3, steps: 12, reward: 0.2, states, actions }),
      'utf8',
    );
  }
  const out = path.join(workspace, 'checkpoint.json');
  execFileSync(PYTHON, [path.join(ROOT, 'sim', 'train.py'), '--takes', takes, '--epochs', '100', '--lr', '0.01', '--hidden', '8', '--out', out], { encoding: 'utf8' });
  return out;
}

describe.skipIf(!hasStack)('K13.25 the deploy gate', () => {
  it('exports a policy, refuses an out-of-bounds command, and latches the stop', async () => {
    /** 1. The export, and the graph against its own weights. */
    const checkpoint = trainedCheckpoint();
    const graph = path.join(workspace, 'policy.onnx');
    const exported = await exportPolicy({ root: ROOT, python: PYTHON, checkpoint, out: graph });
    expect(exported.ok).toBe(true);
    expect(existsSync(`${graph}.json`)).toBe(true);
    const parity = await verifyParity({ root: ROOT, python: PYTHON, checkpoint, graph, samples: 20 });
    expect(parity.ok).toBe(true);
    expect(parity.largest).toBeLessThanOrEqual(1e-4);

    /** 2. The mock target, through its own process. */
    const lines = [
      { id: 1, heartbeat_age_ms: 5, watchdog_ms: 50, value: 4.5, lower: -1.5, upper: 1.5 },
      { id: 2, heartbeat_age_ms: 5, watchdog_ms: 50, value: -9, lower: -1.5, upper: 1.5 },
      { id: 3, heartbeat_age_ms: 75, watchdog_ms: 50, value: 0.4, lower: -1.5, upper: 1.5 },
      { id: 4, heartbeat_age_ms: 5, watchdog_ms: 50, value: 0.4, lower: -1.5, upper: 1.5 },
      { id: 5, op: 'ack' },
      { id: 6, heartbeat_age_ms: 5, watchdog_ms: 50, value: 0.4, lower: -1.5, upper: 1.5 },
    ];
    const printed = execFileSync(PYTHON, [path.join(ROOT, 'sim', 'supervisor.py')], {
      input: `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`,
      encoding: 'utf8',
    });
    const answers = printed.trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(answers[0]).toMatchObject({ halted: false, value: 1.5, clamped: true });
    expect(answers[1]).toMatchObject({ halted: false, value: -1.5, clamped: true });
    expect(answers[2]).toMatchObject({ halted: true, value: 0 });
    /** A latched stop is not cleared by a new command that is perfectly legal. */
    expect(answers[3]).toMatchObject({ halted: true });
    expect(answers[4]).toMatchObject({ acknowledged: true });
    expect(answers[5]).toMatchObject({ halted: false, value: 0.4, clamped: false });

    /** 3. The halt, timed over a hundred iterations. */
    const bench = JSON.parse(
      execFileSync(PYTHON, [path.join(ROOT, 'sim', 'watchdog_bench.py'), '--iterations', '100', '--tick-ms', '1', '--watchdog-ms', '50'], { encoding: 'utf8', timeout: 120_000 }).trim(),
    ) as { latched: number; iterations: number; haltMs: { max: number; p50: number }; overshootMs: { max: number }; load: { one: number; cores: number } };
    const busy = bench.load.one > bench.load.cores;
    console.log(`deploy gate: halt p50 ${bench.haltMs.p50} ms, max ${bench.haltMs.max} ms, overshoot max ${bench.overshootMs.max} ms at load ${bench.load.one} on ${bench.load.cores} cores`);
    expect(bench.iterations).toBe(100);
    expect(bench.latched).toBe(100);
    if (!busy) expect(bench.haltMs.max).toBeLessThan(50);
    else console.log('not judged: the machine was busier than its cores');

    /** The artefact the app would ship, named by size, so the export is a file rather than a claim. */
    expect(readFileSync(graph).length).toBeGreaterThan(100);
  }, 240_000);
});
