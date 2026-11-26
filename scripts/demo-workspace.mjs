#!/usr/bin/env node
/**
 * Build the folder the demo reads, and say out loud that it is built.
 *
 * Two things live here because the four minutes needs both and neither may be faked:
 *
 * - **A lab.** The brief and the comparison read a folder of runs, and the comparison
 *   refuses unless two evaluations share their seeds. The two evaluations are one
 *   checkpoint's fifty and five hundred initial states.
 *
 * Both live under one root, because that is what a person picks: `Cmd O` opens the chosen
 * folder as a dataset and as a history at once, so the demo's folder has to be both — its
 * own v3 export beside its own `outputs/`, which is how a lab directory actually looks.
 * - **A dataset with a defect in it.** The audit beat scans the folder in front of the
 *   room, so the folder has to contain the thing the audit is for. The planted defect is
 *   physical: a controller holds one target through a grasp and the arm does not move for
 *   eleven frames. It is not a hole in the data, a missing file or a zeroed column, and a
 *   reader of the frames cannot tell it from a real hold — which is the point.
 *
 * Everything is written as a v3 export and then read back by the product's own reader, so
 * a folder that no longer validates fails the build rather than the demo.
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parquetWriteBuffer } from 'hyparquet-writer';

const DEFAULT_ROOT = path.join(homedir(), '.capy/work/kepler-demo-workspace');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLISHED = path.join(HERE, '..', 'fixtures', 'published', 'diffusion_pusht');

function flag(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : path.resolve(process.argv[at + 1] ?? '');
}

const root = flag('out', DEFAULT_ROOT);
const FIRST_SEED = 1000;
/** A later range for the second pair of runs, so the folder is not two files pretending to be a lab. */
const LATER_SEEDS = 50;

const FPS = 10;
const EPISODES = 24;
const FRAMES = 60;
const JOINTS = 6;
const TASK = 'push the T block onto the target';
/** The episodes whose controller holds its target through the grasp. */
const HELD = [4, 5];
/** The frames the hold occupies: eleven frames long, well past a coincidence. */
const HOLD_FROM = 20;
const HOLD_FRAMES = 11;
/** Two episodes that begin in the same place, which a duplicate-state check finds. */
const SAME_START = [8, 9];

/**
 * The folder is rebuilt, not added to: a run that left yesterday's evaluations beside
 * today's would show four runs where the lab has two, and the brief would state a history
 * nobody wrote. Only the four names this script owns are removed.
 */
for (const name of ['outputs', 'meta', 'data', 'lab', 'dataset']) {
  await rm(path.join(root, name), { recursive: true, force: true });
}
await rm(path.join(root, 'GENERATED.md'), { force: true });

/** Every path this script wrote, relative to the workspace, so the note can count its own work. */
const written = [];

async function write(relative, contents) {
  const target = path.join(root, relative);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, contents);
  written.push(relative.split(path.sep).join('/'));
  return target;
}

/** The parquet primitive behind a column's name, which the schema wants spelled out. */
function element(type) {
  return type === 'STRING' ? { type: 'BYTE_ARRAY', converted_type: 'UTF8' } : { type };
}

/** A list-of-double column, which is how LeRobot writes a joint vector. */
function listColumn(name, rows, elementType = 'DOUBLE') {
  return {
    name,
    data: rows,
    schema: [
      { name, repetition_type: 'REQUIRED', num_children: 1, converted_type: 'LIST' },
      { name: 'list', repetition_type: 'REPEATED', num_children: 1 },
      { name: 'element', ...element(elementType), repetition_type: 'REQUIRED' },
    ],
  };
}

function parquet(columns) {
  const flat = columns.map(({ name, data }) => ({ name, data }));
  const schema = [{ name: 'root', num_children: columns.length }];
  for (const column of columns) {
    if (column.schema) schema.push(...column.schema);
    else schema.push({ name: column.name, ...element(column.type ?? 'DOUBLE'), repetition_type: 'REQUIRED' });
  }
  const buffer = parquetWriteBuffer({ columnData: flat, schema });
  return Buffer.from(buffer instanceof ArrayBuffer ? buffer : buffer.buffer);
}

/**
 * One trajectory: a reach, a grasp, a lift. The joint that does the grasping stops moving
 * during the held frames while its command stops with it — a controller repeating the same
 * target, which is what a stall looks like in a recording.
 */
