// @vitest-environment node
//
// The node environment, not jsdom: the dataset writer encodes parquet with hyparquet-writer, which
// checks `instanceof Uint8Array`, and the reader that gives the bytes back checks the same thing.
/**
 * A trained policy in a world that can fail.
 *
 * Three things are pinned here, and they are the three ways this number could be noise:
 *
 * 1. **The observation is one observation.** The trainer reads `(start pose, cup start, drawer, t)`
 *    out of the dataset it was written; the rollout builds `(start pose, cup start, drawer, t)` from
 *    the scene. If those two encodings disagree by one field or one order, the policy is fed a row
 *    it never trained on and the rate is a fact about the mismatch. So the test writes a dataset,
 *    reads it back through the repo's own parquet reader, reconstructs the row exactly as
 *    `sim/train.py` does, and asserts it equals `observe()` field for field.
 * 2. **The policy is stepped in the scene that was loaded.** `rollOutPhysics` used to drive the
 *    transport without ever loading a scene into it, which the real backend refuses; a stub that
 *    refuses `reset` before `load` is what makes that a test rather than a run that happened to work.
 * 3. **A promised checkpoint that cannot be used refuses the evaluation.** Absent, unreadable, or a
 *    width this rollout cannot build — each one stops at the evaluation step with its own sentence.
 *    Never a silent fall back to the scripted controller, because a plan's score is not a policy's.
 */
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { afterAll, describe, expect, it } from 'vitest';
import { generateDemonstrations } from '../src/main/generate/index.ts';
import { physicsScene, rollOutPhysics, type PhysicsTransport, type SimState } from '../src/main/generate/physics.ts';
import { act, canDrive, observe, readPolicy, type Policy, type PolicyScene } from '../src/main/experiment/policy.ts';
import { parseSentence } from '../src/main/experiment/parse.ts';
import { readCheckpointAnswer } from '../src/main/experiment/train.ts';
import { runExperiment } from '../src/main/experiment/index.ts';
import { readParquetRows } from '../src/main/lerobot/parquet.ts';
import { writeGeneratedDataset } from '../src/main/lerobot/write.ts';
import { SO101_JOINTS } from '../src/renderer/src/stations/spatial/so101.ts';
import type { DatasetEpisodeRows, GeneratedProvenance } from '../src/shared/lerobot.ts';
import type { ScenePlan } from '../src/shared/scene.ts';

const SENTENCE = 'make the SO-101 pick up the red cup and put it in the drawer';
const parsed = parseSentence(SENTENCE);
if (!parsed.ok) throw new Error(parsed.sentence);
const plan: ScenePlan = parsed.plan;

const created: string[] = [];
afterAll(async () => {
  for (const folder of created) await rm(folder, { recursive: true, force: true });
});

async function workspace(name: string): Promise<string> {
  const made = await mkdtemp(path.join(os.tmpdir(), `kepler-policy-${name}-`));
  created.push(made);
  return made;
}

/** A checkpoint record, in the trainer's convention, sized to an observation of `inputs` numbers. */
function checkpointText(options: { readonly inputs: number; readonly observation: string[] }): string {
  const hidden = 3;
  const zeros = (length: number): number[] => new Array<number>(length).fill(0);
  return JSON.stringify({
    kind: 'kepler-checkpoint',
    backend: 'torch',
    device: 'cpu',
    card: null,
    torch: '2.2.2',
    scale: 5,
    inputs: options.inputs,
    outputs: 6,
    observation: options.observation,
    shapes: [[options.inputs, hidden], [hidden], [hidden, 6], [6]],
    weights: [zeros(options.inputs * hidden), zeros(hidden), zeros(hidden * 6), zeros(6)],
    samples: 100,
    source: { kind: 'generated', episodes: 2 },
  });
}

const policyOf = (text: string): Policy => {
  const reading = readPolicy(text);
  if (!reading.ok) throw new Error(reading.sentence);
  return reading.policy;
};

function provenance(options: { readonly episodes: number; readonly scenes: number; readonly seed: number }): GeneratedProvenance {
  return {
    kind: 'generated',
    generator: 'kepler/demonstrate',
    generatorVersion: 1,
    sampling: 'scripted-kinematic',
    controller: 'pick-place/1',
    seed: options.seed,
    episodes: options.episodes,
    state: 'six joint angles and the jaw, in radians',
    scene: { sentence: SENTENCE, planHash: 'b3:policy-test', mjcfHash: 'b3:policy-mjcf', assumed: [], warnings: [] },
    variation: [],
    success: { succeeded: options.scenes, total: options.scenes },
    reach: { worstPositionM: 0, worstAxisRad: 0 },
    physics: null,
  };
}

const drawerOf = (value: unknown): number => (Array.isArray(value) ? Number(value[0]) : Number(value));

