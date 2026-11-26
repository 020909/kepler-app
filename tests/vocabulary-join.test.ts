// @vitest-environment node
/**
 * The vocabulary join: six names in the dataset, seven joints in the model, a `modality.json`
 * slicing `[0:5]` and `[5:6]`, a policy configured for seven inputs.
 *
 * The failure it exists for raises nothing: the dimension mismatch completes, the loss looks
 * plausible, and the only thing that could have said which component was missing is a join
 * across a model, a dataset and a config. So the tests here are about the sentences — which
 * joint no component carries, which position two lists disagree at, which column a policy
 * reads past the end of — rather than about a boolean called `ok`.
 *
 * The readers are tested against files on disk, because the interesting failures are files
 * that are not there and files that are not what their name says.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  joinVocabulary,
  jointsFromMjcf,
  jointsFromUrdf,
  readModality,
  type ModalityComponent,
  type VocabularyJoin,
} from '../src/shared/vocabulary.ts';
import { joinProjectVocabulary } from '../src/main/vocabulary/index.ts';

const ARM = ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll', 'gripper'] as const;

const SLICES: readonly ModalityComponent[] = [
  { name: 'single_arm', start: 0, end: 5 },
  { name: 'gripper', start: 5, end: 6 },
];

const URDF = `<?xml version="1.0"?>
<robot name="arm">
  <link name="base_link"/>
  <joint name="root" type="fixed"><parent link="base_link"/><child link="shoulder"/></joint>
  <joint name="shoulder_pan" type="revolute"><parent link="shoulder"/><child link="upper"/></joint>
  <joint name="shoulder_lift" type="revolute"><parent link="upper"/><child link="fore"/></joint>
  <joint name="gripper" type="prismatic"><parent link="fore"/><child link="jaw"/></joint>
</robot>`;

const MJCF = `<mujoco model="arm">
  <worldbody>
    <body name="base">
      <joint name="shoulder_pan" type="hinge"/>
      <joint name="shoulder_lift" type="hinge"/>
      <freejoint name="unused"/>
    </body>
  </worldbody>
  <actuator>
    <motor joint="shoulder_pan" ctrlrange="-1.1 1.1"/>
    <position joint="shoulder_lift" kp="20"/>
  </actuator>
</mujoco>`;

function says(join: VocabularyJoin): string {
  return join.sentences.join(' | ');
}

describe('the names a model commands', () => {
  it('reads a URDF and leaves a fixed joint out, because it is structure rather than a command', () => {
    expect(jointsFromUrdf(URDF)).toEqual(['shoulder_pan', 'shoulder_lift', 'gripper']);
  });

  it('reads an MJCF through its actuators, because those are the joints a controller writes to', () => {
    expect(jointsFromMjcf(MJCF)).toEqual(['shoulder_pan', 'shoulder_lift']);
  });

  it('falls back to the named joints of an MJCF with no actuator block, and still skips the free joint', () => {
    const noActuators = MJCF.replace(/<actuator>[\s\S]*?<\/actuator>/, '');
    expect(jointsFromMjcf(noActuators)).toEqual(['shoulder_pan', 'shoulder_lift']);
  });
});

describe('the components a modality.json declares', () => {
  it('reads start and end in the file own numbering, in order', () => {
    expect(readModality(JSON.stringify({ state: { gripper: { start: 5, end: 6 }, single_arm: { start: 0, end: 5 } } }))).toEqual(SLICES);
  });

  it('leaves out anything that is not two numbers rather than inventing a slice from silence', () => {
    const text = JSON.stringify({ state: { arm: { start: 0, end: 5 }, bad: { start: 5 }, backwards: { start: 6, end: 6 } } });
    expect(readModality(text)).toEqual([{ name: 'arm', start: 0, end: 5 }]);
  });
});

describe('the join', () => {
  it('names the joint no component carries when the model is wider than the slices', () => {
    const join = joinVocabulary({
      model: { source: 'urdf', joints: [...ARM, 'wrist_rot'] },
      dataset: { names: ARM, width: 6 },
      modality: SLICES,
      policyInputs: 7,
    });
    expect(says(join)).toContain('so `wrist_rot` is in no component');
    expect(says(join)).toContain('the policy is configured for seven inputs and the state vector holds six');
    expect(join.agrees).toBe(false);
  });

  it('names the position where the dataset and the model diverge', () => {
    const renamed = ['shoulder_pan', 'shoulder_pitch', 'elbow_flex', 'wrist_flex', 'wrist_roll', 'gripper'];
    const join = joinVocabulary({
      model: { source: 'urdf', joints: ARM },
      dataset: { names: renamed, width: 6 },
      modality: SLICES,
      policyInputs: 6,
    });
    expect(join.sentences).toHaveLength(1);
    expect(join.sentences[0]).toContain('position 2 is `shoulder_pitch` in the dataset and `shoulder_lift` in the model');
    expect(join.rows[1]?.agrees).toBe(false);
    expect(join.rows[0]?.agrees).toBe(true);
  });

  it('is silent when the four lists are the same list', () => {
    const join = joinVocabulary({
      model: { source: 'urdf', joints: ARM },
      dataset: { names: ARM, width: 6 },
      modality: SLICES,
      policyInputs: 6,
    });
    expect(join.sentences).toEqual([]);
    expect(join.agrees).toBe(true);
    expect(join.width).toBe(6);
    expect(join.rows.map((row) => row.component)).toEqual(['single_arm', 'single_arm', 'single_arm', 'single_arm', 'single_arm', 'gripper']);
  });

  it('names a position no component covers when the slices are not contiguous', () => {
    const join = joinVocabulary({
      model: { source: 'urdf', joints: ARM },
      dataset: { names: ARM, width: 6 },
      modality: [
        { name: 'single_arm', start: 0, end: 5 },
        { name: 'gripper', start: 6, end: 7 },
      ],
      policyInputs: 6,
    });
    expect(says(join)).toContain('no component covers position 5');
  });

  it('says that a policy reads one column past a dataset that records six', () => {
    const join = joinVocabulary({
      model: { source: 'urdf', joints: ARM.slice(0, 6) },
      dataset: { names: ARM, width: 6 },
      modality: SLICES,
      policyInputs: 7,
    });
    expect(says(join)).toContain('reads one column that neither the dataset nor the model has');
  });

  it('compares widths but claims nothing about names when the dataset states none', () => {
    const join = joinVocabulary({
      model: { source: 'urdf', joints: ARM },
      dataset: { names: null, width: 6 },
      modality: SLICES,
      policyInputs: 6,
    });
    expect(join.sentences).toHaveLength(1);
    expect(join.sentences[0]).toContain('states no names for its six positions');
    expect(join.rows.every((row) => row.agrees)).toBe(true);
  });

  it('says what a project with a dataset and no model can and cannot answer', () => {
    const join = joinVocabulary({
      model: null,
      dataset: { names: ARM, width: 6 },
      modality: SLICES,
      policyInputs: null,
    });
    expect(join.sentences).toEqual(['there is no robot model in this project, so the dataset names are held against nothing']);
  });
});

describe('reading a project from disk', () => {
  let root: string;

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'kepler-vocabulary-'));
    await mkdir(path.join(root, 'dataset/meta'), { recursive: true });
    await writeFile(
      path.join(root, 'dataset/meta/info.json'),
      JSON.stringify({
        codebase_version: 'v3.0',
        robot_type: 'so101',
        total_episodes: 50,
        total_frames: 6000,
        total_tasks: 1,
        chunks_size: 1000,
        fps: 30,
        data_path: 'data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet',
        video_path: null,
        splits: {},
        features: {
          'observation.state': { dtype: 'float32', shape: [6], names: [...ARM] },
        },
      }),
    );
    await writeFile(path.join(root, 'dataset/meta/modality.json'), JSON.stringify({ state: { single_arm: { start: 0, end: 5 }, gripper: { start: 5, end: 6 } } }));
    await writeFile(path.join(root, 'arm.urdf'), URDF);
    await writeFile(path.join(root, 'sharp.mjcf'), MJCF);
    await writeFile(path.join(root, 'policy.json'), JSON.stringify({ input_features: { 'observation.state': { type: 'STATE', shape: [7] } } }));
    await writeFile(path.join(root, 'not-a-policy.json'), JSON.stringify({ model_type: 'act' }));
    await writeFile(path.join(root, 'model.txt'), '<scene/>');
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('answers a dataset, a model and a policy from the files each one is', async () => {
    const reading = await joinProjectVocabulary({
      model: path.join(root, 'arm.urdf'),
      dataset: path.join(root, 'dataset'),
      policy: path.join(root, 'policy.json'),
    });
    expect(reading.model?.joints).toEqual(['shoulder_pan', 'shoulder_lift', 'gripper']);
    expect(reading.dataset?.width).toBe(6);
    expect(reading.modality?.map((component) => component.name)).toEqual(['single_arm', 'gripper']);
    expect(reading.policyInputs).toBe(7);
    expect(reading.sources.map((source) => source.kind)).toEqual(['model', 'dataset', 'modality', 'policy']);
    expect(says(reading as VocabularyJoin)).toContain('the policy is configured for seven inputs');
  });

  it('reads an MJCF named with an extension that says nothing, by its root element', async () => {
    const reading = await joinProjectVocabulary({ model: path.join(root, 'sharp.mjcf') });
    expect(reading.model?.source).toBe('mjcf');
    expect(reading.model?.joints).toEqual(['shoulder_pan', 'shoulder_lift']);
    expect(reading.dataset).toBeNull();
    expect(says(reading as VocabularyJoin)).toContain('there is no dataset here');
  });

  it('refuses a file that is neither a URDF nor an MJCF, by name', async () => {
    await expect(joinProjectVocabulary({ model: path.join(root, 'model.txt') })).rejects.toThrow(
      'names neither a <robot> nor a <mujoco> element',
    );
  });

  it('refuses a model path that is not there rather than answering an empty vocabulary', async () => {
    await expect(joinProjectVocabulary({ model: path.join(root, 'missing.urdf') })).rejects.toThrow(
      `there is no model file at ${path.join(root, 'missing.urdf')}`,
    );
  });

  it('refuses a config that states no input width instead of assuming six', async () => {
    await expect(joinProjectVocabulary({ policy: path.join(root, 'not-a-policy.json') })).rejects.toThrow(
      'declares no input_features, so it states no input width',
    );
  });

  it('takes the width a caller states when there is no config file to read it from', async () => {
    const reading = await joinProjectVocabulary({ model: path.join(root, 'arm.urdf'), policyInputs: 6 });
    expect(reading.policyInputs).toBe(6);
    expect(reading.policyInputs).not.toBe(7);
  });
});