function trajectory(episode) {
  const held = HELD.includes(episode);
  const start = SAME_START.includes(episode) ? 0.25 : 0.25 + episode * 0.01;
  const states = [];
  const actions = [];
  let pose = Array.from({ length: JOINTS }, (_, joint) => start + joint * 0.05);
  for (let frame = 0; frame < FRAMES; frame += 1) {
    const inHold = held && frame >= HOLD_FROM && frame < HOLD_FROM + HOLD_FRAMES;
    const target = Array.from(
      { length: JOINTS },
      (_, joint) => start + joint * 0.05 + Math.sin((frame / FRAMES) * Math.PI) * (0.4 + joint * 0.05),
    );
    if (!inHold) {
      pose = pose.map((value, joint) => value + (target[joint] - value) * 0.35);
    }
    actions.push(inHold ? [...pose] : target);
    states.push([...pose]);
  }
  return { states, actions };
}

/**
 * Which of the five hundred seeds succeeded, decided once so the two evaluations agree.
 *
 * The story the four minutes tells is the interval one: the fifty-run looks better (74.0%)
 * and its interval is twice as wide, because it has a tenth of the evidence. For that to be
 * honest rather than arranged, the fifty is the *first fifty seeds of the five hundred*, so
 * a reader who recomputes the smaller number from the larger file gets exactly 74.0 back.
 */
const TOTAL_SEEDS = 500;
const PREFIX_SEEDS = 50;
const TOTAL_SUCCESSES = 327;
const PREFIX_SUCCESSES = 37;

function spread(count, size) {
  const chosen = new Set();
  for (let at = 0; at < count; at += 1) chosen.add(Math.floor((at * size) / count));
  for (let at = 0; chosen.size < count; at += 1) chosen.add(at);
  return chosen;
}

const pattern = Array.from({ length: TOTAL_SEEDS }, () => false);
for (const at of spread(PREFIX_SUCCESSES, PREFIX_SEEDS)) pattern[at] = true;
for (const at of spread(TOTAL_SUCCESSES - PREFIX_SUCCESSES, TOTAL_SEEDS - PREFIX_SEEDS)) {
  pattern[PREFIX_SEEDS + at] = true;
}
if (pattern.filter(Boolean).length !== TOTAL_SUCCESSES) {
  throw new Error(`the lab pattern holds ${pattern.filter(Boolean).length} successes, not ${TOTAL_SUCCESSES}`);
}

function labFile(rollouts, firstSeed = FIRST_SEED) {
  const perEpisode = Array.from({ length: rollouts }, (_, index) => ({
    episode_ix: index,
    sum_reward: pattern[index % pattern.length] ? 1 : 0,
    max_reward: 1,
    success: pattern[index % pattern.length],
    seed: firstSeed + index,
  }));
  const successes = perEpisode.filter((row) => row.success).length;
  return `${JSON.stringify(
    { per_episode: perEpisode, aggregated: { pc_success: Number(((successes / rollouts) * 100).toFixed(1)), eval_s: rollouts * 0.25 }, video_paths: [] },
    null,
    2,
  )}\n`;
}

const TRAIN_CONFIG = `${JSON.stringify(
  {
    dataset: { repo_id: 'lerobot/pusht', revision: 'v3.0' },
    policy: { type: 'diffusion' },
    batch_size: 64,
    steps: 50_000,
    seed: 1000,
    resume: false,
    output_dir: 'outputs/train',
    eval: { freq: 5_000 },
  },
  null,
  2,
)}\n`;

// --- the lab -------------------------------------------------------------------------

await write('outputs/train/2025-11-25/13-04-11_pusht_1/train_config.json', TRAIN_CONFIG);
// The published run's own config, unedited, so the second attempt is shaped the way a lab wrote it
// rather than the way this script would. Its policy type is what makes "what changed" a real
// sentence: two attempts, two policies, one folder.
await write('outputs/train/2025-11-25/17-40-02_pusht_published/train_config.json', await readFile(path.join(PUBLISHED, 'train_config.json')));
/**
 * The prefix has to be a real prefix: the fifty run scores the first fifty of the same
 * pattern, so the two files are one experiment at two sample sizes rather than two files
 * that happen to share a seed range.
 */
if (pattern.slice(0, PREFIX_SEEDS).filter(Boolean).length !== PREFIX_SUCCESSES) {
  throw new Error('the fifty run is not the first fifty seeds of the five hundred');
}
await write('outputs/eval/2025-11-25/14-02-11_pusht_1/eval_info.json', labFile(TOTAL_SEEDS));
await write('outputs/eval/2025-11-25/16-30-00_pusht_1/eval_info.json', labFile(PREFIX_SEEDS));

