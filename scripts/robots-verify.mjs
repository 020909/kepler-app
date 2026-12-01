#!/usr/bin/env node
/**
 * The four-domain proof, as one JSON file the release gate can read.
 *
 * Each domain runs once with its control and once with the control removed. A positive that fails
 * and a negative that passes are both failures: the first says the model does not do the thing, the
 * second says the predicate cannot tell the difference.
 */
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runAllScenarios } from '../src/main/sim/scenarios.ts';

const root = path.resolve(import.meta.dirname, '..');
const environment = {
  python: process.env.KEPLER_PYTHON ?? path.join(root, '.venv', 'bin', 'python'),
  script: path.join(root, 'sim', 'mujoco_worker.py'),
  modelsRoot: process.env.KEPLER_MENAGERIE ?? path.join(root, '.cache', 'conformance', 'mujoco-menagerie'),
};

const started = Date.now();
const results = await runAllScenarios(environment);
const document = {
  generatedAt: new Date().toISOString(),
  machine: { model: os.cpus()[0]?.model ?? 'unknown', cores: os.cpus().length, memoryBytes: os.totalmem() },
  load: os.loadavg(),
  wallMs: Date.now() - started,
  results,
};
writeFileSync(path.join(root, 'docs', 'robots.json'), `${JSON.stringify(document, null, 2)}\n`);
for (const result of results) {
  console.log(`${result.negative ? 'negative' : 'positive'} ${result.id}: ${result.passed ? 'pass' : 'FAIL'} · ${result.detail} ${result.metric.toFixed(3)} vs ${result.threshold} · ${result.hash}`);
}
const wrong = results.filter((result) => (result.negative ? result.passed : !result.passed));
if (wrong.length > 0) {
  console.error(`robots:verify: ${wrong.length} result(s) are the wrong way round`);
  process.exit(1);
}