describe('the observation the policy was trained on is the observation the rollout builds', () => {
  it('agrees field for field, read back from the dataset on disk', async () => {
    const drawn = generateDemonstrations({ plan, episodes: 2, seed: 7 }).episodes;
    expect(drawn).toHaveLength(2);
    const root = path.join(await workspace('parity'), 'dataset');
    const rows: DatasetEpisodeRows[] = drawn.map((episode) => ({
      index: episode.index,
      timestamps: episode.frames.map((frame) => frame.timestamp),
      states: episode.frames.map((frame) => frame.state),
      actions: episode.frames.map((frame) => frame.action),
      cup: episode.frames.map((frame) => frame.cup),
      drawer: episode.frames.map((frame) => frame.drawer),
      success: episode.frames.map((frame) => frame.success),
    }));
    await writeGeneratedDataset({
      root,
      robotType: 'so101',
      task: SENTENCE,
      fps: 30,
      jointNames: SO101_JOINTS.map((joint) => joint.name),
      episodes: rows,
      provenance: provenance({ episodes: drawn.length, scenes: drawn.length, seed: 7 }),
    });

    const file = path.join(root, 'data', 'chunk-000', 'file-000.parquet');
    const written = await readParquetRows(file, ['episode_index', 'frame_index', 'observation.state', 'observation.cup', 'observation.drawer', 'timestamp', 'action']);
    expect(written.length).toBeGreaterThan(0);

    /**
     * The trainer's own reconstruction, from `load_dataset` in `sim/train.py`: the scene is read from
     * each episode's **first** frame — the cup has not moved yet, the drawer's slide is constant, and
     * the pose the episode starts from is the one the arm holds before the plan begins — and every
     * row of that episode is `start + cup + [drawer, t]`.
     */
    const sceneOf = new Map<number, { start: number[]; cup: [number, number, number]; drawer: number }>();
    for (const row of written) {
      const episode = Number(row['episode_index']);
      if (sceneOf.has(episode)) continue;
      const state = (row['observation.state'] as number[]).map(Number);
      const cup = (row['observation.cup'] as number[]).map(Number);
      sceneOf.set(episode, { start: state.slice(0, 5), cup: [cup[0] as number, cup[1] as number, cup[2] as number], drawer: drawerOf(row['observation.drawer']) });
    }

    const policy = policyOf(checkpointText({ inputs: 10, observation: ['observation.start', 'observation.cupStart', 'observation.drawer', 'timestamp'] }));
    const compared = new Set<number>();
    for (const row of written) {
      const episode = Number(row['episode_index']);
      const scene = sceneOf.get(episode);
      if (scene === undefined) throw new Error(`episode ${episode} has no first frame`);
      const trainedOn = [...scene.start, ...scene.cup, scene.drawer, Number(row['timestamp'])];
      const sceneRow: PolicyScene = { index: episode, scene: episode, cupStart: scene.cup, drawerOpen: scene.drawer, start: [...scene.start, SO101_JOINTS[5]?.limit?.upper ?? 1.7] };
      const rolled = observe(policy, (row['observation.state'] as number[]).map(Number), sceneRow, Number(row['frame_index']));
      expect(rolled).toEqual(trainedOn);
      compared.add(episode);
    }
    expect([...compared].sort()).toEqual([0, 1]);
    expect(canDrive(policy, { index: 0, scene: 0, cupStart: drawn[0]?.cupStart ?? [0, 0, 0], drawerOpen: drawn[0]?.drawerOpen ?? 0, start: drawn[0]?.start ?? [] })).toEqual({ ok: true });
  });
});

