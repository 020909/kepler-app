/**
 * Everything in flight, in one list.
 *
 * A person running jobs on somebody else's machine needs one answer to "what is happening": every
 * attempt the book holds, local or remote, with its state, how much it has said, and — for a remote
 * job — **when it was last seen**, because a queued job nobody has heard from is a different fact
 * from one that answered a moment ago.
 *
 * The queue is a read. It never starts, stops or retries anything: a list that could act is a list
 * that surprises somebody.
 */
import type { AttemptState, TakeOutcome } from '../../shared/attempt.ts';
import type { RemoteView } from '../../shared/remote.ts';
import type { AttemptBook } from '../attempts/index.ts';

export interface QueueRow {
  readonly attemptId: string;
  readonly state: AttemptState;
  /** `local` for a process this application started, or the service's name. */
  readonly service: string;
  readonly lines: number;
  /** When a remote job last answered, in ISO 8601. Null for a local run, which answers by existing. */
  readonly lastSeenAt: string | null;
  readonly take: TakeOutcome | null;
  readonly note: string | null;
  readonly recordedAt: string;
}

/**
 * The rows, newest first, with each remote job's last sighting folded in.
 *
 * A remote attempt whose view has been forgotten still appears: its state in the book is the last
 * thing this application knew, and dropping it from the list would hide a job that may still be
 * running on somebody's GPU.
 */
export function queue(book: AttemptBook, remote: ReadonlyMap<string, RemoteView>, limit = 50): QueueRow[] {
  return book.list(limit).map((record) => {
    const view = remote.get(record.id);
    return {
      attemptId: record.id,
      state: record.state,
      service: view?.service ?? 'local',
      lines: record.lines,
      lastSeenAt: view?.lastSeenAt ?? null,
      take: record.take,
      note: record.note,
      recordedAt: record.recordedAt,
    };
  });
}
