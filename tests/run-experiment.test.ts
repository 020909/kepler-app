// @vitest-environment node
/**
 * The loop, end to end, in a temporary folder.
 *
 * These tests are about the order and the refusals rather than about the size of the number: a
 * hundred-episode run in a suite would be a suite that takes a minute to answer a question about
 * sequencing. What is asserted is that the nine steps happen in order, that an impossible task stops
 * at step two having spent nothing, that a predicate cannot be written after the result exists, and
 * that a claim signed by a person verifies under the stranger's own verifier.
 */
import { execFile } from 'node:child_process';
import { copyFile, cp, readFile, readdir, stat, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { STEPS } from '../src/shared/experiment.ts';
import { runExperiment } from '../src/main/experiment/index.ts';
import { SEAL_FILE, drawHeldOut, readSeal } from '../src/main/experiment/evaluate.ts';
import { parseSentence } from '../src/main/experiment/parse.ts';
import { readDatasetIndex } from '../src/main/lerobot/index.ts';
import { checkPlan } from '../src/main/experiment/reach.ts';
import { groupFailures } from '../src/main/experiment/failures.ts';
import { interiorInWorld } from '../src/shared/scene-compile.ts';
import type { HeldOutEpisode } from '../src/main/experiment/evaluate.ts';

const run = promisify(execFile);
const VERIFY = path.join(process.cwd(), 'bin/kepler-verify.mjs');

/** A person at the machine, standing in for the press that authorises a signature. */
const HUMAN = { present: true, how: 'the test that started this run' } as const;
const NOBODY = { present: false, how: 'nobody: this test asked nobody' } as const;

const SENTENCE = 'make the SO-101 pick up the red cup and put it in the drawer';

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-experiment-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

/** A record that keeps its rows in memory, which is what the transcript does in the application. */
function memoryRecord(): { rows: { kind: string; say: string }[]; append(row: { kind: string; say: string }): void } {
  const rows: { kind: string; say: string }[] = [];
  return {
    rows,
    append: (row) => {
      rows.push({ kind: row.kind, say: row.say });
    },
  };
}

/**
 * The training step, replaced in every run this file makes.
 *
 * The real one uploads a dataset and submits a GPU job. A test that reached it would spend somebody's
 * free tier to prove a sentence, so the port answers a refusal in its own words and the run carries on
 * to the number it can still honestly print — which is what the refusals here are about.
 */
const REFUSING_TRAINING = async () => ({
  status: 'refused' as const,
  sentence: 'training did not run: the service refused the job: the account holds its two batch GPU sessions',
  data: { reason: 'refused' },
  policyName: 'no checkpoint',
  checkpointHash: null,
  checkpointText: null,
  run: null,
  hours: null,
});

describe('the nine steps', () => {
  it('runs them in order and ends with a claim a stranger verifies', async () => {
    const record = memoryRecord();
    const trial = await runExperiment(
      { sentence: SENTENCE, folder: path.join(workspace, 'run'), episodes: 6, heldOut: 8, seed: 3, presence: HUMAN, profile: workspace },
      { record, verifier: VERIFY, training: REFUSING_TRAINING, now: () => new Date('2026-11-30T12:00:00.000Z') },
    );

    expect(trial.steps.map((step) => step.step)).toEqual([...STEPS]);
    expect(trial.stoppedAt).toBeNull();
    expect(trial.result).not.toBeNull();
    expect(trial.claim?.verified).toBe(true);
    expect(trial.claim?.verify).toContain('verdict');

    /**
     * And the verifier a stranger runs, from a folder holding the verifier and the one package it
     * imports and nothing else: no Kepler source, no Electron, no application.
     */
    const elsewhere = await mkdtemp(path.join(tmpdir(), 'kepler-nokepler-'));
    try {
      await copyFile(VERIFY, path.join(elsewhere, 'kepler-verify.mjs'));
      await cp(path.join(process.cwd(), 'node_modules/hash-wasm'), path.join(elsewhere, 'node_modules/hash-wasm'), { recursive: true });
      const outside = await run(process.execPath, [path.join(elsewhere, 'kepler-verify.mjs'), trial.claim?.bundle ?? ''], { cwd: elsewhere }).catch(
        (error: { stdout?: string }) => ({ stdout: error.stdout ?? '' }),
      );
      expect(String(outside.stdout)).toContain('verdict  ok');
    } finally {
      await rm(elsewhere, { recursive: true, force: true });
    }

    const answer = await run(process.execPath, [VERIFY, trial.claim?.bundle ?? ''], { cwd: process.cwd() }).catch(
      (error: { stdout?: string }) => ({ stdout: error.stdout ?? '' }),
    );
    expect(String(answer.stdout)).toContain('verdict  ok');

    const kinds = record.rows.map((row) => row.kind);
    expect(kinds[0]).toBe('run-start');
    expect(kinds[kinds.length - 1]).toBe('run-end');
    expect(record.rows.filter((row) => row.kind === 'operation' || row.kind === 'refusal')).toHaveLength(STEPS.length);
  }, 120_000);

  it('writes one row per step before the step result is used', async () => {
    const record = memoryRecord();
    await runExperiment(
      { sentence: SENTENCE, folder: path.join(workspace, 'run'), episodes: 4, heldOut: 4, seed: 3, presence: NOBODY, profile: workspace },
      { record, verifier: VERIFY, training: REFUSING_TRAINING },
    );
    const steps = record.rows.filter((row) => row.kind === 'operation' || row.kind === 'refusal');
    expect(steps[0]?.say.startsWith('parse')).toBe(true);
    expect(steps.every((row) => STEPS.some((name) => row.say.startsWith(name)))).toBe(true);
  }, 120_000);
});

describe('the refusals', () => {
  it('stops at the reachability check when the jaws cannot hold the object, and spends nothing', async () => {
    const folder = path.join(workspace, 'impossible');
    const trial = await runExperiment(
      { sentence: 'make the SO-101 pick up the wide cup and put it in the drawer', folder, episodes: 200, heldOut: 200, presence: NOBODY, profile: workspace },
      { verifier: VERIFY, training: REFUSING_TRAINING },
    );

    expect(trial.stoppedAt).toBe('reachability');
    expect(trial.steps.map((step) => step.step)).toEqual(['parse', 'reachability']);
    expect(trial.steps[1]?.sentence).toBe('impossible · the gripper opens 0.05 m and the wide cup is 0.08 m across');
    expect(trial.result).toBeNull();

    const written = await readdir(folder);
    expect(written).not.toContain('scene.mjcf');
    expect(written).not.toContain('dataset');
    expect(written).not.toContain('result.json');
    expect(written).not.toContain('claims');
  }, 60_000);

  it('refuses a sentence that names no object this build can build, at step one', async () => {
    const trial = await runExperiment({ sentence: 'pick up the elephant', folder: path.join(workspace, 'run'), presence: NOBODY, profile: workspace }, { verifier: VERIFY, training: REFUSING_TRAINING });
    expect(trial.stoppedAt).toBe('parse');
    expect(trial.steps).toHaveLength(1);
    expect(trial.steps[0]?.sentence).toContain('names no object I can build');
  }, 30_000);

  it('says why training did not run, and evaluates the untrained baseline instead', async () => {
    const trial = await runExperiment(
      { sentence: SENTENCE, folder: path.join(workspace, 'run'), episodes: 4, heldOut: 4, presence: NOBODY, profile: workspace },
      { verifier: VERIFY, training: REFUSING_TRAINING },
    );
    const training = trial.steps.find((step) => step.step === 'train');
    expect(training?.status).toBe('refused');
    expect(training?.sentence).toContain('training did not run');
    expect(trial.result?.policy.kind).toBe('untrained-baseline');
    expect(trial.result?.metric).toContain('untrained baseline');
    expect(trial.result?.environment.physicsStepped).toBe(false);
  }, 120_000);

  it('names the missing signature rather than claiming one', async () => {
    const trial = await runExperiment(
      { sentence: SENTENCE, folder: path.join(workspace, 'run'), episodes: 4, heldOut: 4, presence: NOBODY, profile: workspace },
      { verifier: VERIFY, training: REFUSING_TRAINING },
    );
    expect(trial.claim?.verified).toBe(false);
    expect(trial.claim?.verify).toContain('no person was at the machine');
    expect(trial.claim?.path).not.toBe('');
    expect(trial.sentence).toContain('stops at the signature');
  }, 120_000);
});

describe('the design, fixed before the result', () => {
  it('refuses an evaluation whose sealed design was edited after the seal', async () => {
    const folder = path.join(workspace, 'run');
    await runExperiment(
      { sentence: SENTENCE, folder, episodes: 4, heldOut: 4, presence: NOBODY, profile: workspace },
      { verifier: VERIFY, training: REFUSING_TRAINING },
    );
    const file = path.join(folder, SEAL_FILE);
    const seal = JSON.parse(await readFile(file, 'utf8')) as { predicate: { sentence: string } };
    seal.predicate.sentence = 'success is whatever the object ended up doing';
    await writeFile(file, `${JSON.stringify(seal, null, 2)}\n`);

    const reading = await readSeal(file, null, 'blake3-anything');
    expect(reading.ok).toBe(false);
    if (!reading.ok) expect(reading.sentence).toContain('digest disagrees with its own body');
  }, 120_000);

  it('refuses a design sealed for another scene', async () => {
    const folder = path.join(workspace, 'run');
    const trial = await runExperiment(
      { sentence: SENTENCE, folder, episodes: 4, heldOut: 4, presence: NOBODY, profile: workspace },
      { verifier: VERIFY, training: REFUSING_TRAINING },
    );
    const seal = JSON.parse(await readFile(path.join(folder, SEAL_FILE), 'utf8')) as { digest: string };
    const reading = await readSeal(path.join(folder, SEAL_FILE), seal.digest, 'blake3-a-different-scene');
    expect(reading.ok).toBe(false);
    if (!reading.ok) expect(reading.sentence).toContain('belongs to a different scene');
    expect(trial.result).not.toBeNull();
  }, 120_000);

  it('draws held-out scenes that the demonstration draw never used', async () => {
    const parsed = parseSentence(SENTENCE);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const held = drawHeldOut({ plan: parsed.plan, scenes: 12, seed: 5_000_003 });
    expect(held.episodes).toHaveLength(12);
    expect(new Set(held.episodes.map((episode) => episode.scene)).size).toBe(12);
    expect(holdOutIsDisjoint(held.episodes.map((episode) => episode.scene), 7)).toBe(true);
  }, 60_000);
});

/** Whether every held-out scene seed is clear of the block seeds a demonstration draw would use. */
function holdOutIsDisjoint(scenes: readonly number[], trainingSeed: number): boolean {
  const training = new Set<number>();
  for (let start = 0; start < 200; start += 10) training.add(trainingSeed + start * 7919);
  return scenes.every((scene) => !training.has(scene));
}

describe('the failures', () => {
  /**
   * The kinetic carry in this build's generator cannot miss, so a real draw reports no failures at
   * all — which is a fact about the simulator rather than about this step. The grouping is proved
   * here on outcomes constructed to fail, because a step that only ever reports "no failure" is a
   * step nobody has seen work.
   */
  it('groups failures by the geometry that refused them and ranks the groups', async () => {
    const parsed = parseSentence(SENTENCE);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const failed = (index: number, dx: number, dy: number): HeldOutEpisode => {
      const drawer = parsed.plan.objects.find((object) => object.id === 'drawer');
      const inside = interiorInWorld(parsed.plan, 'drawer', 0.04);
      const centre = inside?.centre ?? [0, 0, 0];
      const cup: [number, number, number] = [centre[0] + dx, centre[1] + dy, (drawer?.at[2] ?? 0) + 0.03];
      return {
        index,
        scene: 1000 + index,
        success: false,
        notRun: null,
        cupStart: [0.2, -0.1, 0.8],
        finalCup: cup,
        drawerOpen: 0.04,
        frames: Array.from({ length: 120 }, (_, frame) => ({
          cup: [centre[0] + (dx * frame) / 119, centre[1] + (dy * frame) / 119, cup[2]] as [number, number, number],
          drawer: 0.04,
          state: [0, 0, 0, 0, 0, -1.0],
        })),
      };
    };
    const groups = groupFailures(parsed.plan, [failed(0, 0.12, 0.0), failed(1, 0.11, 0.01), failed(2, 0.0, -0.14)]);

    expect(groups).toHaveLength(2);
    expect(groups[0]?.count).toBe(2);
    expect(groups[0]?.cause).toContain('past the container');
    expect(groups[1]?.count).toBe(1);
    expect(groups[0]?.example.frame).toBeGreaterThan(0);
    expect(groups[0]?.example.joint).toBeTruthy();
    expect(groups[0]?.example.cameraRecorded).toBe(false);
    expect(groups[0]?.example.detail).toContain('the inside is');
  }, 60_000);
});

describe('the claim', () => {
  it('pins seven things and says which environment it was measured in', async () => {
    const folder = path.join(workspace, 'run');
    const trial = await runExperiment(
      { sentence: SENTENCE, folder, episodes: 6, heldOut: 8, presence: HUMAN, profile: workspace },
      { verifier: VERIFY, training: REFUSING_TRAINING },
    );
    const claim = JSON.parse(await readFile(trial.claim?.path ?? '', 'utf8')) as { status: string; pins: { name: string }[]; missing: string[] };
    expect(claim.status).toBe('complete');
    expect(claim.pins.map((pin) => pin.name).sort()).toEqual(['checkpoint', 'design', 'evidence', 'policy', 'recompute', 'reference-set', 'rig']);
    expect(claim.missing).toHaveLength(0);

    const evidence = JSON.parse(await readFile(path.join(folder, 'result.json'), 'utf8')) as {
      environment: { kind: string; physicsStepped: boolean };
      rig: { kind: string };
    };
    expect(evidence.environment.kind).toBe('kinematic-simulation');
    expect(evidence.environment.physicsStepped).toBe(false);
    expect(evidence.rig.kind).toBe('simulated');
  }, 120_000);

  it('labels a generated dataset as generated wherever it appears', async () => {
    const folder = path.join(workspace, 'run');
    await runExperiment({ sentence: SENTENCE, folder, episodes: 4, heldOut: 4, presence: NOBODY, profile: workspace }, { verifier: VERIFY, training: REFUSING_TRAINING });
    /**
     * Read it back through the reader the rest of the product uses rather than through the JSON:
     * the point of the label is that a consumer meets it, and a test on the raw file would pass
     * while the reader dropped the block.
     */
    const index = await readDatasetIndex(path.join(folder, 'dataset'));
    expect(index.info.generated?.kind).toBe('generated');
    expect(index.info.generated?.controller).toBe('pick-place/1');
    expect(index.info.generated?.seed).toBe(7);
    expect(index.info.totalEpisodes).toBe(4);
    expect((await stat(path.join(folder, 'dataset/meta/info.json'))).size).toBeGreaterThan(0);
  }, 120_000);
});
