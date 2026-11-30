// @vitest-environment node
/**
 * An artefact is one thing, and the proof is a stub service that behaves like a dying one.
 *
 * Three of these assertions are the reason the module exists, and each is a way a real run fails:
 *
 * - A file that arrives corrupted is **refused by name** and does not appear under its declared
 *   name, because a checkpoint half of whose weights are wrong is worse than no checkpoint.
 * - A collection that died after two of three files **resumes**, and the second pass fetches only
 *   the one that is missing. The counter on the stub is the proof: a restart would fetch three.
 * - What lands on disk is the layout a policy loader reads, and the loader **opens it** — the
 *   parameter count comes from the safetensors header without loading the weights, which is the same
 *   read the checkpoint shelf does.
 */
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { RemoteLauncher, remoteFolder } from '../src/main/remote/index.ts';
import { StubDriver } from '../src/main/remote/stub.ts';
import { collectArtefact, digestBytes } from '../src/main/remote/collect.ts';
import { openCheckpoint } from '../src/main/remote/checkpoint.ts';
import {
  ARTEFACT_RECORD,
  artefactSentence,
  lerobotManifest,
  parseArtefactManifest,
  readCollectedRecord,
  type ArtefactEntry,
  type ArtefactManifest,
} from '../src/shared/artefact.ts';
import type { RemoteJob } from '../src/shared/remote.ts';

const job: RemoteJob = { env: 'gym_pusht/PushT-v0', episodes: 2, seed: 1000, policy: 'expert', gpu: true, params: { epochs: 5 } };

const STEP = 50_000;

/**
 * A safetensors file: eight bytes of header length, that many bytes of JSON, then the weights.
 *
 * The header is the whole of what the loader reads, so a file with a header and its data is a real
 * safetensors as far as this build is concerned — the parameter count is the product of the shapes.
 */
function safetensors(): Uint8Array {
  const header = JSON.stringify({ w: { dtype: 'F32', shape: [2, 3], data_offsets: [0, 24] } });
  const prefix = Buffer.alloc(8);
  prefix.writeBigUInt64LE(BigInt(header.length), 0);
  return new Uint8Array(Buffer.concat([prefix, Buffer.from(header, 'utf8'), Buffer.alloc(24)]));
}

const TRAIN_CONFIG = JSON.stringify({ policy_type: 'act', batch_size: 8, steps: STEP });
const POLICY_CONFIG = JSON.stringify({ type: 'act', chunk_size: 100, n_action_steps: 100 });

/** The three files a LeRobot checkpoint holds, with the digest of the exact bytes each will serve. */
async function declared(): Promise<{ manifest: ArtefactManifest; content: Record<string, string | Uint8Array> }> {
  const files: { name: string; bytes: Uint8Array | string; digest: string }[] = [
    { name: 'model.safetensors', bytes: safetensors(), digest: '' },
    { name: 'train_config.json', bytes: TRAIN_CONFIG, digest: '' },
    { name: 'config.json', bytes: POLICY_CONFIG, digest: '' },
  ];
  const content: Record<string, string | Uint8Array> = {};
  for (const file of files) {
    const bytes = typeof file.bytes === 'string' ? new TextEncoder().encode(file.bytes) : file.bytes;
    file.digest = await digestBytes(bytes, 'blake3');
    content[`checkpoint-${STEP}/${file.name}`] = file.bytes;
  }
  return {
    manifest: lerobotManifest('fit-pusht-act', STEP, files.map((file) => ({
      name: file.name,
      bytes: typeof file.bytes === 'string' ? new TextEncoder().encode(file.bytes).length : file.bytes.length,
      digest: file.digest,
    }))),
    content,
  };
}

let workspace: string;
let book: AttemptBook;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-artefact-'));
  book = new AttemptBook({ file: path.join(workspace, 'attempts.db') });
});

afterEach(async () => {
  book.close();
  await rm(workspace, { recursive: true, force: true });
});

const launcherFor = (driver: StubDriver): RemoteLauncher => new RemoteLauncher({ book, driver, secrets: [] });

/** Submit, then poll until the job is done. The stub runs for one poll before it completes. */
async function collect(launcher: RemoteLauncher, attemptId: string): Promise<string> {
  const out = remoteFolder(workspace, attemptId);
  await launcher.submit(attemptId, job, out, path.join(workspace, `${attemptId}.json`));
  await launcher.poll(attemptId);
  await launcher.poll(attemptId);
  return out;
}

