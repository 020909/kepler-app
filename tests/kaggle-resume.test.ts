// @vitest-environment node
/**
 * The whole remote path against a stub Kaggle API: submit, poll, collect, and a connection that dies
 * halfway through a checkpoint's three files.
 *
 * This is the test the real service cannot give tonight. The weekly quota is exhausted until
 * 5 December, so a fit cannot be run to prove a resume, and resume is the one behaviour a remote
 * backend exists for. What is proven here is the state machine and the collector against the wire
 * shapes the live API actually answered — `push` returning `ref`, `status` taking `userName` and
 * `kernelSlug`, `output` listing `fileName` and a signed `url` — with the one thing a stub can do and
 * a live service cannot be asked to: drop on the first file, deterministically.
 *
 * What this does not prove is written into `docs/training.md`: a resume on a live job, and a resume
 * after the service forgot a kernel. Both stay blocked by the quota.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { RemoteLauncher, remoteFolder } from '../src/main/remote/index.ts';
import { KaggleDriver } from '../src/main/remote/kaggle.ts';
import { digestOf } from '../src/shared/artefact.ts';
import type { RemoteJob } from '../src/shared/remote.ts';

const SECRET = 'kg-secret-for-the-stub-0123456789';
const ENDPOINT = 'https://stub.kaggle/api/v1';

const encoder = new TextEncoder();
const WEIGHTS = encoder.encode('{"kind":"kepler-checkpoint","hidden":64}');
const STATS = encoder.encode('{"kind":"kepler-norm-stats","version":1}');
const CONFIG = encoder.encode('{"policy":"act"}');
/**
 * The file the driver waits for before it believes a fit finished: a status of `complete` with no
 * checkpoint is a job the service has not finished writing out, which is a real thing the first live
 * fit did.
 */
const CHECKPOINT: StubFile = { name: 'checkpoint.json', bytes: encoder.encode('{"kind":"kepler-checkpoint"}') };

const sha = (bytes: Uint8Array): string => digestOf('sha256', createHash('sha256').update(bytes).digest('hex'));

interface StubFile {
  readonly name: string;
  readonly bytes: Uint8Array;
}

/**
 * A service shaped like the one that answered, with a switch for pulling the cable.
 *
 * `cable` is how many files a session hands over before it stops answering: the fetch **rejects**
 * rather than returning an error page, because that is what a laptop losing its network does, and a
 * driver that only handled status codes would read it as an empty file.
 */
class StubKaggle {
  readonly calls: string[] = [];
  polls = 0;
  pushBody: Record<string, unknown> | null = null;
  cable = Number.POSITIVE_INFINITY;
  /** The service stops answering at all, which is a job nobody can see rather than a job that failed. */
  broken = false;
  private served = 0;

  constructor(private readonly files: readonly StubFile[]) {}

  get fetchCount(): number {
    return this.served;
  }

  readonly fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    if (this.broken) throw new Error('ECONNRESET: the service could not be reached');
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    this.calls.push(url);
    if (url.startsWith('https://files.stub/')) return this.file(url.replace('https://files.stub/', ''), init);
    const route = url.slice(ENDPOINT.length).split('?')[0] ?? '';
    if (route === '/kernels/push') {
      this.pushBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return json(200, { ref: '/code/keplerdemo/kepler-fit-live' });
    }
    if (route === '/kernels/status') {
      this.polls += 1;
      return json(200, { status: this.polls >= 2 ? 'complete' : 'running' });
    }
    if (route === '/kernels/output') {
      return json(200, { files: this.files.map((file) => ({ fileName: file.name, url: `https://files.stub/${file.name}` })) });
    }
    return json(404, { message: `no route for ${route}` });
  };

  private async file(name: string, init?: RequestInit): Promise<Response> {
    const found = this.files.find((file) => file.name === name);
    if (found === undefined) return json(404, { message: 'no such file' });
    if (this.served >= this.cable) throw new Error('network is gone: fetch failed (ECONNRESET)');
    const authorized = new Headers(init?.headers).get('authorization');
    if (authorized !== `Bearer ${SECRET}`) throw new Error('the signed URL was fetched without the credential');
    this.served += 1;
    return new Response(found.bytes, { status: 200, headers: { 'content-type': 'application/octet-stream' } });
  }
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** The declaration a fit's job writes, so the collector has something to verify against. */
function manifestFile(files: readonly StubFile[]): StubFile {
  return {
    name: 'artefact.json',
    bytes: encoder.encode(
      JSON.stringify({
        version: 1,
        run: 'fit-live',
        layout: 'lerobot-checkpoint',
        entries: files.map((file) => ({ path: file.name, bytes: file.bytes.length, digest: sha(file.bytes) })),
      }),
    ),
  };
}

