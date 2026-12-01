/**
 * One simulator, restarted a bounded number of times.
 *
 * A crashed worker is a process that died, not a model that is wrong. The supervisor restarts at
 * most three times and refuses after that, so a model that crashes the solver every time cannot
 * spin the window; every restart keeps the crash tail, and a close kills the process rather than
 * leaving an orphan. The caller passes the whole operation, because retrying half a load is how a
 * session ends up believing a model it never loaded.
 */
import { MujocoError, MujocoWorker, type MujocoOptions } from './mujoco.ts';

export class MujocoSupervisor {
  private readonly options: MujocoOptions;
  private readonly maxRestarts: number;
  private worker: MujocoWorker | null = null;
  private restartsUsed = 0;
  private tail = '';

  constructor(options: MujocoOptions, maxRestarts = 3) {
    this.options = options;
    this.maxRestarts = maxRestarts;
  }

  get restarts(): number {
    return this.restartsUsed;
  }

  get stderrTail(): string {
    return this.tail.length > 0 ? this.tail : (this.worker?.stderrTail() ?? '');
  }

  private ensure(): MujocoWorker {
    if (this.worker === null) {
      this.worker = new MujocoWorker(this.options);
      this.worker.start();
    }
    return this.worker;
  }

  /** Run an operation, restarting once per crash up to the limit. */
  async use<T>(operation: (worker: MujocoWorker) => Promise<T>): Promise<T> {
    let last: unknown = null;
    for (let attempt = 0; attempt <= this.maxRestarts; attempt += 1) {
      const worker = this.ensure();
      try {
        return await operation(worker);
      } catch (error) {
        last = error;
        const restartable = error instanceof MujocoError && (error.code === 'WORKER_CRASHED' || error.code === 'TIMEOUT');
        if (!restartable || this.restartsUsed >= this.maxRestarts) throw error;
        this.tail = worker.stderrTail();
        worker.killNow();
        this.worker = null;
        this.restartsUsed += 1;
      }
    }
    throw last instanceof Error ? last : new MujocoError('WORKER_CRASHED', 'the supervisor exhausted its restarts');
  }

  async close(): Promise<void> {
    const worker = this.worker;
    this.worker = null;
    if (worker !== null) {
      try {
        await worker.close();
      } finally {
        worker.killNow();
      }
    }
  }
}
