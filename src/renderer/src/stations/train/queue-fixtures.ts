/**
 * What a capture shows in the queue, and why it is a fixture rather than an invention.
 *
 * A hidden window has no Kaggle job to look at, so a render of this panel would otherwise be an
 * empty box that proves nothing. The fixture is reachable only when the hash names it, exactly
 * like the launch and takes fixtures beside it, and every field here is one the real reader
 * produces: a local row with no last-seen time, a remote row with one, and a state the service
 * named itself with its word kept in the note.
 */
import type { QueueRow } from '../../../../main/queue/index.ts';

const ROWS: readonly QueueRow[] = [
  {
    attemptId: 'fit-pusht-fit-m9x4',
    state: 'running',
    service: 'kaggle',
    lines: 12,
    lastSeenAt: '2026-11-25T14:02:11.000Z',
    take: null,
    note: 'kaggle says: Running',
    recordedAt: '2026-11-25T14:01:40.000Z',
  },
  {
    attemptId: 'fit-pusht-act-m8w1',
    state: 'starting',
    service: 'kaggle',
    lines: 0,
    lastSeenAt: '2026-11-25T14:01:02.000Z',
    take: null,
    note: null,
    recordedAt: '2026-11-25T14:01:02.000Z',
  },
  {
    attemptId: '413',
    state: 'exited',
    service: 'local',
    lines: 34,
    lastSeenAt: null,
    take: { episode: 3, success: true, reward: 1, ms: 1040 },
    note: null,
    recordedAt: '2026-11-25T13:58:11.000Z',
  },
];

export const QUEUE_FIXTURES = {
  /** A queue with a service run, a submission nobody has heard from yet, and a local run. */
  listed: ROWS,
  /** A machine with nothing in flight: a real state, and not an error. */
  empty: [] as readonly QueueRow[],
};

/** `queue=listed` or `queue=empty`, or null when the hash says nothing about this panel. */
export function queueFromHash(hash: string): readonly QueueRow[] | null {
  const spec = new URLSearchParams(hash.replace(/^#/, '')).get('queue');
  if (spec === 'listed') return QUEUE_FIXTURES.listed;
  if (spec === 'empty') return QUEUE_FIXTURES.empty;
  return null;
}
