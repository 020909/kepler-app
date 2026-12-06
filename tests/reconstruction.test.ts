// @vitest-environment node
import os from 'node:os';
import { access, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parquetWriteBuffer } from 'hyparquet-writer';
import { describe, expect, it } from 'vitest';
import { auditDataset } from '../src/main/audit/index.ts';
import { readEpisodeStreams } from '../src/main/reconstruct/index.ts';
import {
  DIVERGENCE_TOLERANCE,
  reconstruct,
  reconstructionSentence,
  type LinkPoint,
  type ReconstructionJoint,
  type ReconstructionStreams,
} from '../src/shared/reconstruction.ts';
import { armLinkPoints, reconstructionOf } from '../src/renderer/src/stations/compare/reconstruct.ts';
import { SO101_JOINTS } from '../src/renderer/src/stations/spatial/so101.ts';
import { linkFrames, toolPoint } from '../src/renderer/src/stations/spatial/kinematics.ts';

const FPS = 10;

/** One joint on a rail, so the separation in metres is the angle in radians and the test can do the arithmetic. */
const ONE_JOINT: readonly ReconstructionJoint[] = [{ name: 'rail', limit: null }];
const onRail = (pose: readonly number[]): readonly LinkPoint[] => [{ link: 'tip', at: [pose[0] ?? 0, 0, 0] }];

function streamsOf(actions: readonly number[][], states: readonly number[][]): ReconstructionStreams {
  return {
    fps: FPS,
    timestamps: actions.map((_, index) => index / FPS),
    actions,
    states,
  };
}

describe('the labelled reconstruction', () => {
  it('leads with the widest separation, qualifies it with the frame it was first passed, and ends on the word kinematic', () => {
    const actions = Array.from({ length: 10 }, () => [0]);
    // A twentieth of a radian is 2.9 degrees, well inside one set of units and past five millimetres.
    const states = actions.map(() => [0.05]);
    const view = reconstruct(streamsOf(actions, states), { joints: ONE_JOINT, frames: onRail });
    expect(view.refusal).toBeNull();
    const reconstruction = view.reconstruction;
    expect(reconstruction?.kind).toBe('kinematic');
    expect(reconstruction?.diverged?.frame).toBe(0);
    expect(reconstruction?.sentence).toBe(
      'widest 50.0 mm at tip \u00b7 first past 5.0 mm at 0.00s \u00b7 2.9 degrees per tick \u00b7 kinematic reconstruction',
    );
    expect(reconstruction?.note).toContain('kinematic only, no dynamics, no contact and no slip');
    expect(reconstruction?.note).toContain('5.0 mm');
  });

  it('says no divergence rather than a zero, when the model never parts from the recording', () => {
    const actions = Array.from({ length: 12 }, (_, index) => [index / 100]);
    const view = reconstruct(streamsOf(actions, actions.map((pose) => [...pose])), {
      joints: ONE_JOINT,
      frames: onRail,
    });
    expect(view.reconstruction?.diverged).toBeNull();
    expect(view.reconstruction?.sentence).toBe(
      'widest 0.0 mm \u00b7 nothing past 5.0 mm in 12 frames \u00b7 0.0 degrees per tick \u00b7 kinematic reconstruction',
    );
  });

  it('names the frame the tolerance is crossed, not the first frame that moves', () => {
    // Nothing until frame 4, then three centimetres, which is six times the tolerance.
    const actions = Array.from({ length: 10 }, () => [0]);
    const states = actions.map((_, index) => [index < 4 ? 0 : 0.03]);
    const view = reconstruct(streamsOf(actions, states), { joints: ONE_JOINT, frames: onRail });
    expect(view.reconstruction?.diverged?.frame).toBe(4);
    expect(view.reconstruction?.diverged?.t).toBeCloseTo(0.4, 6);
    expect(view.reconstruction?.diverged?.link).toBe('tip');
    expect(reconstructionSentence(view.reconstruction!)).toContain('first past 5.0 mm at 0.40s');
  });

  it('refuses two streams that cannot be one set of joints in one set of units', () => {
    const actions = Array.from({ length: 8 }, () => [0.5]);
    const states = actions.map((pose) => [pose[0]! * 57.2958]);
    const view = reconstruct(streamsOf(actions, states), { joints: ONE_JOINT, frames: onRail });
    expect(view.reconstruction).toBeNull();
    expect(view.refusal).toContain('not one set of joints in one set of units');
  });

  it('refuses a width the arm does not have rather than measuring the first six joints', () => {
    const fourteen = Array.from({ length: 4 }, () => Array.from({ length: 14 }, () => 0.1));
    const view = reconstruct(streamsOf(fourteen, fourteen), { joints: ONE_JOINT, frames: onRail });
    expect(view.reconstruction).toBeNull();
    expect(view.refusal).toContain('this build\u2019s arm has 1');
  });

  it('refuses a single frame, and three streams that are not one stream', () => {
    const one = reconstruct(streamsOf([[0]], [[0]]), { joints: ONE_JOINT, frames: onRail });
    expect(one.refusal).toContain('at least two');
    const ragged: ReconstructionStreams = {
      fps: FPS,
      timestamps: [0, 0.1, 0.2],
      actions: [[0], [0], [0]],
      states: [[0], [0]],
    };
    const view = reconstruct(ragged, { joints: ONE_JOINT, frames: onRail });
    expect(view.refusal).toContain('not one stream');
  });

  it('counts the frames whose command leaves a limit the model declares', () => {
    const joints: readonly ReconstructionJoint[] = [{ name: 'rail', limit: { lower: -0.1, upper: 0.1 } }];
    const actions = [[0], [0.05], [0.4], [0.05]];
    const view = reconstruct(streamsOf(actions, actions.map((pose) => [...pose])), { joints, frames: onRail });
    expect(view.reconstruction?.beyondLimits).toBe(1);
    expect(view.reconstruction?.note).toContain('past the limit the model declares');
  });
});

