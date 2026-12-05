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
import { KaggleDriver, takeFiles, kernelSource, titleFor } from '../src/main/remote/kaggle.ts';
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

  it('writes the checkpoint a fit produced, not only the takes', async () => {
    /**
     * The launcher filtered on the episode pattern a second time, so a fit's checkpoint was collected
     * and then dropped on the floor at the write — the folder had ten takes and no file to measure.
     */
    const driver = new StubDriver({
      runsFor: 1,
      files: [
        { name: 'episode-0000.json', text: take(0) },
        { name: 'checkpoint.json', text: '{"kind":"kepler-checkpoint"}' },
        { name: 'notes.txt', text: 'somebody else\'s log' },
      ],
    });
    const launcher = launcherFor(driver);
    const out = remoteFolder(workspace, 'job-fit');
    await launcher.submit('job-fit', job, out, path.join(workspace, 'job.json'));
    await launcher.poll('job-fit');
    await launcher.poll('job-fit');

    const names = (await readdir(out)).sort();
    expect(names).toContain('checkpoint.json');
    expect(names).toContain('episode-0000.json');
    expect(names).not.toContain('notes.txt');
    expect(await readFile(path.join(out, 'checkpoint.json'), 'utf8')).toContain('kepler-checkpoint');
  });

  it('calls twenty identical answers a stall rather than progress', async () => {
    const launcher = launcherFor(new StubDriver({ runsFor: 40 }));
    const out = remoteFolder(workspace, 'job-stall');
    await launcher.submit('job-stall', job, out, path.join(workspace, 'job.json'));
    let record = await launcher.poll('job-stall');
    for (let poll = 0; poll < 25 && record.state !== 'unknown'; poll += 1) {
      record = await launcher.poll('job-stall');
    }
    expect(record.state).toBe('unknown');
    expect(record.note).toContain('treats as a stall');
    expect(launcher.view('job-stall').unchanged).toBeGreaterThanOrEqual(20);
  });

  it('does not call a silent service\'s long run a stall (K31: Kaggle shows no log while running)', async () => {
    const driver = Object.assign(new StubDriver({ runsFor: 40 }), { silentWhileRunning: true });
    const launcher = launcherFor(driver);
    const out = remoteFolder(workspace, 'job-silent');
    await launcher.submit('job-silent', job, out, path.join(workspace, 'job.json'));
    let record = await launcher.poll('job-silent');
    for (let poll = 0; poll < 30; poll += 1) record = await launcher.poll('job-silent');
    expect(record.state).toBe('running');
    expect(launcher.view('job-silent').unchanged).toBeGreaterThanOrEqual(20);
  });

  it('waits out a queued job instead of calling the queue a stall', async () => {
    /** Twenty-five polls of `queued` then a completion: a free-tier GPU queue, which is not a stall. */
    const launcher = launcherFor(new StubDriver({ queuedFor: 25, runsFor: 1 }));
    const out = remoteFolder(workspace, 'job-queue');
    await launcher.submit('job-queue', job, out, path.join(workspace, 'job.json'));
    let record = await launcher.poll('job-queue');
    for (let poll = 0; poll < 24; poll += 1) record = await launcher.poll('job-queue');
    expect(record.state).not.toBe('unknown');
    expect(record.state).toBe('starting');
    expect(launcher.view('job-queue').unchanged).toBeGreaterThanOrEqual(20);
    expect((await launcher.poll('job-queue')).state).toBe('running');
    expect((await launcher.poll('job-queue')).state).toBe('exited');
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

  it('collects the checkpoint a fit wrote as well as its takes', async () => {
    /**
     * A fit's whole purpose is that file. Dropping it meant a fit came back `exited` with nothing to
     * measure, which is how the first live fit ended.
     */
    const files = await takeFiles(
      {
        files: [
          { fileName: 'episode-0000.json', url: 'https://example.test/out/episode-0000.json' },
          { fileName: 'checkpoint.json', url: 'https://example.test/out/checkpoint.json' },
          { fileName: 'run.log', url: 'https://example.test/out/run.log' },
        ],
      },
      SECRET,
      async () => '{"kind":"kepler-checkpoint"}',
    );
    expect(files.map((file) => file.name)).toEqual(['episode-0000.json', 'checkpoint.json']);
  });

  it('keeps only take names, and downloads each one by its url', async () => {
    const asked: string[] = [];
    const files = await takeFiles(
      {
        files: [
          { url: 'https://example.test/takes/episode-0000.json' },
          { url: 'https://example.test/takes/notes.txt' },
          { url: 'https://example.test/takes/episode-0001.json' },
        ],
      },
      SECRET,
      async (url) => {
        asked.push(url);
        return `{"episode":0,"key":"${SECRET}"}`;
      },
    );
    expect(files.map((file) => file.name)).toEqual(['episode-0000.json', 'episode-0001.json']);
    expect(asked).toHaveLength(2);
    expect(files[0]?.text).not.toContain(SECRET);
  });

  it('takes a file whose body names it, when the url carries no name', async () => {
    const files = await takeFiles(
      { files: [{ name: 'episode-0003.json', content: '{"episode":3}' }, { name: '../../escape.json', content: '{}' }] },
      SECRET,
      async () => null,
    );
    expect(files.map((file) => file.name)).toEqual(['episode-0003.json']);
  });
});

