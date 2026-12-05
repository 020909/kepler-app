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
import { artefactSentence, type ArtefactManifest, type CollectedArtefact } from '../../shared/artefact.ts';
import { STALL_POLLS, isOutputFile, redact, type RemoteDriver, type RemoteJob, type RemoteReport, type RemoteState, type RemoteView } from '../../shared/remote.ts';
import type { AttemptBook } from '../attempts/index.ts';
import { collectArtefact } from './collect.ts';
import { costLine, writeCostLine } from './cost.ts';

export interface RemoteLauncherOptions {
  readonly book: AttemptBook;
  readonly driver: RemoteDriver;
  /** Anything that must never reach a file, a note or a log. */
  readonly secrets?: readonly string[];
  /** The clock, injected so a cost line is a measurement a test can restate. */
  readonly now?: () => number;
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
  /** What each job declared it would produce, kept so a partial collection can be resumed. */
  private readonly manifests = new Map<string, ArtefactManifest>();
  /** What the service said, before the disk's answer is appended to it. */
  private readonly serviceNotes = new Map<string, string | null>();
  /** Jobs whose artefact has been collected once, so a repeated poll does not re-verify gigabytes. */
  private readonly collected = new Set<string>();
  /** When each job was submitted, so a run's cost is its own duration rather than the app's uptime. */
  private readonly submittedAt = new Map<string, number>();
  /** Whether each job asked for a card, which is what makes an hour of it quota rather than CPU. */
  private readonly gpu = new Map<string, boolean>();
  private readonly now: () => number;

  constructor(options: RemoteLauncherOptions) {
    this.book = options.book;
    this.driver = options.driver;
    this.secrets = options.secrets ?? [];
    this.now = options.now ?? (() => Date.now());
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
      gpu: job.gpu === true,
    };
    const recorded = this.book.plan(plan);
    this.submittedAt.set(attemptId, this.now());
    this.gpu.set(attemptId, job.gpu === true);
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

  /**
   * Try the collection again, for a job whose artefact came back partial.
   *
   * This is what makes a collection resumable: a session that died after three of five files leaves
   * those three verified on disk, and asking again fetches the two that are missing rather than the
   * five. The manifest is the one the job declared, so a retry cannot collect a different artefact.
   */
  async collect(attemptId: string): Promise<AttemptRecord> {
    const view = this.views.get(attemptId);
    if (view === undefined) throw new Error(`${attemptId} is not a job this launcher submitted`);
    const manifest = this.manifests.get(attemptId);
    if (manifest === undefined) {
      throw new Error(`${attemptId} declared no artefact, so there is nothing on the service to collect`);
    }
    const artefact = await this.collectInto(attemptId, view.foreignId, manifest);
    this.collected.add(attemptId);
    const note = composeNote(this.serviceNotes.get(attemptId) ?? null, artefact);
    this.views.set(attemptId, { ...view, artefact, note });
    return this.book.observed(attemptId, view.state === 'complete' ? 'exited' : BOOK_STATE[view.state], note);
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

  /**
   * Fetch and verify what a job declared, into the folder the attempt owns.
   *
   * A driver without a `readArtefact` has nothing to hand over, and the collector records every
   * declared file as missing rather than this guessing: an artefact nobody offered is a partial
   * artefact, not an empty one.
   */
  private async collectInto(attemptId: string, foreignId: string, manifest: ArtefactManifest): Promise<CollectedArtefact> {
    const driver = this.driver;
    const read = driver.readArtefact;
    return collectArtefact({
      folder: this.folderOf(attemptId),
      manifest,
      read: async (entry) => (read === undefined ? null : read.call(driver, foreignId, entry)),
    });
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
    if (report.artefact !== undefined) this.manifests.set(attemptId, report.artefact);
    /**
     * The manifest arrives with the finish, so the collection happens here rather than at submit: a
     * job that declared five files is fetched when it says it produced them, and the answer is the
     * disk's rather than the service's.
     */
    let artefact: CollectedArtefact | undefined = previous?.artefact;
    const manifest = this.manifests.get(attemptId);
    if (manifest !== undefined && report.state === 'complete' && !this.collected.has(attemptId)) {
      artefact = await this.collectInto(attemptId, foreignId, manifest);
      this.collected.add(attemptId);
    }

    const serviceNote = report.note === undefined ? null : this.cleaned(report.note);
    this.serviceNotes.set(attemptId, serviceNote);
    const note = composeNote(serviceNote, artefact);
    const same = previous !== undefined && previous.state === report.state && previous.note === note;
    const unchanged = same ? previous.unchanged + 1 : 0;
    /**
     * Twenty identical answers **while running** is a finding, not a reason to keep asking: a job
     * that has said nothing new for five minutes is stuck, and the record says so rather than leaving
     * a person watching a spinner that is billing somebody's quota.
     *
     * `queued` is not that. A free-tier GPU has a queue, and a job waiting its turn says `queued` for
     * as long as the queue is long — the first real fine-tune of a generated dataset sat there for
     * twenty-one polls and was called a stall by this rule, which turned a job that was about to run
     * into a lost attempt. A queued job's bound is the caller's deadline, not a poll count.
     *
     * K31: a driver whose service is silent while a job runs (Kaggle) is exempt for the same reason.
     * The first LeRobot probe, a 1.5-hour job, was called lost after 32 minutes of honest "running".
     */
    const stalled = unchanged >= STALL_POLLS && report.state === 'running' && this.driver.silentWhileRunning !== true;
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
        : note,
      ...(artefact === undefined ? {} : { artefact }),
    };
    this.views.set(attemptId, view);

    const state = BOOK_STATE[view.state];
    const updated = this.book.observed(attemptId, state, view.note);
    if (report.lines !== undefined) this.book.seen(attemptId, report.lines);
    /**
     * What the run cost, written beside its files the moment it finishes.
     *
     * A CPU job spends no GPU quota and still gets a line, because a zero that is stated and a zero
     * that is assumed read the same in a report and only one of them can be checked.
     */
    if (report.state === 'complete' || report.state === 'failed') {
      const submittedAt = this.submittedAt.get(attemptId);
      const minutes = submittedAt === undefined ? 0 : (this.now() - submittedAt) / 60_000;
      const line = costLine({ gpuMinutes: this.gpu.get(attemptId) === true ? minutes : 0 });
      await writeCostLine(out, line).catch(() => undefined);
    }
    /** A finished job's last take goes in the record, the same way a child's did. */
    if (view.state === 'complete' || view.state === 'failed') {
      const exitCode = view.state === 'complete' ? 0 : 1;
      return this.book.exited(attemptId, exitCode, updated.take);
    }
    return updated;
  }
}

/**
 * What the record says: the service's sentence, then the disk's.
 *
 * They answer different questions — the job finished, and here is what arrived — and a record that
 * kept only the first would report a checkpoint it does not have.
 */
function composeNote(serviceNote: string | null, artefact: CollectedArtefact | undefined): string | null {
  if (artefact === undefined) return serviceNote;
  const sentence = artefactSentence(artefact);
  return serviceNote === null ? sentence : `${serviceNote} \u00b7 ${sentence}`;
}