describe('the geometry is the arm the window draws', () => {
  it('reads the model\u2019s own link frames, which are the poses the viewport sweeps', () => {
    const pose = [0.1, -0.2, 0.3, -0.4, 0.5, 0.2];
    const points = armLinkPoints(pose);
    expect(points.map((point) => point.link)).toEqual(['base_link', ...SO101_JOINTS.map((joint) => joint.child)]);
    // The frames are the chain's own, which is the same arithmetic the viewport sweeps.
    const frames = linkFrames(pose);
    for (const point of points) {
      const frame = frames.get(point.link);
      expect(point.at[0]).toBeCloseTo(frame?.[12] ?? Number.NaN, 12);
      expect(point.at[2]).toBeCloseTo(frame?.[14] ?? Number.NaN, 12);
    }
    // The swept tip is a capsule 45 mm past the jaw frame, which is this build's number and not the
    // model's: the reconstruction measures the file's frame, so the two are close and not equal.
    const jaw = points.find((point) => point.link === 'moving_jaw_so101_v1_link');
    const tip = toolPoint(pose);
    const reach = Math.hypot(tip[0] - (jaw?.at[0] ?? 0), tip[1] - (jaw?.at[1] ?? 0), tip[2] - (jaw?.at[2] ?? 0));
    expect(reach).toBeCloseTo(0.045, 6);
  });

  it('moves the commanded arm where the command moves it, in the model\u2019s metres', () => {
    const still = Array.from({ length: 10 }, () => [0, 0, 0, 0, 0, 0]);
    const pan = Array.from({ length: 10 }, () => [0.6, 0, 0, 0, 0, 0]);
    const view = reconstructionOf(streamsOf(pan, still));
    expect(view.refusal).toBeNull();
    expect(view.reconstruction?.diverged?.frame).toBe(0);
    expect(view.reconstruction?.widest.separation).toBeGreaterThan(0.1);
    expect(view.reconstruction?.widest.link).toBe('moving_jaw_so101_v1_link');
    // Six joints, one of them 0.6 rad off, so the mean absolute difference over the arm is a sixth of it.
    expect(view.reconstruction?.jointErrorPerTick).toBeCloseTo((0.6 * (180 / Math.PI)) / 6, 3);
  });
});

/**
 * A v3 export with an action column, written by the same parquet writer the demo folder uses and read
 * back by the product's own reader, so the channel is exercised against a folder rather than a literal.
 */
function element(type: string): Record<string, unknown> {
  return type === 'STRING' ? { type: 'BYTE_ARRAY', converted_type: 'UTF8' } : { type };
}

function listColumn(name: string, rows: unknown[][], type = 'DOUBLE'): Record<string, unknown> {
  return {
    name,
    data: rows,
    schema: [
      { name, repetition_type: 'REQUIRED', num_children: 1, converted_type: 'LIST' },
      { name: 'list', repetition_type: 'REPEATED', num_children: 1 },
      { name: 'element', ...element(type), repetition_type: 'REQUIRED' },
    ],
  };
}

function parquet(columns: readonly Record<string, unknown>[]): Buffer {
  const schema: Record<string, unknown>[] = [{ name: 'root', num_children: columns.length }];
  for (const column of columns) {
    const nested = column['schema'];
    if (Array.isArray(nested)) schema.push(...(nested as Record<string, unknown>[]));
    else schema.push({ name: String(column['name']), ...element(String(column['type'] ?? 'DOUBLE')), repetition_type: 'REQUIRED' });
  }
  const buffer = parquetWriteBuffer({
    columnData: columns.map((column) => ({ name: String(column['name']), data: column['data'] as never })),
    schema: schema as never,
  });
  return Buffer.from(buffer instanceof ArrayBuffer ? buffer : new Uint8Array(buffer as ArrayBufferLike));
}

