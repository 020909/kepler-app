// @vitest-environment node
/**
 * The queue: one list for everything in flight, local and remote.
 *
 * The property that matters is that a remote row says *when it was last seen* and a local row says
 * nothing rather than a fabricated time, and that a remote attempt whose view has been forgotten
 * still appears — a job on somebody's GPU is not gone because this process forgot about it.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { queue, serviceOf } from '../src/main/queue/index.ts';
import { fitAttemptId, type FitRequest } from '../src/main/fit/index.ts';
import type { RemoteView } from '../src/shared/remote.ts';

let workspace: string;
let book: AttemptBook;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-queue-'));
  book = new AttemptBook({ file: path.join(workspace, 'attempts.db') });
});

afterEach(async () => {
  book.close();
  await rm(workspace, { recursive: true, force: true });
});

const plan = (id: string) => ({ attemptId: id, argv: ['/usr/bin/false'], cwd: workspace, configFile: path.join(workspace, 'fit.json') });

const view = (attemptId: string, state: RemoteView['state']): RemoteView => ({
  attemptId,
  service: 'kaggle',
  foreignId: 'somebody/kepler-fit',
  state,
  lastSeenAt: '2026-11-25T19:00:00.000Z',
  polls: 3,
  unchanged: 0,
  note: null,
});

describe('the queue', () => {
  it('lists a local attempt and a remote one together, and only the remote one has a sighting', () => {
    book.plan(plan('local-run'));
    book.plan(plan('fit-run'));
    book.observed('fit-run', 'running', 'Kaggle says running');
    const rows = queue(book, new Map([['fit-run', view('fit-run', 'running')]]));
    expect(rows).toHaveLength(2);
    const local = rows.find((row) => row.attemptId === 'local-run')!;
    const remote = rows.find((row) => row.attemptId === 'fit-run')!;
    expect(local.service).toBe('local');
    expect(local.lastSeenAt).toBeNull();
    expect(remote.service).toBe('kaggle');
    expect(remote.lastSeenAt).toBe('2026-11-25T19:00:00.000Z');
    expect(remote.state).toBe('running');
  });

  it('still lists a remote attempt whose view this process has forgotten', () => {
    book.plan(plan('fit-forgotten'));
    book.observed('fit-forgotten', 'running', 'last anyone knew');
    const rows = queue(book, new Map());
    expect(rows.map((row) => row.attemptId)).toEqual(['fit-forgotten']);
    expect(rows[0]?.lastSeenAt).toBeNull();
    expect(rows[0]?.note).toBe('last anyone knew');
  });
});

describe('a fit', () => {
  it('is named before anything is sent, from the kernel it targets', () => {
    const request: FitRequest = { takes: '/takes', episodes: 6, epochs: 120, slug: 'somebody/kepler-fit', gpu: true };
    expect(fitAttemptId(request, 'abc123')).toBe('fit-kepler-fit-abc123');
  });
});

describe('the service a row names', () => {
  it('reads the backend from the command line when the process has no sighting of its own', () => {
    /**
     * A cold process holds no views, and the row it renders must still say `kaggle`: the plan the
     * remote launcher wrote is `kaggle:submit`, and calling a GPU job `local` is a lie a person would
     * act on.
     */
    const record = book.plan({ attemptId: 'cold-remote', argv: ['kaggle:submit', '--out', '/tmp/out'], cwd: workspace, configFile: path.join(workspace, 'fit.json') });
    expect(serviceOf(book.read(record.id) as never, new Map())).toBe('kaggle');
    const local = book.plan({ attemptId: 'cold-local', argv: ['/usr/bin/false'], cwd: workspace, configFile: path.join(workspace, 'fit.json') });
    expect(serviceOf(book.read(local.id) as never, new Map())).toBe('local');
  });
});
