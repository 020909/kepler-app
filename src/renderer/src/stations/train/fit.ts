/**
 * A fit, as a person types it and as the surface says it back.
 *
 * The request is four numbers and two words, and every refusal here is a sentence rather than
 * a disabled button, because a submit that does nothing teaches a person that the fit is
 * broken rather than that the folder is empty. The kernel slug is checked here because it is
 * the field that decides where the job goes: `slug` genuinely selects the target now, so a
 * typo in it is a job on somebody else's kernel.
 *
 * The identity is minted from the kernel and a stamp before anything is sent, so a submission
 * that fails still leaves a name behind in the book — a refusal that leaves no trace is a
 * refusal nobody can look up.
 */
import type { QueueRow } from '../../../../main/queue/index.ts';
import type { FitRequest } from '../../../../main/fit/index.ts';

export interface FitDraft {
  readonly takes: string;
  readonly episodes: string;
  readonly epochs: string;
  readonly slug: string;
  readonly gpu: boolean;
}

export const EMPTY_FIT: FitDraft = { takes: '', episodes: '', epochs: '', slug: '', gpu: false };

/** A whole number above zero, or null when the field says something else. */
function whole(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value > 0 ? value : null;
}

/**
 * The sentence a person reads when this draft would not make a fit, or null when it would.
 *
 * Each one names the field and the reason. A validation that returns a flag leaves the surface
 * to invent a sentence, which is how a form ends up saying "invalid input" about a folder.
 */
export function fitRefusal(draft: FitDraft): string | null {
  if (draft.takes.trim() === '') {
    return 'a fit needs a folder for its takes, and this one names none';
  }
  if (whole(draft.episodes) === null) {
    return `episodes has to be a whole number above zero; this says ${JSON.stringify(draft.episodes)}`;
  }
  if (whole(draft.epochs) === null) {
    return `epochs has to be a whole number above zero; this says ${JSON.stringify(draft.epochs)}`;
  }
  const slug = draft.slug.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(slug)) {
    return `the kernel has to be a slug like owner/name, because that is what decides where the job runs; this says ${JSON.stringify(draft.slug)}`;
  }
  return null;
}

/** The request, once the draft has been refused or accepted. Only call it on a draft that passed. */
export function fitRequest(draft: FitDraft): FitRequest {
  return {
    takes: draft.takes.trim(),
    episodes: whole(draft.episodes) ?? 0,
    epochs: whole(draft.epochs) ?? 0,
    slug: draft.slug.trim(),
    gpu: draft.gpu,
  };
}

/**
 * What the fit will see, stated before it is sent.
 *
 * `episodes × epochs` is the number of passes over the takes, which is the only arithmetic that
 * can be honest before the job runs: nothing here can promise a score, and a bill that quotes
 * one would be the stale number this product exists to catch.
 */
export function fitBillLine(request: FitRequest): string {
  const passes = request.episodes * request.epochs;
  const episodes = `${request.episodes} ${request.episodes === 1 ? 'episode' : 'episodes'}`;
  const epochs = `${request.epochs} ${request.epochs === 1 ? 'epoch' : 'epochs'}`;
  return `${episodes} \u00d7 ${epochs} \u00b7 ${passes.toLocaleString('en-US')} passes over the takes \u00b7 to ${
    request.slug
  } \u00b7 ${
    request.gpu ? 'a GPU is asked for, and it spends quota' : 'no GPU is asked for, so it runs on the service\u2019s CPU'
  }`;
}

/**
 * The identity a fit gets before anything is sent: `fit-<kernel>-<stamp>`.
 *
 * The `fit-` prefix is not decoration: the main process refuses a submission whose id does not
 * start with it, because the prefix is how a fit is told apart from a rollout in one book. This
 * mirrors `fitAttemptId` in `src/main/fit/index.ts`, which the renderer cannot import without
 * dragging the remote driver into the window, and a test holds the two to the same answer.
 */
export function fitId(request: FitRequest, stamp: string): string {
  return `fit-${request.slug.split('/').pop() ?? 'kernel'}-${stamp}`;
}

/** What a person reads under the form while the request is not yet a fit. */
export function unwiredFit(): string {
  return 'nothing submitted: this build exposes no fit channel';
}

/** A submission that was reached and refused keeps the service's own words. */
export function refusedFit(reason: unknown): string {
  const text = reason instanceof Error ? reason.message : String(reason ?? '');
  return `the fit was refused: ${text === '' ? 'the service said nothing' : text}`;
}

/** A fit is being followed only while it can still change; exited and refused are the end. */
export function stillMoving(state: string): boolean {
  return state === 'ready' || state === 'starting' || state === 'running' || state === 'unknown';
}