const FRAMES = 12;
const EPISODES = 2;

/**
 * A v3 export with an action column, written by the same parquet writer the demo folder uses and
 * read back by the product's own reader, so the channel is exercised against a folder rather than
 * a literal.
 *
 * `chunked` writes what a real export of a few thousand episodes looks like: one chunk per
 * episode, so episode 1 lives in `data/chunk-001/file-000.parquet` while its index columns still
 * count from the start of the dataset. That gap is the whole of the multi-chunk defect, and a
 * fixture with a single chunk cannot show it.
 *
 * `freeze` repeats one episode's frames 5 to 15, which is a stall the audit should find.
 */
async function writeDataset(
  root: string,
  options: { action: boolean; state: boolean; chunked?: boolean; freeze?: number },
): Promise<void> {
  const chunked = options.chunked === true;
  await mkdir(path.join(root, 'meta/episodes/chunk-000'), { recursive: true });
  await mkdir(path.join(root, 'data/chunk-000'), { recursive: true });
  if (chunked) await mkdir(path.join(root, 'data/chunk-001'), { recursive: true });
  const features: Record<string, unknown> = {};
  if (options.state) features['observation.state'] = { dtype: 'float32', shape: [6] };
  if (options.action) features['action'] = { dtype: 'float32', shape: [6] };
  await writeFile(
    path.join(root, 'meta/info.json'),
    JSON.stringify({
      codebase_version: 'v3.0',
      robot_type: 'so101',
      total_episodes: EPISODES,
      total_frames: EPISODES * FRAMES,
      total_tasks: 1,
      chunks_size: chunked ? 1 : 1000,
      fps: FPS,
      splits: { train: `0:${EPISODES}` },
      data_path: 'data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet',
      video_path: null,
      features,
    }),
  );
  await writeFile(
    path.join(root, 'meta/tasks.parquet'),
    parquet([
      { name: 'task_index', data: [0] },
      { name: 'task', data: ['reach the block'], type: 'STRING' },
    ]),
  );
  await writeFile(
    path.join(root, 'meta/episodes/chunk-000/file-000.parquet'),
    parquet([
      { name: 'episode_index', data: [0, 1] },
      { name: 'length', data: [FRAMES, FRAMES] },
      { name: 'task_index', data: [0, 0] },
      { name: 'dataset_from_index', data: [0, FRAMES] },
      { name: 'dataset_to_index', data: [FRAMES, FRAMES * 2] },
      { name: 'data/chunk_index', data: chunked ? [0, 1] : [0, 0] },
      { name: 'data/file_index', data: [0, 0] },
      listColumn('tasks', [['reach the block'], ['reach the block']], 'STRING'),
    ]),
  );
  const rows = Array.from({ length: FRAMES }, (_, frame) => frame);
  // The recorded arm lags the command by a twentieth of a radian on every joint: a real, small
  // tracking difference rather than a defect, which is what a reconstruction is for.
  const pose = (frame: number, lead: number): number[] => Array.from({ length: 6 }, (_, joint) => 0.05 * joint + frame * 0.01 + lead);
  /** One episode's columns, so a chunked export and a single-file one hold the same numbers. */
  const columnsFor = (episode: number): Record<string, unknown>[] => {
    const frozen = options.freeze === episode;
    const frameOf = (frame: number): number => (frozen && frame >= 5 && frame <= 15 ? 5 : frame);
    const columns: Record<string, unknown>[] = [
      { name: 'episode_index', data: rows.map(() => episode) },
      { name: 'frame_index', data: rows },
      { name: 'timestamp', data: rows.map((frame) => frame / FPS) },
    ];
    if (options.state) columns.push(listColumn('observation.state', rows.map((frame) => pose(frameOf(frame), 0))));
    if (options.action) columns.push(listColumn('action', rows.map((frame) => pose(frameOf(frame), 0.05))));
    return columns;
  };
  if (chunked) {
    await writeFile(path.join(root, 'data/chunk-000/file-000.parquet'), parquet(columnsFor(0)));
    await writeFile(path.join(root, 'data/chunk-001/file-000.parquet'), parquet(columnsFor(1)));
    return;
  }
  const first = columnsFor(0);
  const second = columnsFor(1);
  const combined = first.map((column, index) => ({
    ...column,
    data: [...(column['data'] as unknown[]), ...(second[index]!['data'] as unknown[])],
  }));
  await writeFile(path.join(root, 'data/chunk-000/file-000.parquet'), parquet(combined));
}

