// @vitest-environment node
//
// The node environment, not jsdom: the writer encodes parquet with hyparquet-writer, which checks
// `instanceof Uint8Array`, and an encoder from jsdom's realm hands it an array from the other one.
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { afterAll, describe, expect, it } from 'vitest';
import { auditDataset } from '../src/main/audit/index.ts';
import { generateDemonstrations } from '../src/main/generate/index.ts';
import { generatePhysicalDemonstrations, physicsScene, type PhysicsTransport, type SimState } from '../src/main/generate/physics.ts';
import { readDatasetIndex, verifyDataset } from '../src/main/lerobot/index.ts';
import { writeGeneratedDataset } from '../src/main/lerobot/write.ts';
import { planFromSentence, type ScenePlan } from '../src/shared/scene.ts';
import { SO101_JOINTS, SO101_PROXIES } from '../src/renderer/src/stations/spatial/so101.ts';
import { compileScene, cupParts, FINGER_DEPTH_M, FINGER_TOP_M, interiorInWorld, jawGeometry, lateralWidthM } from '../src/shared/scene-compile.ts';
import { graspWidthM } from '../src/main/generate/physics.ts';
import { PHYSICS } from '../src/shared/physics.ts';
import type { DatasetEpisodeRows, GeneratedProvenance } from '../src/shared/lerobot.ts';

const SENTENCE = 'make the SO-101 pick up the red cup and put it in the drawer';
const EPISODES = 6;

function plan(): ScenePlan {
  const reading = planFromSentence(SENTENCE);
  if (reading.plan === null) throw new Error(`the sentence did not resolve to a scene: ${reading.refusal?.sentence}`);
  return reading.plan;
}

/**
 * A world that answers without a simulator.
 *
 * It is deliberately not a physics engine: it is the arithmetic of one grasp — either the cup rides
 * with the hand once the jaws close, or it stays where it was — so a test can assert what the
 * *pipeline* does with an episode that fails, which is the thing the gate has to prove on a machine
 * that has no MuJoCo. The real backend is `sim/physics.py`; the run that exercises it is recorded in
 * the pull request rather than re-run by every suite.
 */
function fakeWorld(options: { readonly lifts: boolean; readonly place?: readonly [number, number, number] }): PhysicsTransport {
  let cup: [number, number, number] = [0, 0, 0];
  let height = 0;
  let frame = 0;
  const state = (qpos: readonly number[]): SimState => ({
    qpos: [...qpos],
    cup: [...cup],
    tool: [cup[0], cup[1], cup[2] + 0.03],
    slides: { drawer: 0.05 },
    contacts: frame > 30 ? 2 : 1,
    contactPairs: [],
    solver: { iterations: 1, nefc: 0, ncon: frame > 30 ? 2 : 1, warnings: [], warningsDelta: [] },
    events: [],
    maxSubstepMoveM: 0,
    maxContactDepthM: 0,
    held: frame > 30,
    time: frame / 30,
  });
  return {
    async load() {
      return undefined;
    },
    async reset(episode) {
      cup = [...episode.cup];
      height = cup[2];
      frame = 0;
      return state(episode.joints);
    },
    async step(ctrl) {
      frame += 1;
      const closed = (ctrl[5] ?? 0) <= 0.5;
      if (options.lifts && closed && frame < 95) {
        // A hand that has the object lifts it a few millimetres a frame and carries it across.
        height += 0.0025;
        cup = [cup[0] + (0.012 - cup[0]) * 0.08, cup[1] + (0.11 - cup[1]) * 0.08, height];
      }
      if (options.lifts && closed && options.place !== undefined && frame >= 95) cup = [...options.place];
      return state(ctrl);
    },
    async close() {
      return undefined;
    },
  };
}

const created: string[] = [];
afterAll(async () => {
  for (const folder of created) await rm(folder, { recursive: true, force: true });
});

async function folder(name: string): Promise<string> {
  const made = await mkdtemp(path.join(os.tmpdir(), `kepler-physics-${name}-`));
  created.push(made);
  return made;
}