/**
 * The published run, copied byte for byte, and its first fifty episodes as a second file.
 *
 * The demo is supposed to carry numbers a stranger can check in git, and a generated evaluation is
 * only as good as this script. So the biggest number in the folder is the real one: `lerobot/
 * diffusion_pusht`'s own 500 rollouts over seeds 1000 to 1499 at 65.4 percent, and the same run's
 * opening fifty — 74.0 percent — which is the specification's whole argument about a prefix that is
 * not the run.
 */
const published = JSON.parse(await readFile(path.join(PUBLISHED, 'eval_info.json'), 'utf8'));
const publishedPrefix = {
  ...published,
  per_episode: published.per_episode.slice(0, PREFIX_SEEDS),
  aggregated: {
    ...published.aggregated,
    pc_success: Number(
      (
        (published.per_episode.slice(0, PREFIX_SEEDS).filter((row) => row.success === true).length /
          PREFIX_SEEDS) *
        100
      ).toFixed(1),
    ),
  },
};
await write(
  'outputs/eval/2025-11-18/09-12-44_pusht_published/eval_info.json',
  `${JSON.stringify(published, null, 2)}\n`,
);
await write(
  'outputs/eval/2025-11-18/09-12-44_pusht_published-first-fifty/eval_info.json',
  `${JSON.stringify(publishedPrefix, null, 2)}\n`,
);

// Two more of this lab's own runs over a later seed range, so the folder holds six evaluations
// rather than two: a history where every run has a neighbour is the state a person actually opens,
// and one prefix pair in a folder of two is a fixture that only proves the fixture.
await write('outputs/eval/2025-11-25/18-02-00_pusht_2/eval_info.json', labFile(LATER_SEEDS, FIRST_SEED + 500));
await write('outputs/eval/2025-11-25/19-15-00_pusht_2/eval_info.json', labFile(PREFIX_SEEDS, FIRST_SEED + 500));

// --- the dataset ---------------------------------------------------------------------

const episodeIndex = [];
const frameIndex = [];
const rowIndex = [];
const timestamp = [];
const states = [];
const actions = [];
const taskIndex = [];

let row = 0;
for (let episode = 0; episode < EPISODES; episode += 1) {
  const { states: episodeStates, actions: episodeActions } = trajectory(episode);
  for (let frame = 0; frame < FRAMES; frame += 1) {
    episodeIndex.push(BigInt(episode));
    frameIndex.push(BigInt(frame));
    rowIndex.push(BigInt(row));
    timestamp.push(frame / FPS);
    states.push(episodeStates[frame]);
    actions.push(episodeActions[frame]);
    taskIndex.push(BigInt(0));
    row += 1;
  }
}

await write(
  'data/chunk-000/file-000.parquet',
  parquet([
    { name: 'episode_index', data: episodeIndex, type: 'INT64' },
    { name: 'frame_index', data: frameIndex, type: 'INT64' },
    { name: 'index', data: rowIndex, type: 'INT64' },
    { name: 'task_index', data: taskIndex, type: 'INT64' },
    { name: 'timestamp', data: timestamp },
    listColumn('observation.state', states),
    listColumn('action', actions),
  ]),
);

await write(
  'meta/episodes/chunk-000/file-000.parquet',
  parquet([
    { name: 'episode_index', data: Array.from({ length: EPISODES }, (_, at) => BigInt(at)), type: 'INT64' },
    { name: 'length', data: Array.from({ length: EPISODES }, () => BigInt(FRAMES)), type: 'INT64' },
    { name: 'dataset_from_index', data: Array.from({ length: EPISODES }, (_, at) => BigInt(at * FRAMES)), type: 'INT64' },
    { name: 'dataset_to_index', data: Array.from({ length: EPISODES }, (_, at) => BigInt((at + 1) * FRAMES)), type: 'INT64' },
    { name: 'data/chunk_index', data: Array.from({ length: EPISODES }, () => BigInt(0)), type: 'INT64' },
    { name: 'data/file_index', data: Array.from({ length: EPISODES }, () => BigInt(0)), type: 'INT64' },
    listColumn('tasks', Array.from({ length: EPISODES }, () => [TASK]), 'STRING'),
  ]),
);

await write(
  'meta/tasks.parquet',
  parquet([
    { name: 'task_index', data: [BigInt(0)], type: 'INT64' },
    { name: 'task', data: [TASK], type: 'STRING' },
  ]),
);

/**
 * The folder states what it is in its own metadata as well as beside it. An audience that
 * later learns the folder was manufactured should have been told by the folder first.
 */
