import { closeSync, existsSync, openSync, readSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { createBLAKE3 } from 'hash-wasm';

const READ_BUFFER = 4 << 20;
/** One hasher alone measured 409 MB/s here; the work is spread across files instead. */
const DEFAULT_WORKERS = Math.min(8, Math.max(1, availableParallelism()));
const BATCH = 64;

export interface FileHash {
  readonly hex: string;
  readonly size: number;
}

type Hasher = Awaited<ReturnType<typeof createBLAKE3>>;

/** Read buffers, reused per hasher so a fifteen thousand file tree allocates eight. */
const buffers = new WeakMap<Hasher, Buffer[]>();

export async function hashBytes(bytes: Uint8Array): Promise<string> {
  const hasher = await createBLAKE3();
  hasher.init();
  hasher.update(bytes);
  return hasher.digest('hex');
}

/**
 * Hashes one file with a hasher and a read buffer that are both reused. Measured
 * on this machine, over 6,494 files of 66 kB: opening, fstat and a sized read
 * costs 1.56 ms a file, readFileSync 0.48, and a pooled buffer read until the file
 * ends 0.24. Over fifteen thousand files that is the difference between passing
 * and missing the rate the product promises.
 */
export function hashFileWith(hasher: Hasher, file: string): FileHash {
  hasher.init();
  let pool = buffers.get(hasher);
  if (!pool) {
    pool = [];
    buffers.set(hasher, pool);
  }
  const buffer = pool.pop() ?? Buffer.allocUnsafe(READ_BUFFER);
  const fd = openSync(file, 'r');
  try {
    let size = 0;
    for (;;) {
      const bytesRead = readSync(fd, buffer, 0, buffer.length, size);
      if (bytesRead === 0) break;
      hasher.update(buffer.subarray(0, bytesRead));
      size += bytesRead;
    }
    return { hex: hasher.digest('hex'), size };
  } finally {
    closeSync(fd);
    pool.push(buffer);
  }
}

export async function hashFileInline(file: string): Promise<FileHash> {
  return hashFileWith(await createBLAKE3(), file);
}

interface Reply {
  readonly id: number;
  readonly results?: readonly (FileHash & { file: string })[];
  readonly failures?: readonly { file: string; error: string }[];
  readonly error?: string;
}

interface Batch {
  readonly id: number;
  readonly files: readonly string[];
  readonly resolve: (results: readonly (FileHash & { file: string })[]) => void;
  readonly reject: (error: Error) => void;
}

/**
 * A pool of worker threads over the same hasher, fed batches rather than single
 * files: fifteen thousand round trips cost more than the hash does.
 */
class HashPool {
  private readonly workers: Worker[] = [];
  private readonly idle: Worker[] = [];
  private readonly jobs = new Map<number, Batch>();
  private readonly queue: Batch[] = [];
  private nextId = 1;
  private closed = false;

  constructor(size: number, script: string) {
    for (let i = 0; i < size; i += 1) {
      const worker = new Worker(script);
      worker.on('message', (reply: Reply) => this.onReply(worker, reply));
      worker.on('error', (error: Error) => this.failAll(error));
      this.workers.push(worker);
      this.idle.push(worker);
    }
  }

  hashFiles(files: readonly string[]): Promise<readonly (FileHash & { file: string })[]> {
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      const batch: Batch = { id, files, resolve, reject };
      this.jobs.set(id, batch);
      this.queue.push(batch);
      this.dispatch();
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    this.failAll(new Error('Kepler stopped the hashing pool'));
    await Promise.all(this.workers.map((worker) => worker.terminate()));
  }

  private dispatch(): void {
    while (this.idle.length > 0) {
      const batch = this.queue.shift();
      if (!batch) return;
      const worker = this.idle.pop();
      worker?.postMessage({ id: batch.id, files: batch.files });
    }
  }

  private onReply(worker: Worker, reply: Reply): void {
    const batch = this.jobs.get(reply.id);
    this.jobs.delete(reply.id);
    this.idle.push(worker);
    if (!batch) return;
    if (reply.results) {
      const present = new Set(reply.results.map((result) => result.file));
      const missing = batch.files.filter((file) => !present.has(file));
      if (missing.length > 0) {
        batch.reject(new Error(`Kepler could not read ${missing[0]}`));
      } else {
        batch.resolve(reply.results);
      }
    } else {
      batch.reject(new Error(reply.error ?? 'Kepler could not hash a batch'));
    }
    this.dispatch();
  }

  private failAll(error: Error): void {
    if (this.closed && this.jobs.size === 0) return;
    this.closed = true;
    for (const batch of this.jobs.values()) batch.reject(error);
    this.jobs.clear();
    this.queue.length = 0;
  }
}

let pool: HashPool | null = null;
let inline = false;

function workerScript(): string | null {
  if (process.env['KEPLER_HASH_WORKERS'] === '0') return null;
  const named = process.env['KEPLER_HASH_WORKER'];
  if (named && existsSync(named)) return named;
  if (typeof __dirname !== 'string') return null;
  const built = path.join(__dirname, 'hash-worker.js');
  return existsSync(built) ? built : null;
}

export function workerCount(): number {
  const override = Number(process.env['KEPLER_HASH_WORKERS']);
  if (Number.isFinite(override) && override > 0) return override;
  return DEFAULT_WORKERS;
}

function poolFor(): HashPool | null {
  if (inline) return null;
  if (pool) return pool;
  const script = workerScript();
  if (!script) {
    inline = true;
    return null;
  }
  pool = new HashPool(workerCount(), script);
  return pool;
}

export function batchSize(): number {
  return BATCH;
}

/**
 * Hashes files through the pool when the application is running and inline when it
 * is not, which is the case under test. The result keeps the caller's order.
 */
export async function hashFilesInPool(
  files: readonly string[],
): Promise<Map<string, FileHash>> {
  const results = new Map<string, FileHash>();
  const active = poolFor();
  if (!active) {
    const hasher = await createBLAKE3();
    for (const file of files) {
      try {
        const { hex, size } = hashFileWith(hasher, file);
        results.set(file, { hex, size });
      } catch (error) {
        throw new Error(`Kepler could not read ${file}: ${String(error)}`);
      }
    }
    return results;
  }

  const batches: string[][] = [];
  for (let start = 0; start < files.length; start += BATCH) {
    batches.push(files.slice(start, start + BATCH));
  }
  try {
    const done = await Promise.all(batches.map((batch) => active.hashFiles(batch)));
    for (const batch of done) {
      for (const result of batch) results.set(result.file, { hex: result.hex, size: result.size });
    }
    return results;
  } catch (error) {
    if (!inline) {
      inline = true;
      await active.close();
      pool = null;
      return hashFilesInPool(files);
    }
    throw error;
  }
}

export async function closeHashPool(): Promise<void> {
  const active = pool;
  pool = null;
  if (active) await active.close();
}