/**
 * How long ago, in the words a person says out loud.
 *
 * A queue is a fact somebody reasons about, so the time is stated rather than drawn: "40 s ago"
 * is something a person can hold against their own memory of pressing submit, and a spinner is
 * not. Seconds under a minute, then minutes, then hours, and nothing more precise than that at
 * any scale, because precision on a service's clock is not knowledge.
 */
export function agoOf(milliseconds: number): string {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return `${hours} h ago`;
}

export interface FitProgress {
  readonly state: string;
  readonly note: string | null;
  readonly service: string;
  readonly lastSeenAt: string | null;
  /** Where the fit will leave its checkpoint, when the request named a folder. */
  readonly checkpointPath: string | null;
  /** True once something has actually driven the checkpoint through the environment. */
  readonly measured?: boolean;
  /** Now, in epoch milliseconds, so the sentence can say how long ago without owning a clock. */
  readonly nowMs: number;
}

/**
 * What is happening to a fit, in one sentence a person can reason about.
 *
 * Four sentences, and each one says a different thing rather than the same thing with a
 * different colour. A queued job says it is waiting and when it was last heard from; a running
 * one says what the service last said; a finished one points at the checkpoint and says out loud
 * that nothing has measured it, because `checkpoint.json` is not a result; and an attempt this
 * window has forgotten says so, with the last thing it saw, because a job on somebody's GPU does
 * not stop existing when a process restarts.
 */
export function fitProgressSentence(progress: FitProgress): string {
  const at = progress.lastSeenAt === null ? null : new Date(progress.lastSeenAt).getTime();
  const seen = at === null || Number.isNaN(at) ? null : agoOf(progress.nowMs - at);

  if (progress.state === 'refused') {
    return `refused: ${progress.note ?? 'the service gave no reason'}`;
  }
  if (progress.state === 'exited') {
    if (progress.checkpointPath === null) {
      return 'finished, and this request named no folder, so there is no checkpoint to point at';
    }
    // A checkpoint is a file, not a result: the sentence says which it is.
    return progress.measured === true
      ? `finished, and its checkpoint at ${progress.checkpointPath} has been driven through the environment`
      : `finished, and its checkpoint is at ${progress.checkpointPath}; nothing has measured it yet, so it is not a result`;
  }
  if (progress.state === 'unknown') {
    const last = progress.note ?? 'that it was still running';
    return seen === null
      ? `this window no longer holds a view of this job, and the last thing it saw was ${last}`
      : `this window no longer holds a view of this job; the last thing it saw was ${last}, ${seen}`;
  }
  if (progress.state === 'running') {
    const said = progress.note === null ? 'running' : `running, and the service last said ${JSON.stringify(progress.note)}`;
    return seen === null ? said : `${said}, last seen ${seen}`;
  }
  // ready and starting are both a submission waiting for a machine.
  return seen === null ? 'waiting for a GPU, and the service has not answered yet' : `waiting for a GPU, last seen ${seen}`;
}

/**
 * Where a queue row ran, in the word a person uses.
 *
 * `local` is not a service's name, it is this application's own process, and calling it a
 * service would make a laptop fit look like a cloud job.
 */
export function serviceWord(row: QueueRow): string {
  return row.service === 'local' ? 'this machine' : row.service;
}

/**
 * When a row was last heard from, or the reason there is no time to print.
 *
 * A local row answers by existing, so it has no last time and the surface says so instead of
 * printing the moment the poll ran — a time that is really "now" is the stale number wearing a
 * live face.
 */
export function lastSeenWord(row: QueueRow): string {
  if (row.service === 'local') return 'answers by existing';
  if (row.lastSeenAt === null) return 'not seen since it was recorded';
  return `last seen ${clockOf(row.lastSeenAt)}`;
}

/** `14:02:11`, from UTC parts, so the same row reads the same on every machine. */
export function clockOf(at: string): string {
  const parsed = new Date(at);
  if (Number.isNaN(parsed.getTime())) return 'at an unreadable time';
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${two(parsed.getUTCHours())}:${two(parsed.getUTCMinutes())}:${two(parsed.getUTCSeconds())}`;
}

/**
 * One queue row: who, where, what it is doing, and what the service actually said.
 *
 * A state the service named but Kepler does not recognise arrives as `running` with the service's
 * own word in `note`. Printing `note` is what keeps that honest; mapping it would invent a state.
 */
export function queueLine(row: QueueRow): string {
  const parts = [row.attemptId, serviceWord(row), row.state];
  if (row.note !== null && row.note.trim() !== '') parts.push(row.note);
  parts.push(`${row.lines} ${row.lines === 1 ? 'line' : 'lines'}`);
  return parts.join(' \u00b7 ');
}
