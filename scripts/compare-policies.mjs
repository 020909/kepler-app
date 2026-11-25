#!/usr/bin/env node
/**
 * A learned policy against the hand written one, judged by the product's own arithmetic.
 *
 * Both arms run the same episodes on the same seeds through `sim/rollout.py`, and the comparison is
 * `compareRuns` — the same code the Compare station uses — rather than a second arithmetic written
 * for this script. A learned policy that covers less than the controller is a reportable result: it
 * is a fact about the data, the fit or the task, and it belongs in the sentence.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = process.cwd();
const { readTakes } = await import('../src/main/rollout/index.ts');
const { compareRuns, summarise } = await import('../src/main/rollout/compare.ts');

const python = process.env.KEPLER_PYTHON ?? path.join(os.homedir(), '.capy/work/kepler-sim/.venv/bin/python');
const checkpoint = process.env.KEPLER_CHECKPOINT ?? '/tmp/ck-local.json';
const episodes = Number(process.env.KEPLER_EPISODES ?? '20');

const work = await mkdtemp(path.join(tmpdir(), 'kepler-policies-'));
try {
  const arm = async (name, extra) => {
    const out = path.join(work, name);
    const { stdout } = await run(python, ['sim/rollout.py', '--episodes', String(episodes), '--seed', '1000', '--policy', name, '--out', out, ...extra], { cwd: root, maxBuffer: 8 * 1024 * 1024 });
    const done = stdout.split('\n').find((line) => line.includes('"kind": "done"'));
    console.log(`policies: ${name} → ${done?.slice(0, 160) ?? 'no done line'}`);
    return readTakes(out);
  };

  const expert = await arm('expert', []);
  const learned = await arm('checkpoint', ['--checkpoint', checkpoint]);
  const comparison = compareRuns(summarise('expert', expert), summarise('checkpoint', learned));
  console.log(`policies: ${comparison.sentence}`);
  console.log(`policies: load ${os.loadavg().map((value) => Math.round(value * 100) / 100).join(' ')} on ${os.cpus().length} cores`);
} finally {
  await rm(work, { recursive: true, force: true }).catch(() => undefined);
}