describe('a declared artefact', () => {
  it('collects every declared file, verifies it, and writes the layout a policy loader reads', async () => {
    const { manifest, content } = await declared();
    const driver = new StubDriver({ runsFor: 1, artefact: { manifest, content } });
    const launcher = launcherFor(driver);
    const out = await collect(launcher, 'job-fit');

    const view = launcher.view('job-fit');
    expect(view.artefact?.state).toBe('complete');
    expect(view.artefact?.refusals).toEqual([]);
    expect(view.note).toContain('3 of 3 files verified');

    const checkpoint = path.join(out, `checkpoint-${STEP}`);
    expect((await readdir(checkpoint)).sort()).toEqual(['config.json', 'model.safetensors', 'train_config.json']);
    expect(await readFile(path.join(checkpoint, 'train_config.json'), 'utf8')).toBe(TRAIN_CONFIG);

    /** The record is written beside the files, so the folder states what it is without being scanned. */
    const record = readCollectedRecord(await readFile(path.join(out, ARTEFACT_RECORD), 'utf8'));
    expect(record?.state).toBe('complete');
    expect(record?.entries).toHaveLength(3);

    /** The loader opens it: the step, the parameter count from the header, and both configs. */
    const opened = await openCheckpoint(out);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.checkpoint.step).toBe(STEP);
    expect(opened.checkpoint.parameters).toBe(6);
    expect(opened.checkpoint.trainConfig).toMatchObject({ policy_type: 'act' });
    expect(opened.checkpoint.config).toMatchObject({ chunk_size: 100 });
  });

  it('refuses a corrupted file by name, keeps the files that did arrive, and will not open the result', async () => {
    const { manifest, content } = await declared();
    /**
     * The same length, one character different: a corrupted file rather than a truncated one, so the
     * refusal that fires is the digest and not the size. Both matter, and they are different sentences.
     */
    const corrupted = { ...content, [`checkpoint-${STEP}/train_config.json`]: TRAIN_CONFIG.replace('"act"', '"acx"') };
    const driver = new StubDriver({ runsFor: 1, artefact: { manifest, content: corrupted } });
    const launcher = launcherFor(driver);
    const out = await collect(launcher, 'job-corrupt');

    const artefact = launcher.view('job-corrupt').artefact;
    expect(artefact?.state).toBe('partial');
    expect(artefact?.refusals).toHaveLength(1);
    const refusal = artefact!.refusals[0]!;
    expect(refusal.kind).toBe('digest');
    expect(refusal.path).toBe(`checkpoint-${STEP}/train_config.json`);
    expect(refusal.sentence).toContain('is not the file the manifest declared');
    expect(refusal.sentence).toContain(manifest.entries[1]!.digest);

    /** The refused file never takes its declared name; the two that verified do. */
    const names = await readdir(path.join(out, `checkpoint-${STEP}`));
    expect(names.sort()).toEqual(['config.json', 'model.safetensors']);
    expect(await stat(path.join(out, `checkpoint-${STEP}`, 'train_config.json')).catch(() => null)).toBeNull();

    /** The record says partial, and the loader refuses half a checkpoint rather than opening it. */
    const record = readCollectedRecord(await readFile(path.join(out, ARTEFACT_RECORD), 'utf8'));
    expect(record?.state).toBe('partial');
    const opened = await openCheckpoint(out);
    expect(opened.ok).toBe(false);
    if (opened.ok) return;
    expect(opened.reason).toContain('cannot be opened');
    expect(opened.reason).toContain('train_config.json');

    /** And the attempt's own record carries the sentence, not only the folder. */
    expect(book.read('job-corrupt').note).toContain('train_config.json is not the file the manifest declared');
  });

  it('resumes after a drop instead of starting again, and fetches only what is missing', async () => {
    const { manifest, content } = await declared();
    const driver = new StubDriver({ runsFor: 1, artefact: { manifest, content, dropAfter: 2 } });
    const launcher = launcherFor(driver);
    const out = await collect(launcher, 'job-drop');

    const first = launcher.view('job-drop').artefact;
    expect(first?.state).toBe('partial');
    expect(first?.refusals.map((entry) => entry.path)).toEqual([`checkpoint-${STEP}/config.json`]);
    expect(driver.fetchCount).toBe(2);

    driver.revive();
    await launcher.collect('job-drop');

    const second = launcher.view('job-drop').artefact;
    expect(second?.state).toBe('complete');
    expect(second?.refusals).toEqual([]);
    /** Three served in total across both passes: the two that were already verified were not fetched again. */
    expect(driver.fetchCount).toBe(3);
    expect((await readdir(path.join(out, `checkpoint-${STEP}`))).sort()).toEqual(['config.json', 'model.safetensors', 'train_config.json']);
    expect((await openCheckpoint(out)).ok).toBe(true);
  });

  it('verifies a sha256 manifest as readily as a blake3 one', async () => {
    const weights = safetensors();
    const entry: ArtefactEntry = {
      path: 'checkpoint-7/model.safetensors',
      bytes: weights.length,
      digest: await digestBytes(weights, 'sha256'),
    };
    const out = path.join(workspace, 'sha-run');
    const collected = await collectArtefact({
      folder: out,
      manifest: { version: 1, run: 'run-7', layout: 'lerobot-checkpoint', entries: [entry] },
      read: async () => weights,
    });
    expect(collected.state).toBe('complete');
    expect((await stat(path.join(out, entry.path))).size).toBe(weights.length);
  });

  it('reports a file the job never offered as missing rather than collecting nothing', async () => {
    const { manifest, content } = await declared();
    const partial = { ...content };
    delete partial[`checkpoint-${STEP}/config.json`];
    const out = path.join(workspace, 'absent-run');
    const collected = await collectArtefact({ folder: out, manifest, read: async (entry) => {
      const value = partial[entry.path];
      return value === undefined ? null : typeof value === 'string' ? new TextEncoder().encode(value) : value;
    } });
    expect(collected.state).toBe('partial');
    expect(collected.refusals[0]!.kind).toBe('missing');
    expect(collected.refusals[0]!.sentence).toContain('was not offered by the job');
    expect(artefactSentence(collected)).toContain('2 of 3 files verified');
  });
});

