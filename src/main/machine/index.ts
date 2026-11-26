/**
 * The machine's own numbers (spec 2.9), sampled by the process that owns the box.
 *
 * This is the half of the lane argument no tracker can supply. A tracker is told a step took 0.9
 * seconds; only the machine can say that the accelerator was idle for most of it, and the published
 * case for why that matters is a B200 deployment found running with its GPU idle thirty per cent of
 * the time while every logged metric looked healthy.
 *
 * Two sources and no invention. Utilisation comes from `nvidia-smi` when the box has one, and the
 * host's own busy fraction comes from the kernel's per-core counters, which are always there. A
 * machine with no GPU reports no GPU lane rather than a zero, because a zero is a claim that the
 * accelerator was idle and "there is no accelerator" is a different fact.
 */
import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** One reading of the box, at the instant it was taken. */
export interface MachineSample {
  readonly at: number;
  /** The host's own busy fraction, 0 to 100. Always present: the kernel counts it for us. */
  readonly hostCpu: number;
  /** GPU utilisation 0 to 100, or null when this machine has no accelerator to ask. */
  readonly gpuUtil: number | null;
  /** GPU memory in gigabytes, or null when there is no accelerator to ask. */
  readonly gpuMemGb: number | null;
  /** Where the GPU numbers came from, so a lane can say it. Null when there are none. */
  readonly gpuSource: string | null;
}

let previous: { idle: number; total: number } | null = null;

/** The host's busy fraction since the previous call, from the kernel's own per-core totals. */
function hostCpu(): number {
  let idle = 0;
  let total = 0;
  for (const core of os.cpus()) {
    const times = core.times;
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  const last = previous;
  previous = { idle, total };
  if (last === null || total <= last.total) {
    // The first reading has nothing to difference against; the average since boot is the honest
    // number rather than none, and it is labelled as an average by being the only sample available.
    return total === 0 ? 0 : Math.round((1 - idle / total) * 100);
  }
  const totalDelta = total - last.total;
  const idleDelta = idle - last.idle;
  return totalDelta <= 0 ? 0 : Math.round((1 - idleDelta / totalDelta) * 100);
}

/** Utilisation and memory from `nvidia-smi`, or null when this machine has no GPU to ask. */
async function gpu(): Promise<{ util: number; memGb: number; source: string } | null> {
  try {
    const { stdout } = await run('nvidia-smi', ['--query-gpu=utilization.gpu,memory.used', '--format=csv,noheader,nounits'], {
      timeout: 1500,
    });
    const line = stdout.split('\n').find((one) => one.trim() !== '');
    if (line === undefined) return null;
    const parts = line.split(',').map((part) => Number(part.trim()));
    const util = parts[0];
    const mem = parts[1];
    if (util === undefined || mem === undefined) return null;
    if (!Number.isFinite(util) || !Number.isFinite(mem)) return null;
    return { util, memGb: mem / 1024, source: 'nvidia-smi' };
  } catch {
    return null;
  }
}

/** One reading, taken now. Never throws: a box without an accelerator answers with nulls. */
export async function sampleMachine(at: number): Promise<MachineSample> {
  const accelerator = await gpu();
  return {
    at,
    hostCpu: hostCpu(),
    gpuUtil: accelerator?.util ?? null,
    gpuMemGb: accelerator?.memGb ?? null,
    gpuSource: accelerator?.source ?? null,
  };
}

/** The sampler a live run keeps: a reading every period, into a ring the lanes read back. */
export class MachineSampler {
  private readonly history: MachineSample[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly periodMs = 2000, private readonly keep = 300) {}

  get samples(): readonly MachineSample[] {
    return this.history;
  }

  get running(): boolean {
    return this.timer !== null;
  }

  /** Starts taking readings; calling it twice is a no-op rather than two samplers. */
  start(now: () => number = () => Date.now()): void {
    if (this.timer !== null) return;
    const take = (): void => {
      void sampleMachine(now()).then((sample) => {
        this.history.push(sample);
        if (this.history.length > this.keep) this.history.splice(0, this.history.length - this.keep);
      });
    };
    take();
    this.timer = setInterval(take, this.periodMs);
    // The interval must not keep the process alive on its own.
    if (typeof this.timer === 'object' && this.timer !== null && 'unref' in this.timer) this.timer.unref();
  }

  stop(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
  }
}
