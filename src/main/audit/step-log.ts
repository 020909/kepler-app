import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { PhysicsLogRow, PhysicsPhase } from '../generate/physics.ts';

/**
 * The step log: one JSON line per frame, one file per episode.
 *
 * It exists because an audit check has to be arithmetic over what happened, not a second opinion
 * computed while the simulator is still open. The file is written when its episode ends, so a run
 * that dies halfway leaves the episodes it finished readable rather than one buffer nobody can open.
 */
export class StepLog {
  readonly #folder: string;
  readonly #buffers = new Map<string, string[]>();
  readonly #pending: Promise<void>[] = [];
  readonly #failures: string[] = [];

  constructor(folder: string) {
    this.#folder = folder;
  }

  add(row: PhysicsLogRow): void {
    const key = StepLog.key(row.phase, row.episode);
    const lines = this.#buffers.get(key) ?? [];
    lines.push(JSON.stringify(row));
    this.#buffers.set(key, lines);
  }

  /** Write the episode that just ended and drop its buffer. */
  endEpisode(phase: PhysicsPhase, episode: number, succeeded: boolean): void {
    const key = StepLog.key(phase, episode);
    const lines = this.#buffers.get(key);
    if (lines === undefined) return;
    this.#buffers.delete(key);
    const file = path.join(this.#folder, `${key}.jsonl`);
    const header = JSON.stringify({ kind: 'episode', phase, episode, succeeded });
    this.#pending.push(
      mkdir(this.#folder, { recursive: true })
        .then(() => writeFile(file, `${[header, ...lines].join('\n')}\n`, 'utf8'))
        .catch((error: unknown) => {
          /** A log that could not be written is a hole in the audit, not a detail to swallow. */
          this.#failures.push(`${key}: ${error instanceof Error ? error.message : String(error)}`);
        }),
    );
  }

  /** Wait for every episode file this run wrote, and answer with the ones that could not be written. */
  async flush(): Promise<readonly string[]> {
    await Promise.all(this.#pending);
    this.#pending.length = 0;
    return [...this.#failures];
  }

  private static key(phase: PhysicsPhase, episode: number): string {
    return `${phase}-${String(episode).padStart(4, '0')}`;
  }
}