let workspace: string;
let book: AttemptBook;

const job: RemoteJob = { env: 'gym_pusht/PushT-v0', episodes: 2, seed: 1000, policy: 'expert', params: { epochs: 400 }, gpu: true };

beforeEach(() => {
  workspace = mkdtempSync(path.join(tmpdir(), 'kepler-kaggle-resume-'));
  book = new AttemptBook({ file: path.join(workspace, 'attempts.db') });
});

afterEach(() => {
  book.close();
  rmSync(workspace, { recursive: true, force: true });
});

const driverFor = (stub: StubKaggle): KaggleDriver =>
  new KaggleDriver({
    slug: 'keplerdemo/kepler-fit-live',
    runner: 'print("rollout")',
    trainer: 'print("train")',
    credential: async () => ({ username: 'keplerdemo', key: SECRET }),
    fetch: stub.fetch,
    endpoint: ENDPOINT,
    gpu: true,
  });

describe('K10.15 the whole remote path against a stub service', () => {
  it('pushes the code, polls, and collects the artefact the job declared', async () => {
    const declared: StubFile[] = [
      { name: 'model.safetensors', bytes: WEIGHTS },
      { name: 'norm_stats.json', bytes: STATS },
      { name: 'config.json', bytes: CONFIG },
    ];
    const stub = new StubKaggle([manifestFile(declared), ...declared, CHECKPOINT]);
    const launcher = new RemoteLauncher({ book, driver: driverFor(stub), secrets: [SECRET] });
    const out = remoteFolder(workspace, 'fit-live-a');

    await launcher.submit('fit-live-a', job, out, path.join(workspace, 'fit.json'));
    /** The push carries the code the kernel will check and the card it asked for. */
    expect(stub.pushBody?.['text']).toContain('CODE_REVISION');
    expect(stub.pushBody?.['text']).toContain('--code-revision');
    expect(stub.pushBody?.['enableGpu']).toBe(true);
    expect(stub.pushBody?.['machineShape']).toBe('NvidiaTeslaT4');

    expect((await launcher.poll('fit-live-a')).state).toBe('running');
    const ended = await launcher.poll('fit-live-a');
    expect(ended.state).toBe('exited');

    const view = launcher.view('fit-live-a');
    expect(view.artefact?.state).toBe('complete');
    expect(view.artefact?.entries).toHaveLength(3);
    expect(view.note ?? '').not.toContain(SECRET);
    expect(existsSync(path.join(out, 'model.safetensors'))).toBe(true);
    /** The cost line is beside the run, and it is zero dollars rather than nothing. */
    const cost = JSON.parse(readFileSync(path.join(out, 'cost.json'), 'utf8')) as { dollars: number; gpuHours: number };
    expect(cost.dollars).toBe(0);
  });

  it('keeps the takes that arrived when the connection drops, and completes on resume', async () => {
    const declared: StubFile[] = [
      { name: 'model.safetensors', bytes: WEIGHTS },
      { name: 'norm_stats.json', bytes: STATS },
      { name: 'config.json', bytes: CONFIG },
    ];
    /**
     * The order the listing names them in is the order they are fetched, and a real output listing
     * names whatever the job wrote first. So the take and the declaration arrive, then the cable is
     * pulled with two of the three declared files still on the service.
     */
    const stub = new StubKaggle([CHECKPOINT, manifestFile(declared), ...declared]);
    stub.cable = 3;
    const launcher = new RemoteLauncher({ book, driver: driverFor(stub), secrets: [SECRET] });
    const out = remoteFolder(workspace, 'fit-live-b');

    await launcher.submit('fit-live-b', job, out, path.join(workspace, 'fit.json'));
    expect((await launcher.poll('fit-live-b')).state).toBe('running');
    const ended = await launcher.poll('fit-live-b');
    expect(ended.state).toBe('exited');

    const dropped = launcher.view('fit-live-b');
    expect(dropped.artefact?.state).toBe('partial');
    expect(dropped.artefact?.entries.filter((entry) => entry.present).length).toBeGreaterThan(0);
    expect(dropped.artefact?.entries.filter((entry) => entry.present).length).toBeLessThan(3);
    expect(dropped.note ?? '').toContain('partial');
    /** What did arrive is on disk and verified, and the take the fit wrote is there too. */
    expect(readFileSync(path.join(out, 'norm_stats.json'))).toEqual(Buffer.from(STATS));
    expect(existsSync(path.join(out, 'checkpoint.json'))).toBe(true);
    expect(existsSync(path.join(out, 'model.safetensors'))).toBe(false);

    /**
     * The session comes back. Asking again fetches only what is missing — the two files that were
     * already verified are not fetched a second time, which is the difference between a resume and a
     * restart.
     */
    const before = stub.fetchCount;
    stub.cable = Number.POSITIVE_INFINITY;
    const resumed = await launcher.collect('fit-live-b');
    expect(resumed.state).toBe('exited');
    expect(launcher.view('fit-live-b').artefact?.state).toBe('complete');
    expect(stub.fetchCount - before).toBe(2);
    expect(readFileSync(path.join(out, 'model.safetensors'))).toEqual(Buffer.from(WEIGHTS));

    /** A third ask fetches nothing at all: everything on disk already verifies against the manifest. */
    const settled = stub.fetchCount;
    await launcher.collect('fit-live-b');
    expect(stub.fetchCount).toBe(settled);
  });

  it('retries a declaration that a dropped connection stopped it reading, rather than losing the job', async () => {
    const declared: StubFile[] = [{ name: 'model.safetensors', bytes: WEIGHTS }];
    const stub = new StubKaggle([CHECKPOINT, manifestFile(declared), ...declared]);
    /** The take arrives and everything after it fails: the job is finished and cannot be collected. */
    stub.cable = 1;
    const launcher = new RemoteLauncher({ book, driver: driverFor(stub), secrets: [SECRET] });
    const out = remoteFolder(workspace, 'fit-live-g');
    await launcher.submit('fit-live-g', job, out, path.join(workspace, 'fit.json'));
    await launcher.poll('fit-live-g');
    const record = await launcher.poll('fit-live-g');

    /** Not `lost`: the job finished, and one unreadable file is not a job nobody can see. */
    expect(record.state).toBe('running');
    const view = launcher.view('fit-live-g');
    expect(view.state).toBe('running');
    expect(view.note ?? '').toContain('could not be downloaded');
    expect(existsSync(path.join(out, 'checkpoint.json'))).toBe(true);

    stub.cable = Number.POSITIVE_INFINITY;
    const resumed = await launcher.poll('fit-live-g');
    expect(resumed.state).toBe('exited');
    expect(launcher.view('fit-live-g').artefact?.state).toBe('complete');
  });

  it('refuses a byte the job declared and did not send', async () => {
    /** One byte different and the same length, so the refusal is about the content rather than the size. */
    const tampered = encoder.encode('{"kind":"kepler-checkpoint","hidden":65}');
    const stub = new StubKaggle([manifestFile([{ name: 'model.safetensors', bytes: WEIGHTS }]), { name: 'model.safetensors', bytes: tampered }, CHECKPOINT]);
    const launcher = new RemoteLauncher({ book, driver: driverFor(stub), secrets: [SECRET] });
    const out = remoteFolder(workspace, 'fit-live-d');
    await launcher.submit('fit-live-d', job, out, path.join(workspace, 'fit.json'));
    await launcher.poll('fit-live-d');
    await launcher.poll('fit-live-d');

    const collected = launcher.view('fit-live-d').artefact;
    expect(collected?.state).toBe('partial');
    expect(collected?.refusals[0]?.kind).toBe('digest');
    expect(collected?.refusals[0]?.sentence).toContain('not the file the manifest declared');
    expect(existsSync(path.join(out, 'model.safetensors'))).toBe(false);
  });

  it('records a service that stops answering as lost, with the time it was last seen', async () => {
    const stub = new StubKaggle([CHECKPOINT]);
    const launcher = new RemoteLauncher({ book, driver: driverFor(stub), secrets: [SECRET] });
    const out = remoteFolder(workspace, 'fit-live-e');
    await launcher.submit('fit-live-e', job, out, path.join(workspace, 'fit.json'));

    stub.broken = true;
    const record = await launcher.poll('fit-live-e');
    expect(record.state).toBe('unknown');
    const view = launcher.view('fit-live-e');
    expect(view.state).toBe('lost');
    expect(view.note ?? '').toContain('could not be asked');
    expect(view.lastSeenAt).not.toBe('');
  });
});
