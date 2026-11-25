#!/usr/bin/env node
/**
 * Hashes a real directory and prints the rate, plus the moment the run passes
 * four gibibytes, which is the number step 3 is accepted on.
 *
 * It also prints the tree's name, its file and byte counts and the machine's load,
 * because a rate without the state of the machine is an anecdote and the step 13
 * run has to be comparable to this one.
 *
 * Usage: pnpm measure:hash <directory>
 */
import path from 'node:path';
import os from 'node:os';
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
const [load1, load5, load15] = os.loadavg();
console.log(
  JSON.stringify(
    {
      tree: path.basename(path.resolve(target)),
      directory: path.resolve(target),
      machine: {
        cpu: os.cpus()[0]?.model ?? 'unknown',
        cores: os.cpus().length,
        load1: Number(load1?.toFixed(2)),
        load5: Number(load5?.toFixed(2)),
        load15: Number(load15?.toFixed(2)),
      },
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