describe('the manifest', () => {
  const manifest = (entries: unknown[]): string => JSON.stringify({ version: 1, run: 'r', layout: 'lerobot-checkpoint', entries });

  it('refuses a path that would land outside the run folder', () => {
    const reading = parseArtefactManifest(manifest([{ path: '../escape/model.safetensors', bytes: 4, digest: `blake3:${'a'.repeat(64)}` }]));
    expect(reading.ok).toBe(false);
    if (reading.ok) return;
    expect(reading.reason).toContain('climbs out of the run');
  });

  it('refuses the same path declared twice, because one of the two would be lost', () => {
    const entry = { path: 'checkpoint-1/config.json', bytes: 4, digest: `sha256:${'b'.repeat(64)}` };
    const reading = parseArtefactManifest(manifest([entry, entry]));
    expect(reading.ok).toBe(false);
    if (reading.ok) return;
    expect(reading.reason).toContain('a second time');
  });

  it('refuses a digest it cannot verify rather than fetching blind', () => {
    const reading = parseArtefactManifest(manifest([{ path: 'checkpoint-1/model.safetensors', bytes: 4, digest: 'md5:abc' }]));
    expect(reading.ok).toBe(false);
    if (reading.ok) return;
    expect(reading.reason).toContain('not a blake3 or sha256 hex digest');
  });

  it('refuses a byte count that is not a count', () => {
    const reading = parseArtefactManifest(manifest([{ path: 'checkpoint-1/model.safetensors', bytes: 1.5, digest: `blake3:${'c'.repeat(64)}` }]));
    expect(reading.ok).toBe(false);
    if (reading.ok) return;
    expect(reading.reason).toContain('not a byte count');
  });

  it('reads a manifest it can verify', () => {
    const reading = parseArtefactManifest(manifest([{ path: 'checkpoint-1/model.safetensors', bytes: 4, digest: `blake3:${'d'.repeat(64)}` }]));
    expect(reading.ok).toBe(true);
    if (!reading.ok) return;
    expect(reading.manifest.entries[0]!.path).toBe('checkpoint-1/model.safetensors');
  });
});