await write(
  'meta/info.json',
  `${JSON.stringify(
    {
      codebase_version: 'v3.0',
      robot_type: 'kepler-demo',
      total_episodes: EPISODES,
      total_frames: EPISODES * FRAMES,
      total_tasks: 1,
      chunks_size: 1000,
      fps: FPS,
      data_path: 'data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet',
      video_path: null,
      splits: { train: `0:${EPISODES}` },
      generated: true,
      generated_by: 'kepler scripts/demo-workspace.mjs',
      generated_note: 'manufactured for the demo: twenty four sixty-frame episodes at ten frames a second, with a held target across the grasp in episodes 4 and 5',
      features: {
        'observation.state': { dtype: 'float64', shape: [JOINTS], names: null },
        action: { dtype: 'float64', shape: [JOINTS], names: null },
        timestamp: { dtype: 'float64', shape: [1], names: null },
        frame_index: { dtype: 'int64', shape: [1], names: null },
        episode_index: { dtype: 'int64', shape: [1], names: null },
        index: { dtype: 'int64', shape: [1], names: null },
        task_index: { dtype: 'int64', shape: [1], names: null },
      },
    },
    null,
    2,
  )}\n`,
);

/*
 * What the fixture is, exactly, counted from what this script just wrote.
 *
 * The specification asks for six evaluations copied verbatim from published runs and two mp4s, and
 * this bundle is neither: two of its six evaluations come from `fixtures/published/` — one copied
 * byte for byte, one a real prefix of it — and the other four are generated with different seeds,
 * and there is one mp4 rather than two. A fixture that overstates itself is the same defect as a
 * status page that does, so the counts are written here from the files rather than described, and
 * `tests/demo-workspace.test.ts` walks the folder and refuses when the two disagree.
 */
const evaluations = written.filter((file) => file.endsWith('eval_info.json'));
const configs = written.filter((file) => file.endsWith('train_config.json'));
const videos = written.filter((file) => file.endsWith('.mp4'));
const fromPublished = evaluations.filter(
  (file) => file.includes('pusht_published') && !file.includes('first-fifty'),
);
const derivedPrefix = evaluations.filter((file) => file.includes('first-fifty'));

await write(
  'FIXTURE.md',
  `# What this fixture is, in numbers

Counted from the files beside this note, by the script that wrote them.

- **${evaluations.length} evaluations.** ${fromPublished.length} copied byte for byte from a published run
  (\`lerobot/diffusion_pusht\`, in \`fixtures/published/\`), ${derivedPrefix.length} a genuine prefix of that
  file (its first ${PREFIX_SEEDS} episodes, not a synthetic sample), and the other
  ${evaluations.length - fromPublished.length - derivedPrefix.length} generated here with different seeds.
- **${configs.length} training configs.** ${fromPublished.length} of them the published run's own, unedited.
- **${videos.length === 0 ? 'No mp4 in this folder' : `${videos.length} mp4`}.** The video the demo plays
  is \`fixtures/video/frame-lab.mp4\`, one file beside the bundle rather than inside the workspace, and
  the specification's 1.24 asks for two. The row in \`KEPLER_CONTEXT.md\` says one, not the spec's number,
  because a fixture that overstates itself is the same defect as a page that does.
- **${EPISODES} episodes** of ${FRAMES} frames at ${FPS} fps, one task, manufactured by
  \`scripts/demo-workspace.mjs\` and marked \`generated: true\` in \`meta/info.json\`.

Nothing here is re-encoded, reformatted or given a friendly name: a file that has been tidied is a
file whose numbers nobody can check against the original.
`,
);

await write(
  'GENERATED.md',
  `# This folder is manufactured

It is not a recording. \`scripts/demo-workspace.mjs\` writes it so the four minutes has a
dataset to scan, and it says so here and in \`meta/info.json\` (\`generated: true\`) because a
demo that presents a built folder as a lab's data is the kind of lie that outlives the demo.

What is inside is a v3 export: ${EPISODES} episodes of ${FRAMES} frames at ${FPS} fps, six
joints, one task. Two things in it are deliberately wrong, and both are the kind of wrong a
real lab produces:

- **Episodes ${HELD.join(' and ')} hold a target through the grasp.** The controller repeats one
  command for ${HOLD_FRAMES} frames and the arm does not move. The camera keeps recording and the
  timestamps stay on cadence, so nothing in the file looks broken — that is what makes it a
  defect rather than a hole.
- **Episodes ${SAME_START.join(' and ')} begin in the same place**, which the duplicate-initial-state
  check reports because two runs that start identically cannot be treated as independent.

Everything else is a clean reach, grasp and lift.
`,
);

console.log(`demo-workspace: ${root} (a v3 export and a run history in one folder, manufactured, and it says so)`);