describe('the recording the reconstruction runs on', () => {
  it('reads one episode\u2019s two streams and the clock they were written on', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'kepler-reconstruct-'));
    await writeDataset(root, { action: true, state: true });
    const read = await readEpisodeStreams({ root, episode: 1 });
    expect(read.refusal).toBeNull();
    expect(read.episode).toBe(1);
    expect(read.streams?.actions).toHaveLength(FRAMES);
    expect(read.streams?.states[0]).toHaveLength(6);
    expect(read.streams?.timestamps[3]).toBeCloseTo(0.3, 6);
    expect(read.streams?.fps).toBe(FPS);
    const view = reconstructionOf(read.streams!);
    expect(view.refusal).toBeNull();
    expect(view.reconstruction?.sentence.endsWith('kinematic reconstruction')).toBe(true);
    expect(view.reconstruction?.sentence).toContain('degrees per tick');
    // A twentieth of a radian on all six joints is 2.9 degrees, and five millimetres is passed at once.
    expect(view.reconstruction?.diverged?.frame).toBe(0);
  });

  it('refuses a folder with no action column by naming the column it wanted', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'kepler-reconstruct-'));
    await writeDataset(root, { action: false, state: true });
    const read = await readEpisodeStreams({ root });
    expect(read.streams).toBeNull();
    expect(read.refusal).toContain('no action column');
  });

  it('refuses a folder with no observation.state column by naming that one', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'kepler-reconstruct-'));
    await writeDataset(root, { action: true, state: false });
    const read = await readEpisodeStreams({ root });
    expect(read.streams).toBeNull();
    expect(read.refusal).toContain('no observation.state column');
  });

  it('refuses an episode the dataset does not list, and a folder that is not a dataset', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'kepler-reconstruct-'));
    await writeDataset(root, { action: true, state: true });
    const missing = await readEpisodeStreams({ root, episode: 99 });
    expect(missing.refusal).toContain('none of them is episode 99');
    const empty = await readEpisodeStreams({ root: path.join(root, 'nowhere') });
    expect(empty.refusal).toContain('could not be read');
  });

  /**
   * The reproduction of the multi-chunk defect.
   *
   * Episode 1 is written to `data/chunk-001/file-000.parquet` while its `dataset_from_index` stays
   * dataset-wide (12, not 0). Passing that number straight to the parquet reader asked the file
   * for rows 12-24 of a file that holds 12, and the episode came back as `holds no rows`.
   */
  it('reads an episode in a later chunk, where the dataset index and the file index differ', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'kepler-reconstruct-'));
    await writeDataset(root, { action: true, state: true, chunked: true });

    const first = await readEpisodeStreams({ root, episode: 0 });
    const second = await readEpisodeStreams({ root, episode: 1 });
    expect(first.refusal).toBeNull();
    expect(second.refusal).toBeNull();
    /** Every frame of the episode, not the zero rows a dataset-wide window returned from its file. */
    expect(second.streams?.timestamps).toHaveLength(FRAMES);
    expect(second.streams?.actions).toHaveLength(FRAMES);
    expect(second.streams?.timestamps[0]).toBeCloseTo(0, 6);
    /** The file's own first row, which is the pose at frame 0 and not at frame 12. */
    expect(second.streams?.states[0]?.[1]).toBeCloseTo(0.05, 6);
  });
});

describe('the audit over more than one chunk', () => {
  /**
   * `auditDataset` read `index.dataFiles.slice(0, 1)`, so a dataset that spilled into a second
   * chunk was audited on its first chunk and reported as complete.
   */
  it('reads every data file, and finds a stall planted in the second one', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'kepler-reconstruct-'));
    await writeDataset(root, { action: true, state: true, chunked: true, freeze: 1 });

    const report = await auditDataset({ root });
    expect(report.totalEpisodes).toBe(2);
    expect(report.episodes).toBe(2);
    expect(report.frames).toBe(2 * FRAMES);
    expect(report.complete).toBe(true);
    const stalls = report.flags.filter((flag) => flag.kind === 'stall');
    expect(stalls.map((flag) => flag.episode)).toEqual([1]);
  });
});

describe('the demo\u2019s own recording, when it is on this machine', () => {
  it('reconstructs a take of the arm the demo draws', async () => {
    const root = path.join(process.env['HOME'] ?? '', '.capy/work/kepler-demo-workspace');
    const present = await access(path.join(root, 'meta/info.json')).then(() => true, () => false);
    if (!present) return;
    // The demo's arm is six joints wide, which is the arm this build draws.
    const read = await readEpisodeStreams({ root, episode: 0 });
    expect(read.refusal).toBeNull();
    const view = reconstructionOf(read.streams!);
    expect(view.refusal).toBeNull();
    expect(view.reconstruction?.frames).toBe(read.streams!.timestamps.length);
    expect(view.reconstruction?.tolerance).toBe(DIVERGENCE_TOLERANCE);
    console.log('[reconstruction]', view.reconstruction?.sentence);
    console.log('[reconstruction]', view.reconstruction?.note);
  });
});
