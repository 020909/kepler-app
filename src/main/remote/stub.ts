/**
 * A service that behaves like a backend without being one.
 *
 * It exists so the state machine, the take collection and the surface can be built and tested
 * while the credential is still being asked for: a real submission is a separate step, and a
 * launcher that only works once a token arrives is a launcher nothing has tested.
 *
 * The script is explicit — queued, running, complete, with the files the job produced — because a
 * stub that decided its own answers would be a second opinion about the protocol.
 */
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import type { RemoteDriver, RemoteJob, RemoteReport } from '../../shared/remote.ts';

export interface StubOptions {
  readonly name?: string;
  /** What the job produces when it completes: one take file per name given. */
  readonly files?: readonly { readonly name: string; readonly text: string }[];
  /** How many polls answer `running` before the job completes. */
  readonly runsFor?: number;
  /** Answer every poll after the first with `lost`, to prove a job nobody can see is not progress. */
  readonly lose?: boolean;
}

export class StubDriver implements RemoteDriver {
  readonly name: string;
  private readonly options: StubOptions;
  private readonly polls = new Map<string, number>();

  constructor(options: StubOptions = {}) {
    this.options = options;
    this.name = options.name ?? 'stub';
  }

  async submit(job: RemoteJob, outFolder: string): Promise<{ foreignId: string; report: RemoteReport }> {
    const foreignId = `${this.name}-${job.episodes}-${job.seed}`;
    this.polls.set(foreignId, 0);
    /** The job's own request, kept beside the takes so the stub cannot forget what it was asked. */
    await writeFile(path.join(outFolder, 'job.json'), JSON.stringify(job), 'utf8').catch(() => undefined);
    return { foreignId, report: { state: 'queued', note: `${this.name} accepted ${job.episodes} episodes` } };
  }

  async poll(foreignId: string): Promise<RemoteReport> {
    const seen = (this.polls.get(foreignId) ?? 0) + 1;
    this.polls.set(foreignId, seen);
    if (this.options.lose === true && seen > 1) {
      return { state: 'lost', note: 'the service stopped answering about this job' };
    }
    if (seen <= (this.options.runsFor ?? 1)) {
      /** The same words every time, like a real service: a stall is identical answers. */
      return { state: 'running', note: 'still running', lines: seen };
    }
    const files = this.options.files ?? [];
    return { state: 'complete', note: `finished after ${seen} polls`, lines: seen + files.length, files };
  }
}