describe('the scene, when it is going to be stepped', () => {
  it('models a jaw, drives it from the published joint, and holds the drawer', () => {
    const scene = physicsScene(plan());
    expect(scene.xml).toContain('name="jaw_fixed_face"');
    expect(scene.xml).toContain('name="jaw_moving_face"');
    expect(scene.xml).toContain('name="jaw_slide"');
    expect(scene.xml).toContain('<equality>');
    expect(scene.xml).toContain('joint1="jaw_slide" joint2="gripper"');
    expect(scene.xml).toContain('name="drawer_hold"');
    // A stepped scene runs at its own clock, not the drawn scene's 2 ms.
    expect(scene.xml).toMatch(/<option timestep="0\.00166\d*"/);
    expect(scene.xml).toContain('iterations="100"');
    // The arm does not collide with itself, and the object does not collide with the arm's shell:
    // the joint capsules overlap at every link, so an arm that collided with itself could not move.
    expect(scene.xml).toContain('contype="2" conaffinity="1"');
    expect(scene.xml).toContain('contype="1" conaffinity="3"');
  });

  it('keeps the drawn scene exactly as it was: no jaw, no equality, the plan\u2019s own timestep', () => {
    const arm = { joints: SO101_JOINTS, proxies: SO101_PROXIES, base: plan().robot.base };
    const drawn = compileScene(plan(), arm);
    expect(drawn.xml).not.toContain('jaw_fixed_face');
    expect(drawn.xml).not.toContain('<equality>');
    expect(drawn.xml).toContain('timestep="0.002"');
  });

  it('nests the arm chain, because a body closed in its own iteration is a limb on the base', () => {
    const arm = { joints: SO101_JOINTS, proxies: SO101_PROXIES, base: plan().robot.base };
    const xml = compileScene(plan(), arm).xml;
    const shoulder = xml.indexOf('<body name="shoulder_link"');
    const upper = xml.indexOf('<body name="upper_arm_link"');
    const lower = xml.indexOf('<body name="lower_arm_link"');
    expect(shoulder).toBeGreaterThan(-1);
    expect(upper).toBeGreaterThan(shoulder);
    expect(lower).toBeGreaterThan(upper);
    // The deepest link closes before its parent does, so the last closing tag in the chain belongs
    // to the base. A flat file has as many closings as openings before the jaw, a nest does not.
    const opens = (xml.match(/<body name="[a-z_0-9]+"/g) ?? []).length;
    const closes = (xml.match(/<\/body>/g) ?? []).length;
    expect(closes).toBe(opens);
  });

  it('measures the object across its own parts, in the band the fingers span', () => {
    const parts = cupParts(0.022, 0.06, 0.004, [0.8, 0.06, 0.05, 1], 0.12).geoms;
    const width = lateralWidthM(parts, PHYSICS.graspLiftM - FINGER_DEPTH_M, PHYSICS.graspLiftM + FINGER_TOP_M);
    // The shell's box corners stand 2.7 mm outside the circle they are placed on, so the width is the
    // ring's own 50.3 mm and not the 55 mm a radius times 1.25 would say. The base disc is 4 mm below
    // the fingertips and cannot be closed on, so it must not set the gap either.
    expect(width).toBeCloseTo(0.0503, 4);
    expect(graspWidthM(plan())).toBeCloseTo(0.0503, 4);
    // A band that misses the ring finds nothing rather than guessing.
    expect(lateralWidthM(parts, 0.2, 0.3)).toBeNull();
  });

  it('closes inside that width on both faces, and clears it on both', () => {
    const scene = physicsScene(plan());
    const width = graspWidthM(plan()) ?? 0;
    expect(scene.jaw.fingers.gapClosedM).toBeLessThan(width);
    expect(scene.jaw.fingers.gapOpenM).toBeGreaterThan(width);
    // Both carriages are on the published jaw joint and both slide along the closing axis. One face
    // fixed to the wrist cannot clear the object on the way down: it must sit where the closed pair
    // puts it, which is inside the object's width.
    expect(scene.xml).toContain('joint1="jaw_slide_b" joint2="gripper"');
    expect(scene.xml.match(/type="slide" axis="0 0 -?1"/g)).toHaveLength(2);
  });

  it('derives the jaw\u2019s opening from the object rather than from a literal', () => {
    const arm = { joints: SO101_JOINTS, proxies: SO101_PROXIES, base: plan().robot.base };
    const small = jawGeometry(arm, 0.02);
    const wide = jawGeometry(arm, 0.04);
    expect(small).not.toBeNull();
    expect(wide).not.toBeNull();
    expect(wide!.fingers.gapOpenM).toBeGreaterThan(small!.fingers.gapOpenM);
    expect(wide!.fingers.gapClosedM).toBeGreaterThan(small!.fingers.gapClosedM);
    // The pinch is narrower than the shell it closes on, which is what makes it a squeeze.
    expect(small!.fingers.gapClosedM).toBeLessThan(2 * 0.02 * 1.25);
  });
});

