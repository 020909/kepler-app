#!/usr/bin/env node
/**
 * The tests that measure this machine, run with the machine to themselves.
 *
 * `pnpm test` runs the suite and then runs this, so a lane never has to remember it. Run it by hand
 * after a flake and you get the same thing: each file on its own, one worker, the load average and
 * the core count printed before the run and beside its verdict, and a non-zero exit if either failed.
 *
 * The load is printed rather than judged. These two files decide for themselves what a busy machine
 * means — the budget harness declines to judge its percentiles above the core count and still asserts
 * what it controls — so all this program owes them is a quiet machine, and the honesty to say when it
 * was not quiet.
 */
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { ALONE_SCRIPT, DEFERRED } from './deferred-tests.mjs';

const cores = os.cpus().length;
const load = (() => {
  const [one] = os.loadavg();
  return one === undefined ? 0 : one;
})();

console.log('');
console.log(`deferred from the main run: ${DEFERRED.length} files that measure the machine`);
for (const entry of DEFERRED) console.log(`  ${entry.file} — ${entry.why}`);
console.log(`running them now, one worker, beside this machine's load: ${ALONE_SCRIPT}`);
console.log('');

const root = path.resolve(import.meta.dirname, '..');
const failed = [];
for (const entry of DEFERRED) {
  const before = os.loadavg()[0] ?? 0;
  console.log(`── ${entry.file} · load ${before.toFixed(2)} on ${cores} cores`);
  const run = spawnSync('npx', ['vitest', 'run', '--config', 'vitest.alone.config.ts', entry.file, '--maxWorkers=1'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, CI: process.env['CI'] ?? '' },
  });
  const after = os.loadavg()[0] ?? 0;
  const verdict = run.status === 0 ? 'passed' : 'failed';
  console.log(`── ${entry.file} · ${verdict} · load ${after.toFixed(2)} on ${cores} cores`);
  if (run.status !== 0) failed.push(entry.file);
}

if (failed.length > 0) {
  console.log('');
  console.log(`the files that measure the machine, failed: ${failed.join(', ')}`);
  process.exit(1);
}
console.log('');
console.log(`both files that measure the machine passed, run alone at a load of ${load.toFixed(2)} on ${cores} cores`);
