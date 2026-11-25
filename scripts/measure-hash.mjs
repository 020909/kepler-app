#!/usr/bin/env node
/**
 * Hashes a real directory and prints the rate, plus the moment the run passes
 * four gibibytes, which is the number step 3 is accepted on.
 *
 * Usage: pnpm measure:hash <directory>
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
process.env['KEPLER_HASH_WORKER'] = path.join(root, 'out/main/hash-worker.js');

const target = process.argv[2];
if (!target) {
  console.error('measure:hash needs a directory');
  process.exit(1);
}

const { hashTree } = await import('../src/main/hashing/manifest.ts');
const { closeHashPool, workerCount } = await import('../src/main/hashing/blake3.ts');

const GIB = 1024 ** 3;
const started = Date.now();
let atFour = null;

const result = await hashTree(path.resolve(target), {
  onProgress: (done, total, bytes) => {
    if (atFour === null && bytes >= 4 * GIB) {
      atFour = Date.now() - started;
    }
    if (done === total) return;
  },
});

const elapsed = Date.now() - started;
console.log(
  JSON.stringify(
    {
      directory: path.resolve(target),
      workers: workerCount(),
      files: result.files,
      bytes: result.bytes,
      gib: Number((result.bytes / GIB).toFixed(2)),
      elapsedMs: elapsed,
      megabytesPerSecond: Math.round(result.bytes / 1e6 / (elapsed / 1000)),
      msAtFourGib: atFour,
      root: `b3:${result.root}`,
      skipped: result.skipped.length,
      unreadable: result.unreadable.length,
      complete: result.complete,
    },
    null,
    1,
  ),
);

await closeHashPool();