describe('the hosts a remote job talks to', () => {
  it('is Kaggle and its output bucket, and nothing else', async () => {
    const seen: string[] = [];
    const answer = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    const driver = new KaggleDriver({
      slug: 'somebody/kepler-test',
      runner: 'print(1)',
      credential: async () => ({ username: 'somebody', key: SECRET }),
      fetch: (async (url: string | URL | Request) => {
        const target = String(url);
        seen.push(target);
        if (target.includes('/kernels/push')) return answer({ hasError: false, ref: 'somebody/kepler-test' });
        if (target.includes('/kernels/status')) return answer({ status: 'complete' });
        if (target.includes('/kernels/output')) return answer({ files: [{ url: 'https://www.kaggleusercontent.com/x/episode-0000.json' }] });
        return answer({});
      }) as unknown as typeof fetch,
    });
    await driver.submit(job, '/tmp/out');
    await driver.poll('somebody/kepler-test');
    const hosts = [...new Set(seen.map((one) => new URL(one).host))].sort();
    expect(hosts).toEqual(['www.kaggle.com', 'www.kaggleusercontent.com']);
  });

  it('polls the kernel the service named, not the one that was asked for', async () => {
    /** The live run: a title Kaggle rewrites is a slug Kaggle rewrites with it. */
    const asked: string[] = [];
    const driver = new KaggleDriver({
      slug: 'alymaknojiya/kepler-fit-live',
      runner: 'print(1)',
      credential: async () => ({ username: 'alymaknojiya', key: SECRET }),
      fetch: (async (url: string | URL | Request) => {
        asked.push(String(url));
        const answer = (body: unknown) =>
          new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
        if (String(url).includes('/kernels/push')) return answer({ hasError: false, ref: '/code/alymaknojiya/kepler-fit-10-episodes' });
        if (String(url).includes('/kernels/status')) return answer({ status: 'complete' });
        return answer({ files: [] });
      }) as unknown as typeof fetch,
    });
    const submitted = await driver.submit(job, '/tmp/out');
    expect(submitted.foreignId).toBe('alymaknojiya/kepler-fit-10-episodes');
    expect(submitted.report.note).toContain('which Kaggle named');
    await driver.poll(submitted.foreignId);
    expect(asked.filter((url) => url.includes('/kernels/status')).every((url) => url.includes('kepler-fit-10-episodes'))).toBe(true);
  });

  it('keeps the title a humanisation of the slug, which is what keeps the two aligned', () => {
    expect(titleFor('alymaknojiya/kepler-fit-live')).toBe('Kepler fit live');
    expect(titleFor('somebody/kepler-fit-wire-test')).toBe('Kepler fit wire test');
    expect(titleFor('kepler-rollout')).toBe('Kepler rollout');
  });

  it('treats a 200 with hasError as a refusal, because that is what the wire does', async () => {
    const driver = new KaggleDriver({
      slug: 'somebody/kepler-test',
      runner: 'print(1)',
      credential: async () => ({ username: 'somebody', key: SECRET }),
      fetch: (async () =>
        new Response(JSON.stringify({ hasError: true, error: 'New kernels must have a title specified' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })) as unknown as typeof fetch,
    });
    await expect(driver.submit(job, '/tmp/out')).rejects.toThrow('Kaggle refused the push');
  });
});
