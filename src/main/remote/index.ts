/**
 * The remote launcher: the same state machine as a local attempt, driven by asking instead of by
 * watching.
 *
 * A local run's truth arrives as JSON lines on a pipe. A remote one arrives as answers to polls,
 * and the difference that matters is time: a poll can fail, a service can forget a job, and a
 * person can close the application between two answers. So every transition carries the time it
 * was last seen, a poll nobody could answer turns the attempt `unknown` instead of leaving it
 * `running`, and the takes are written into the same folder shape a local run writes, so the
 * reader that reads them does not care which backend produced them.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AttemptRecord } from '../../shared/attempt.ts';
import { STALL_POLLS, isOutputFile, redact, type RemoteDriver, type RemoteJob, type RemoteReport, type RemoteState, type RemoteView } from '../../shared/remote.ts';
import type { AttemptBook } from '../attempts/index.ts';

export interface RemoteLauncherOptions {
  readonly book: AttemptBook;
  readonly driver: RemoteDriver;
  /** Anything that must never reach a file, a note or a log. */
  readonly secrets?: readonly string[];
}

/** The folder a remote attempt writes its takes into, derived from its identity. */
export function remoteFolder(root: string, attemptId: string): string {
  return path.join(root, attemptId);
}

const BOOK_STATE: Readonly<Record<RemoteState, 'starting' | 'running' | 'exited' | 'unknown'>> = {
  queued: 'starting',
  running: 'running',
  complete: 'exited',
  failed: 'exited',
  lost: 'unknown',
};

export class RemoteLauncher {
  private readonly book: AttemptBook;
  private readonly driver: RemoteDriver;
  private readonly secrets: readonly string[];
  private readonly views = new Map<string, RemoteView>();
  /** Files already written, so a poll that repeats does not rewrite a take. */
  private readonly written = new Set<string>();

  constructor(options: RemoteLauncherOptions) {
    this.book = options.book;
    this.driver = options.driver;
    this.secrets = options.secrets ?? [];
  }

  /**
   * Record the attempt, hand the job over, and return what is known.
   *
   * The row is written before the service is asked, for the same reason a local launch records
   * before it spawns: a submission that fails must still leave the fact that it was attempted,
   * with the identity the surface already minted.
   */
  async submit(attemptId: string, job: RemoteJob, outFolder: string, configFile: string): Promise<AttemptRecord> {
    const plan = {
      attemptId,
      argv: [`${this.driver.name}:submit`, '--out', outFolder],
      cwd: path.dirname(configFile),
      configFile,
    };
    const recorded = this.book.plan(plan);
    await mkdir(outFolder, { recursive: true });
    let report: RemoteReport;
    let foreignId: string;
    try {
      const submitted = await this.driver.submit(job, outFolder);
      foreignId = submitted.foreignId;
      report = submitted.report;
    } catch (error) {
      return this.book.refused(recorded.id, this.cleaned(`the service refused the job: ${String(error)}`));
    }
    return this.apply(recorded.id, foreignId, report);
  }

  /** One poll, applied to the record. The caller decides how often; nothing here sleeps. */
  async poll(attemptId: string): Promise<AttemptRecord> {
    const view = this.views.get(attemptId);
    if (view === undefined) throw new Error(`${attemptId} is not a job this launcher submitted`);
    if (view.state === 'complete' || view.state === 'failed' || view.state === 'lost') {
      return this.book.read(attemptId);
    }
    let report: RemoteReport;
    try {
      report = await this.driver.poll(view.foreignId, this.folderOf(attemptId));
    } catch (error) {
      /** A poll that could not be answered is not a job that stopped: it is a job nobody can see. */
      report = { state: 'lost', note: `the service could not be asked: ${String(error)}` };
    }
    return this.apply(attemptId, view.foreignId, report);
  }

  /** Every sighting this process holds, for a queue that has to show one list. */
  sightings(): ReadonlyMap<string, RemoteView> {
    return this.views;
  }

  /** What a surface shows, which is the state plus when it was last seen. */
  view(attemptId: string): RemoteView {
    const view = this.views.get(attemptId);
    if (view === undefined) throw new Error(`${attemptId} is not a job this launcher submitted`);
    return view;
  }

  private folderOf(attemptId: string): string {
    const record = this.book.read(attemptId);
    const at = record.plan.argv.indexOf('--out');
    const value = record.plan.argv[at + 1];
    if (value === undefined) throw new Error(`${attemptId} records no out folder`);
    return value;
  }

  private cleaned(text: string): string {
    return redact(text, this.secrets);
  }

  private async apply(attemptId: string, foreignId: string, report: RemoteReport): Promise<AttemptRecord> {
    const out = this.folderOf(attemptId);
    if (report.files !== undefined && report.files.length > 0) {
      for (const file of report.files) {
        const key = `${attemptId}:${file.name}`;
        if (this.written.has(key)) continue;
        /** Only a job's own file names are written: a service does not get to choose a path. */
        if (!isOutputFile(file.name)) continue;
        await writeFile(path.join(out, file.name), this.cleaned(file.text), 'utf8');
        this.written.add(key);
      }
    }

    const previous = this.views.get(attemptId);
    const same = previous !== undefined && previous.state === report.state && previous.note === (report.note ?? null);
    const unchanged = same ? previous.unchanged + 1 : 0;
    /**
     * Twenty identical answers is a finding, not a reason to keep asking. A one episode job that
     * has said nothing new for three minutes is not slow, it is stuck, and the record says so
     * rather than leaving a person watching a spinner that is billing somebody's quota.
     */
    const stalled = unchanged >= STALL_POLLS && (report.state === 'queued' || report.state === 'running');
    const view: RemoteView = {
      attemptId,
      service: this.driver.name,
      foreignId,
      state: stalled ? 'lost' : report.state,
      lastSeenAt: new Date().toISOString(),
      polls: (previous?.polls ?? 0) + 1,
      unchanged,
      note: stalled
        ? `the service said the same thing ${unchanged + 1} times: ${report.note ?? 'no reason given'}, which this build treats as a stall rather than progress`
        : report.note === undefined
          ? null
          : this.cleaned(report.note),
    };
    this.views.set(attemptId, view);

    const state = BOOK_STATE[view.state];
    const updated = this.book.observed(attemptId, state, view.note);
    if (report.lines !== undefined) this.book.seen(attemptId, report.lines);
    /** A finished job's last take goes in the record, the same way a child's did. */
    if (view.state === 'complete' || view.state === 'failed') {
      const exitCode = view.state === 'complete' ? 0 : 1;
      return this.book.exited(attemptId, exitCode, updated.take);
    }
    return updated;
  }
}
