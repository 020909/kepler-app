#!/usr/bin/env node
/**
 * Ingests a lab's training and evaluation history into one SQLite index.
 *
 * Usage: pnpm fossil:ingest <directory> [indexFile]
 */
import path from 'node:path';

const target = process.argv[2];
if (!target) {
  console.error('fossil:ingest needs a directory');
  process.exit(1);
}

const { ingestFossils } = await import('../src/main/fossil/index.ts');

const result = await ingestFossils({
  root: path.resolve(target),
  ...(process.argv[3] ? { indexFile: path.resolve(process.argv[3]) } : {}),
});

console.log(`index: ${result.indexFile}`);
console.log(`files: ${result.files.length} read or attempted, ${result.ms} ms`);
for (const attempt of result.attempts) {
  const evaluation = result.evaluations.find((entry) => entry.attemptId === attempt.id);
  const detail = evaluation
    ? `${evaluation.rollouts} rollouts, seeds ${evaluation.seedMin}-${evaluation.seedMax}${evaluation.seedsContiguous ? '' : ' (not contiguous)'}, ${evaluation.successes} successes, ${evaluation.rate} percent`
    : attempt.config?.datasetRepo
      ? `${attempt.config.datasetRepo} ${attempt.config.policyType ?? ''} steps ${attempt.config.steps ?? '?'}`
      : 'no content';
  console.log(`  [${attempt.order}] ${attempt.kind.padEnd(5)} ${attempt.stamp ?? '(no stamp)'}  ${attempt.job}  ${detail}`);
}
for (const note of result.notes) {
  console.log(`  ${note.severity.toUpperCase()}  ${note.subject}: ${note.message}`);
}
console.log(
  `totals: ${result.totals.attempts} attempts, ${result.totals.evaluations} evaluations, ${result.totals.rollouts} rollouts`,
);
