/**
 * A job that is not a process.
 *
 * The launcher was built so that a remote backend would be a second implementation rather than a
 * rewrite: a job goes out, the answer comes back later, and the record says what is known and
 * when. This is the vocabulary that second implementation shares, and it is deliberately small —
 * a service holds a job, reports on it, and hands back the files it produced.
 *
 * A remote attempt has no live stream. Everything a surface learns is a poll, so every view says
 * **when it was last seen** instead of implying that silence is progress.
 */

/**
 * How many identical answers in a row mean a stall rather than a slow job.
 *
 * A one episode CPU job that has not changed its status or its log in twenty polls is stuck. The
 * number lives here so the launcher and a surface cannot disagree about when to stop asking.
 */
export const STALL_POLLS = 20;

/** What a service says about a job it holds. */
export type RemoteState = 'queued' | 'running' | 'complete' | 'failed' | 'lost';

/**
 * The files a remote job is allowed to leave behind, named in one place.
 *
 * It was written twice — once to collect and once to write — and both copies said `episode-N.json`,
 * so a fit's `checkpoint.json` was collected, then dropped on the floor at the write. Two copies of a
 * rule are two chances to forget half of it, so the rule lives here and both sides read it.
 */
export const OUTPUT_FILE = /^(episode-\d+|checkpoint)\.json$/;

export function isOutputFile(name: string): boolean {
  return OUTPUT_FILE.test(name);
}

export interface RemoteJob {
  /** The environment and episode count, in the same terms a local run is asked for. */
  readonly env: string;
  readonly episodes: number;
  readonly seed: number;
  readonly policy: string;
  /** The controller constants, which travel as data so the run is reproducible from its record. */
  /**
   * The job's own parameters. Numbers are the knobs a fit turns; a string is an address a job is
   * told about rather than a quantity it computes with — `resume_from` is the one this build sends
   * (spec 2.10), and widening the value type is what lets the request carry it without a second
   * field that every caller would then have to know about.
   */
  readonly params: Readonly<Record<string, number | string>>;
}

/** One answer from a service, with the files it produced when it is done. */
export interface RemoteReport {
  readonly state: RemoteState;
  /** The file the job wrote, by name, when the service says it is complete. */
  readonly files?: readonly { readonly name: string; readonly text: string }[] | undefined;
  /** A sentence a person reads: what the service said, or why it could not be asked. */
  readonly note?: string | undefined;
  /** How many lines of output the job has produced, when the service counts them. */
  readonly lines?: number | undefined;
}

/**
 * A backend. The only interface a remote launcher needs, so the stub and the real service are
 * interchangeable and the state machine is tested without a credential or a network.
 */
export interface RemoteDriver {
  /** What this driver is called in a note, so a record says which service it was. */
  readonly name: string;
  submit(job: RemoteJob, outFolder: string): Promise<{ readonly foreignId: string; readonly report: RemoteReport }>;
  poll(foreignId: string, outFolder: string): Promise<RemoteReport>;
}

/**
 * What a surface shows about a remote attempt.
 *
 * `lastSeenAt` and `polls` exist because the absence of news is not news. A job that stopped
 * answering is `unknown` with the time it was last seen, which is a fact; a job that is `running`
 * because we stopped asking is a fiction this type refuses to hold.
 */
export interface RemoteView {
  readonly attemptId: string;
  readonly service: string;
  readonly foreignId: string;
  readonly state: RemoteState;
  readonly lastSeenAt: string;
  readonly polls: number;
  /** Consecutive polls that said the same thing, so a caller can see a stall forming. */
  readonly unchanged: number;
  readonly note: string | null;
}

/**
 * Every secret this process was given, removed from any text before it is written or shown.
 *
 * The rule is that the token is configuration and never an artefact: it does not enter an argv, a
 * take, a note, a log or a bundle. Redaction is the belt to the braces that keep it out in the
 * first place, because an error message from a service is exactly where a credential leaks.
 */
export function redact(text: string, secrets: readonly string[]): string {
  let clean = text;
  for (const secret of secrets) {
    if (secret.length >= 8) clean = clean.split(secret).join('[redacted]');
  }
  return clean;
}
