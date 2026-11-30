/**
 * A service that behaves like a backend without being one.
 *
 * It exists so the state machine, the take collection and the surface can be built and tested
 * while the credential is still being asked for: a real submission is a separate step, and a
 * launcher that only works once a token arrives is a launcher nothing has tested.
 *
 * The script is explicit — queued, running, complete, with the files the job produced — because a
 * stub that decided its own answers would be a second opinion about the protocol.
 *
 * It can also serve an **artefact**: a manifest and the bytes each declared path answers with, so
 * the collector is exercised against the shape a real checkpoint takes — several files, one of them
 * deliberately wrong, and a session that dies partway through and is asked again.
 */
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import type { ArtefactEntry, ArtefactManifest } from '../../shared/artefact.ts';
import type { RemoteDriver, RemoteJob, RemoteReport } from '../../shared/remote.ts';

/** What a stub job declares it will produce, and what it answers for each declared file. */
export interface StubArtefact {
  readonly manifest: ArtefactManifest;
  /** By declared path. A path absent from here is a file the job does not offer. */
  readonly content: Readonly<Record<string, string | Uint8Array>>;
  /** How many fetches the session survives before it stops answering, so a drop can be simulated. */
  readonly dropAfter?: number;
}

export interface StubOptions {
  readonly name?: string;
  /** What the job produces when it completes: one take file per name given. */
  readonly files?: readonly { readonly name: string; readonly text: string }[];
  /** How many polls answer `running` before the job completes. */
  readonly runsFor?: number;
  /**
   * How many polls answer `queued` before the job even starts.
   *
   * A free-tier GPU has a queue, and a job waiting its turn says the same word for as long as the
   * queue is long. It is the shape that made a real fit look stuck, so the stub can produce it.
   */
  readonly queuedFor?: number;
  /** Answer every poll after the first with `lost`, to prove a job nobody can see is not progress. */
  readonly lose?: boolean;
  readonly artefact?: StubArtefact;
}

export class StubDriver implements RemoteDriver {
  readonly name: string;
  private readonly options: StubOptions;
  private readonly polls = new Map<string, number>();
  private served = 0;
  /** How many files this session will hand over, which `revive` lifts to no limit at all. */
  private ceiling: number;

  constructor(options: StubOptions = {}) {
    this.options = options;
    this.name = options.name ?? 'stub';
    this.ceiling = options.artefact?.dropAfter ?? Number.POSITIVE_INFINITY;
  }

  /** Files this stub actually handed over, which is how a resumed collection proves it did not restart. */
  get fetchCount(): number {
    return this.served;
  }

  /** The session is alive again, after a simulated drop: the next collection may fetch everything. */
  revive(): void {
    this.ceiling = Number.POSITIVE_INFINITY;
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
    if (seen <= (this.options.queuedFor ?? 0)) {
      return { state: 'queued', note: 'waiting for a GPU', lines: seen };
    }
    if (seen <= (this.options.queuedFor ?? 0) + (this.options.runsFor ?? 1)) {
      /** The same words every time, like a real service: a stall is identical answers. */
      return { state: 'running', note: 'still running', lines: seen };
    }
    const files = this.options.files ?? [];
    const declared = this.options.artefact;
    return {
      state: 'complete',
      note: `finished after ${seen} polls`,
      lines: seen + files.length,
      files,
      ...(declared === undefined ? {} : { artefact: declared.manifest }),
    };
  }

  /**
   * One declared file.
   *
   * A file the manifest names and this stub does not hold answers null — the same answer a real
   * service gives for a path it did not produce, and the one the collector records as missing rather
   * than inventing. The drop counter is the session dying: the files that arrived before it stay on
   * disk, and asking again is what a resume is.
   */
  async readArtefact(_foreignId: string, entry: ArtefactEntry): Promise<Uint8Array | null> {
    const declared = this.options.artefact;
    if (declared === undefined) return null;
    if (this.served >= this.ceiling) return null;
    const content = declared.content[entry.path];
    if (content === undefined) return null;
    this.served += 1;
    return typeof content === 'string' ? new TextEncoder().encode(content) : content;
  }
}