describe('the episodes, when a simulator produced them', () => {
  it('writes a dataset the gates read, with the physical draw carried in its provenance', async () => {
    const scene = plan();
    const inside = interiorInWorld(scene, 'drawer', 0.05);
    if (inside === null) throw new Error('the scene names no drawer interior, so nothing can be placed in it');
    const report = await generatePhysicalDemonstrations({
      plan: scene,
      episodes: EPISODES,
      seed: 7,
      session: fakeWorld({ lifts: true, place: inside.centre }),
    });
    expect(report.episodes).toHaveLength(EPISODES);
    expect(report.success.total).toBe(EPISODES);
    expect(report.graspFailures).toBe(0);

    const root = await folder('lifts');
    const provenance: GeneratedProvenance = {
      kind: 'generated',
      generator: 'kepler/demonstrate',
      generatorVersion: 1,
      sampling: 'physics',
      controller: 'pick-place/1',
      seed: 7,
      episodes: report.episodes.length,
      state: 'stepped',
      scene: { sentence: SENTENCE, planHash: 'b3:test', mjcfHash: 'b3:mjcf', assumed: report.kinematic.assumed, warnings: [] },
      variation: report.coverage.map((coverage) => ({
        name: coverage.axis.name,
        unit: coverage.axis.unit,
        low: coverage.axis.low,
        high: coverage.axis.high,
        observedLow: coverage.observedLow,
        observedHigh: coverage.observedHigh,
        strataHit: coverage.strataHit,
        strata: coverage.strata,
      })),
      success: report.success,
      reach: report.kinematic.reach,
      physics: {
        simulator: 'MuJoCo',
        declared: report.declared,
        draws: report.episodes.map((episode) => ({ index: episode.index, ...episode.draw })),
        graspFailures: report.graspFailures,
      },
    };
    await writeGeneratedDataset({
      root,
      robotType: 'so101',
      task: SENTENCE,
      fps: 30,
      jointNames: SO101_JOINTS.map((joint) => joint.name),
      episodes: report.episodes.map((episode) => ({
        index: episode.index,
        timestamps: episode.frames.map((frame) => frame.timestamp),
        states: episode.frames.map((frame) => frame.state),
        actions: episode.frames.map((frame) => frame.action),
        cup: episode.frames.map((frame) => frame.cup),
        drawer: episode.frames.map((frame) => frame.drawer),
        success: episode.frames.map((frame) => frame.success),
      })),
      provenance,
    });

    const verified = await verifyDataset(root);
    expect(verified.ok).toBe(true);
    expect(verified.computed.totalEpisodes).toBe(EPISODES);
    const audit = await auditDataset({ root });
    expect(audit.complete).toBe(true);
    expect(audit.flags).toHaveLength(0);
    const index = await readDatasetIndex(root);
    expect(index.info.generated?.sampling).toBe('physics');
    expect(index.info.generated?.physics?.draws).toHaveLength(EPISODES);
    expect(index.info.generated?.physics?.declared.frictionRange.high).toBe(PHYSICS.frictionRange.high);
  });

  /**
   * The predicate reads the simulator's state, not the plan's intent.
   *
   * The same scene, the same seed, the same plan: the only difference is whether the world answers
   * that the cup left the table. A mode that reported success for the plan here would be reporting a
   * plan rather than an outcome, which is the defect this mode exists to remove.
   */
  it('fails the episodes whose grasp the world says failed, even though the plan succeeded', async () => {
    const slipped = await generatePhysicalDemonstrations({ plan: plan(), episodes: EPISODES, seed: 7, session: fakeWorld({ lifts: false }) });
    const intended = generateDemonstrations({ plan: plan(), episodes: EPISODES, seed: 7 });
    expect(intended.success.succeeded).toBe(EPISODES);
    expect(slipped.success.succeeded).toBe(0);
    expect(slipped.graspFailures).toBe(EPISODES);
  });

  it('writes the same rows in both modes, so one gate reads either dataset', async () => {
    const kinematic = generateDemonstrations({ plan: plan(), episodes: EPISODES, seed: 7 });
    const scene = plan();
    const inside = interiorInWorld(scene, 'drawer', 0.05);
    if (inside === null) throw new Error('the scene names no drawer interior');
    const physics = await generatePhysicalDemonstrations({ plan: scene, episodes: EPISODES, seed: 7, session: fakeWorld({ lifts: true, place: inside.centre }) });
    const rowsOf = (episodes: typeof kinematic.episodes | typeof physics.episodes): DatasetEpisodeRows[] =>
      episodes.map((episode) => ({
        index: episode.index,
        timestamps: episode.frames.map((frame) => frame.timestamp),
        states: episode.frames.map((frame) => frame.state),
        actions: episode.frames.map((frame) => frame.action),
        cup: episode.frames.map((frame) => frame.cup),
        drawer: episode.frames.map((frame) => frame.drawer),
        success: episode.frames.map((frame) => frame.success),
      }));
    const shape = (rows: readonly DatasetEpisodeRows[]): unknown => ({
      episodes: rows.length,
      frames: rows[0]?.states.length,
      stateWidth: rows[0]?.states[0]?.length,
      actionWidth: rows[0]?.actions[0]?.length,
      cupWidth: rows[0]?.cup[0]?.length,
      timestamps: rows[0]?.timestamps.length,
    });
    expect(shape(rowsOf(physics.episodes))).toEqual(shape(rowsOf(kinematic.episodes)));
  });
});
