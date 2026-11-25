import { parentPort } from 'node:worker_threads';
import { createBLAKE3 } from 'hash-wasm';
import { hashFileWith } from './blake3.ts';

interface Job {
  readonly id: number;
  readonly files: readonly string[];
}

let pending: ReturnType<typeof createBLAKE3> | null = null;

function hasher(): ReturnType<typeof createBLAKE3> {
  pending ??= createBLAKE3();
  return pending;
}

parentPort?.on('message', async (job: Job) => {
  try {
    const ready = await hasher();
    const results: { file: string; hex: string; size: number }[] = [];
    const failures: { file: string; error: string }[] = [];
    for (const file of job.files) {
      try {
        const { hex, size } = hashFileWith(ready, file);
        results.push({ file, hex, size });
      } catch (error) {
        failures.push({ file, error: String(error) });
      }
    }
    parentPort?.postMessage({ id: job.id, results, failures });
  } catch (error) {
    parentPort?.postMessage({ id: job.id, error: String(error) });
  }
});
