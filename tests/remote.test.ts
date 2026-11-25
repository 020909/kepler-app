// @vitest-environment node
/**
 * The remote launcher against a stub service: the state machine, the takes, and the credential.
 *
 * The stub is not a convenience. A real submission waits on a token, and a launcher that only
 * works once one arrives is a launcher nothing has tested — so everything here runs with no
 * network and no credential, and the one thing that does touch the credential is the rule that
 * a secret never reaches anything a run writes.
 */
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { RemoteLauncher, remoteFolder } from '../src/main/remote/index.ts';
import { StubDriver } from '../src/main/remote/stub.ts';
import { takeFiles, kernelSource } from '../src/main/remote/kaggle.ts';
import { redact, type RemoteJob } from '../src/shared/remote.ts';
import { readTakes } from '../src/main/rollout/index.ts';

const SECRET = 'kg-secret-0123456789';

let workspace: string;
let book: AttemptBook;

const job: RemoteJob = { env: 'gym_pusht/PushT-v0', episodes: 2, seed: 1000, policy: 'expert', params: { contact: 65 } };

const take = (episode: number): string =>
  JSON.stringify({
    episode,
    seed: 1000 + episode,
    env: 'gym_pusht/PushT-v0',
    policy: 'expert',
    params: { contact: 65 },
    success: false,
    coverage: 0.2,
    bestCoverage: 0.3,
    steps: 300,
    reward: 0.2,
    states: [],
    actions: [],
  });

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-remote-'));
  book = new AttemptBook({ file: path.join(workspace, 'attempts.db') });
});

afterEach(async () => {
  book.close();
  await rm(workspace, { recursive: true, force: true });
});

const launcherFor = (driver: StubDriver): RemoteLauncher =>
  new RemoteLauncher({ book, driver, secrets: [SECRET] });

describe('a job that is not a process', () => {
  it('records the attempt before it asks, and queues honestly', async () => {
    const launcher = launcherFor(new StubDriver({ runsFor: 1 }));
    const out = remoteFolder(workspace, 'job-a');
    const record = await launcher.submit('job-a', job, out, path.join(workspace, 'job.json'));
    expect(record.state).toBe('starting');
    expect(launcher.view('job-a').state).toBe('queued');
    expect(record.plan.argv).toContain('--out');
  });

  it('walks queued to running to exited, and leaves the takes on disk', async () => {
    const driver = new StubDriver({
      runsFor: 1,
      files: [
        { name: 'episode-0000.json', text: take(0) },
        { name: 'episode-0001.json', text: take(1) },
      ],
    });
    const launcher = launcherFor(driver);
    const out = remoteFolder(workspace, 'job-b');
    await launcher.submit('job-b', job, out, path.join(workspace, 'job.json'));

    const running = await launcher.poll('job-b');
    expect(running.state).toBe('running');
    const ended = await launcher.poll('job-b');
    expect(ended.state).toBe('exited');
    expect(ended.exitCode).toBe(0);

    const takes = await readTakes(out);
    expect(takes.map((entry) => entry.episode)).toEqual([0, 1]);
    expect(launcher.view('job-b').polls).toBe(3);
  });

  it('turns a job nobody can see any more into unknown, not into progress', async () => {
    const launcher = launcherFor(new StubDriver({ lose: true, runsFor: 5 }));
    const out = remoteFolder(workspace, 'job-c');
    await launcher.submit('job-c', job, out, path.join(workspace, 'job.json'));
    expect((await launcher.poll('job-c')).state).toBe('running');
    const lost = await launcher.poll('job-c');
    expect(lost.state).toBe('unknown');
    expect(lost.note).toContain('stopped answering');
    expect(launcher.view('job-c').state).toBe('lost');
  });

  it('refuses a second attempt under an identity that exists', async () => {
    const launcher = launcherFor(new StubDriver());
    const out = remoteFolder(workspace, 'job-d');
    await launcher.submit('job-d', job, out, path.join(workspace, 'job.json'));
    await expect(launcher.submit('job-d', job, out, path.join(workspace, 'job.json'))).rejects.toThrow('already an attempt');
  });

  it('ignores a file that is not a take rather than writing it', async () => {
    const driver = new StubDriver({
      runsFor: 0,
      files: [
        { name: 'episode-0000.json', text: take(0) },
        { name: '../../escape.json', text: '{"episode":9}' },
      ],
    });
    const launcher = launcherFor(driver);
    const out = remoteFolder(workspace, 'job-e');
    await launcher.submit('job-e', job, out, path.join(workspace, 'job.json'));
    await launcher.poll('job-e');
    const names = await readdir(out);
    expect(names).toContain('episode-0000.json');
    expect(names.some((name) => name.includes('escape'))).toBe(false);
  });
});

describe('the credential', () => {
  it('never reaches anything a run writes', async () => {
    const driver = new StubDriver({
      runsFor: 0,
      files: [{ name: 'episode-0000.json', text: take(0).replace('"policy":"expert"', `"policy":"expert","leak":"${SECRET}"`) }],
    });
    const launcher = launcherFor(driver);
    const out = remoteFolder(workspace, 'job-f');
    await launcher.submit('job-f', job, out, path.join(workspace, 'job.json'));
    await launcher.poll('job-f');

    /** Everything the run wrote: every take, the job description, and the record's own notes. */
    const written: string[] = [];
    for (const entry of await readdir(out)) written.push(await readFile(path.join(out, entry), 'utf8'));
    written.push(JSON.stringify(book.list()));
    expect(written.join('\n')).not.toContain(SECRET);
    expect(written.join('\n')).toContain('[redacted]');
  });

  it('redacts a service error without echoing a partial key', () => {
    const message = `submission failed for user with key ${SECRET}: 403`;
    const clean = redact(message, [SECRET]);
    expect(clean).not.toContain(SECRET);
    expect(clean).toContain('[redacted]');
    expect(redact('short', ['abc'])).toBe('short');
  });

  it('sends the job as kernel source rather than as an argument', () => {
    const source = kernelSource(job);
    expect(source).toContain('--episodes');
    expect(source).toContain('2');
    expect(source).not.toContain('kaggle');
  });

  it('keeps only take names out of whatever the service answered', () => {
    const files = takeFiles(
      [
        { name: 'episode-0000.json', content: `{"episode":0,"key":"${SECRET}"}` },
        { name: 'notes.txt', content: 'ignored' },
        { name: '../episode-0001.json', content: '{"episode":1}' },
      ],
      SECRET,
    );
    expect(files.map((file) => file.name)).toEqual(['episode-0000.json']);
    expect(files[0]?.text).not.toContain(SECRET);
  });
});
