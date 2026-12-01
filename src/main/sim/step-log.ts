/**
 * The step log a run writes: one JSON line per kept frame, bounded.
 *
 * A log is the evidence a physics audit reads, and an unbounded one is how a 30-minute run fills a
 * disk. The writer stops at the byte cap and says `truncated`, so a reader knows the last frames are
 * missing rather than assuming the run ended there.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export interface StepLogFrame {
  readonly t: number;
  readonly qpos: readonly number[];
  readonly qvel: readonly number[];
  readonly hash: string;
  readonly tool?: readonly number[];
}

export interface StepLogResult {
  readonly path: string;
  readonly bytes: number;
  readonly lines: number;
  readonly truncated: boolean;
}

export interface StepLogOptions {
  readonly dir: string;
  readonly limitBytes?: number;
}

export class StepLog {
  private readonly dir: string;
  private readonly limitBytes: number;

  constructor(options: StepLogOptions) {
    this.dir = options.dir;
    this.limitBytes = options.limitBytes ?? 5 * 1024 * 1024;
  }

  write(runId: string, frames: readonly StepLogFrame[]): StepLogResult {
    mkdirSync(this.dir, { recursive: true });
    const safe = runId.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'run';
    const file = path.join(this.dir, `${safe}.jsonl`);
    const lines: string[] = [];
    let bytes = 0;
    let truncated = false;
    for (const frame of frames) {
      const line = `${JSON.stringify(frame)}\n`;
      const size = Buffer.byteLength(line, 'utf8');
      if (bytes + size > this.limitBytes) {
        truncated = true;
        break;
      }
      lines.push(line);
      bytes += size;
    }
    writeFileSync(file, lines.join(''));
    return { path: file, bytes, lines: lines.length, truncated };
  }
}