describe('a policy stepped in the simulator', () => {
  /** A world that is a world: it refuses a reset before a scene has been loaded into it. */
  function world(): PhysicsTransport & { loads: string[]; steps: number } {
    const transport = {
      loads: [] as string[],
      steps: 0,
      loaded: false,
      async load(xml: string) {
        transport.loads.push(xml);
        transport.loaded = true;
      },
      async reset(episode: { readonly joints: readonly number[]; readonly cup: readonly [number, number, number] }): Promise<SimState> {
        if (!transport.loaded) throw new Error('no scene is loaded: send load before reset');
        return {
          qpos: [...episode.joints],
          cup: [episode.cup[0], episode.cup[1], episode.cup[2]],
          tool: [episode.cup[0], episode.cup[1], episode.cup[2] + 0.03],
          slides: { drawer: 0.05 },
          contacts: 0,
          contactPairs: [],
          solver: { iterations: 1, nefc: 0, ncon: 0, warnings: [], warningsDelta: [] },
          events: [],
          maxSubstepMoveM: 0,
          maxContactDepthM: 0,
          held: false,
          time: 0,
        };
      },
      async step(ctrl: readonly number[]): Promise<SimState> {
        transport.steps += 1;
        return { qpos: [...ctrl], cup: [0, 0, 0], tool: [0, 0, 0], slides: { drawer: 0.05 }, contacts: 0, contactPairs: [], solver: { iterations: 1, nefc: 0, ncon: 0, warnings: [], warningsDelta: [] }, events: [], maxSubstepMoveM: 0, maxContactDepthM: 0, held: false, time: transport.steps / 30 };
      },
      async close() {
        return undefined;
      },
    };
    return transport as PhysicsTransport & { loads: string[]; steps: number };
  }

  it('loads the scene before it resets, and steps the policy rather than the plan', async () => {
    const drawn = generateDemonstrations({ plan, episodes: 1, seed: 11 }).episodes[0];
    if (drawn === undefined) throw new Error('the generator drew nothing');
    const scene: PolicyScene = { index: 0, scene: 7, cupStart: [drawn.cupStart[0], drawn.cupStart[1], drawn.cupStart[2]], drawerOpen: drawn.drawerOpen, start: drawn.start };
    /** A policy that answers the pose it was handed: readable, finite, and it never moves. */
    const identity = Array.from({ length: 36 }, (_, at) => (Math.floor(at / 6) === at % 6 ? 1 : 0));
    const text = JSON.stringify({
      kind: 'kepler-checkpoint',
      scale: 5,
      inputs: 6,
      outputs: 6,
      observation: ['observation.state'],
      shapes: [[6, 6], [6], [6, 6], [6]],
      weights: [identity, new Array<number>(6).fill(0), identity, new Array<number>(6).fill(0)],
      backend: 'numpy',
      device: 'cpu-numpy',
    });
    const policy = policyOf(text);
    const transport = world();
    const episodes = await rollOutPhysics({ plan, policy, scenes: [scene], seed: 7, session: transport });

    expect(transport.loads).toHaveLength(1);
    expect(transport.loads[0]).toContain('<mujoco');
    expect(transport.steps).toBe(120);
    expect(episodes[0]?.notRun).toBeNull();
    expect(episodes[0]?.frames).not.toBeNull();
    const observation = observe(policy, [0, 0, 0, 0, 0, 0], scene, 0);
    expect(observation).toHaveLength(6);
    expect(act(policy, observation)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(physicsScene(plan).xml).toContain('<mujoco');
  });
});

describe('a promised checkpoint that cannot be used refuses the evaluation', () => {
  it('names an absent checkpoint as absent', async () => {
    const absent = await readCheckpointAnswer(path.join(os.tmpdir(), 'kepler-no-such-checkpoint.json'));
    expect(absent.status).toBe('refused');
    expect(absent.sentence).toContain('absent');
    expect(absent.checkpointText).toBeNull();
  });

  it('stops the run at the evaluation step when the file is absent, without scoring the plan', async () => {
    const folder = await workspace('absent');
    const trial = await runExperiment(
      { sentence: SENTENCE, folder, episodes: 2, heldOut: 2, seed: 7, checkpoint: path.join(folder, 'never-written.json'), presence: { present: false, how: 'nobody: a test' } },
      { verifier: null },
    );
    expect(trial.stoppedAt).toBe('evaluate');
    expect(trial.result).toBeNull();
    const evaluation = trial.steps.find((step) => step.step === 'evaluate');
    expect(evaluation?.status).toBe('refused');
    expect(evaluation?.sentence).toContain('absent');
    expect(trial.sentence).toContain('absent');
  });

  it('names a file that is not a Kepler checkpoint, rather than reading it as one', async () => {
    const folder = await workspace('unreadable');
    const file = path.join(folder, 'checkpoint.json');
    await writeFile(file, JSON.stringify({ kind: 'lerobot', shapes: [], weights: [] }), 'utf8');
    const trial = await runExperiment(
      { sentence: SENTENCE, folder, episodes: 2, heldOut: 2, seed: 7, checkpoint: file, presence: { present: false, how: 'nobody: a test' } },
      { verifier: null },
    );
    expect(trial.stoppedAt).toBe('evaluate');
    expect(trial.result).toBeNull();
    expect(trial.steps.find((step) => step.step === 'evaluate')?.sentence).toContain('not a Kepler checkpoint');
  });

  it('names the width disagreement between the checkpoint and the world', async () => {
    const folder = await workspace('width');
    const file = path.join(folder, 'checkpoint.json');
    await writeFile(file, checkpointText({ inputs: 10, observation: ['observation.state', 'timestamp'] }), 'utf8');
    const trial = await runExperiment(
      { sentence: SENTENCE, folder, episodes: 2, heldOut: 2, seed: 7, checkpoint: file, presence: { present: false, how: 'nobody: a test' } },
      { verifier: null },
    );
    expect(trial.stoppedAt).toBe('evaluate');
    expect(trial.result).toBeNull();
    const sentence = trial.steps.find((step) => step.step === 'evaluate')?.sentence ?? '';
    expect(sentence).toContain('trained on 10 inputs');
    expect(sentence).toContain('builds 7');
  });
});
