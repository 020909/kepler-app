#!/usr/bin/env node
/**
 * kepler test: rerun a folder of hypotheses and print what the corpus says about each.
 *
 * The same code path the application calls, so a belief tested in CI and a belief tested in the
 * window cannot disagree. One line per hypothesis, in the shape the specification prints, and an
 * exit code that says what happened rather than only that something did.
 *
 *   usage: bin/kepler-test.mjs <hypotheses-folder>
 *
 *   exit 0  every hypothesis is supported, or undecidable with its absence named
 *   exit 1  at least one is refuted
 *   exit 2  at least one is stale: its evidence was computed over a corpus that has moved
 *   exit 3  at least one file could not be read
 */
import path from 'node:path';
import { exitCodeOf, testFolder } from '../src/main/hypothesis/index.ts';

const folder = process.argv[2];
if (folder === undefined) {
  console.error('kepler test: name a folder of hypotheses, for example fixtures/hypotheses');
  process.exit(3);
}

const tested = await testFolder(path.resolve(folder));

for (const entry of tested.tested) {
  console.log(entry.line);
  console.log(`         ${entry.result.reason}`);
}
for (const refusal of tested.refusals) {
  console.log(`refused  ${refusal}`);
}

const counts = tested.tested.reduce((tally, entry) => {
  tally[entry.result.verdict] = (tally[entry.result.verdict] ?? 0) + 1;
  return tally;
}, {});
const summary = Object.entries(counts).map(([verdict, count]) => `${count} ${verdict}`).join(' · ');
console.log(`\n${tested.tested.length} hypotheses · ${summary === '' ? 'none tested' : summary} · corpus ${tested.corpus}`);

process.exit(exitCodeOf(tested));
