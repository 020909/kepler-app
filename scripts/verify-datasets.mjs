#!/usr/bin/env node
/**
 * Recomputes every total each dataset's own info.json states, from its metadata
 * and its data chunks, and prints the comparison.
 *
 * Usage: node scripts/verify-datasets.mjs [datasetsRoot]
 * A dataset is a directory under the root, so the root holds pusht,
 * aloha_sim_insertion_human and libero side by side.
 */
import { readdir } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(process.argv[2] ?? path.join(process.env['HOME'] ?? '', '.capy/work/kepler-datasets'));

const { verifyDataset } = await import('../src/main/lerobot/index.ts');

const entries = await readdir(ROOT, { withFileTypes: true });
const datasets = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();

if (datasets.length === 0) {
  console.error(`verify: no datasets under ${ROOT}`);
  process.exit(1);
}

let failed = 0;
for (const name of datasets) {
  const started = Date.now();
  const result = await verifyDataset(path.join(ROOT, name));
  const elapsed = Date.now() - started;
  const verdict = result.ok ? 'PASS' : 'FAIL';
  if (!result.ok) failed += 1;

  console.log(`\n${verdict}  ${name}   (${result.computed.dataFiles} chunks, ${result.computed.rowsInChunks.toLocaleString()} rows read, ${elapsed} ms)`);
  console.log(`  episodes ${result.computed.totalEpisodes}  frames ${result.computed.totalFrames}  tasks ${result.computed.totalTasks}  fps ${result.computed.fps}`);
  for (const check of result.checks) {
    const mark = !check.checked ? ' skip' : check.ok ? '  ok ' : ' FAIL';
    console.log(`  ${mark}  ${check.name}: info says ${check.expected}, reader found ${check.actual}`);
  }
}

console.log(`\n${failed === 0 ? 'all datasets reproduce info.json' : `${failed} dataset(s) did not reproduce info.json`}`);
process.exit(failed === 0 ? 0 : 1);
