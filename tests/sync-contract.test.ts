// @vitest-environment node
/**
 * The simultaneity contract: measured, assumed, or unknown, and never one dressed as the other.
 *
 * Every viewer in this field draws one playhead over a camera, joint telemetry and an action trace, and
 * none of them establishes that those streams happened at the same instant. A LeRobot export makes the
 * problem concrete: the picture is an mp4 with a frame rate and no per-frame stamps, the telemetry has a
 * timestamp per row, and the only thing joining them is a row index.
 *
 * So the tests are about what is *claimed*:
 *
 * - both streams stamped in one clock domain → `measured`, with the worst gap as a number in ms;
 * - a shared index and nothing else → `assumed`, in amber words, never a reassuring zero;
 * - neither → `unknown`, because "nothing established this" is a different statement from "these agree";
 * - a folder that cannot be read → a refusal by name, not `unknown`, because only one of those is about
 *   the data.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { contractFrom } from '../src/shared/sync.ts';
import { readSyncContract } from '../src/main/sync/index.ts';

let workspace: string;

beforeAll(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-sync-'));
});

afterAll(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('what a dataset can say about simultaneity', () => {
  it('measures when both streams are stamped, and prints the worst gap', () => {
    const contract = contractFrom({
      videoStamps: [0, 0.0334, 0.0702],
      /** The middle frame lands 3.1 ms from the picture: that is the worst gap, and it is the badge. */
      telemetryStamps: [0, 0.0365, 0.0702],
      sharedIndex: true,
      fps: 30,
    });
    expect(contract.basis).toBe('measured');
    expect(contract.badge).toBe('sync measured · worst 3.1 ms');
    expect(contract.sentence).toContain('differ by at most 3.1 ms over 3 frames');
    expect(contract.streams.every((stream) => stream.basis === 'measured')).toBe(true);
  });

  it('says assumed when the only join is a shared row index, which is every LeRobot export', () => {
    const contract = contractFrom({
      videoStamps: null,
      telemetryStamps: [0, 0.0334, 0.0668],
      sharedIndex: true,
      fps: 30,
    });
    expect(contract.basis).toBe('assumed');
    expect(contract.badge).toBe('sync assumed · shared frame index');
    expect(contract.sentence).toContain('assumes simultaneity rather than measuring it');
    /** An assumption is never rendered as a measurement, so there is no number to misread. */
    expect(contract.streams.every((stream) => stream.worstSkewMs === null)).toBe(true);
    expect(contract.badge).not.toMatch(/\d+ ms/);
  });

  it('names the frame rate when the video has one and no stamps', () => {
    const contract = contractFrom({ videoStamps: null, telemetryStamps: null, sharedIndex: true, fps: 30 });
    expect(contract.streams[0]?.sentence).toContain('declared 30 fps');
    expect(contract.basis).toBe('assumed');
  });

  it('says unknown when neither stamps nor an index were read', () => {
    const contract = contractFrom({ videoStamps: null, telemetryStamps: null, sharedIndex: false, fps: null });
    expect(contract.basis).toBe('unknown');
    expect(contract.badge).toBe('skew unknown');
    expect(contract.sentence).toContain('neither capture stamps nor a shared frame index');
  });

  it('takes the weakest stream as the contract, because the playhead draws all of them', () => {
    const contract = contractFrom({ videoStamps: null, telemetryStamps: [0, 0.0334], sharedIndex: true, fps: 30 });
    const telemetry = contract.streams.find((stream) => stream.stream === 'joint telemetry');
    expect(telemetry?.basis).toBe('measured');
    expect(contract.basis).toBe('assumed');
  });
});

describe('reading a folder', () => {
  it('refuses a folder that is not a dataset rather than calling it unknown', async () => {
    const empty = path.join(workspace, 'not-a-dataset');
    await mkdir(empty, { recursive: true });
    await expect(readSyncContract(empty)).rejects.toThrow(/no dataset could be read at .*so there is no simultaneity contract to state/);
  });

  it('refuses a folder it cannot read as a dataset, rather than calling it unknown', async () => {
    /** The dataset the demo ships: meta, one chunk, one parquet, no stamp columns. */
    const root = path.join(workspace, 'demo');
    await mkdir(path.join(root, 'meta'), { recursive: true });
    await mkdir(path.join(root, 'data', 'chunk-000'), { recursive: true });
    await writeFile(
      path.join(root, 'meta/info.json'),
      JSON.stringify({ fps: 30, codebase_version: 'v3.0', features: {}, data_path: 'data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet' }),
    );
    /**
     * No parquet is written, so the index cannot be read at all: the folder is not a dataset. That is a
     * refusal naming the path, not `unknown` — "I could not open this" and "this carries nothing" are
     * different statements, and only one of them is about the data.
     */
    await expect(readSyncContract(root)).rejects.toThrow(`no dataset could be read at ${root}`);
  });
});
