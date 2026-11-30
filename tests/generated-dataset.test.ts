import os from 'node:os';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
// @vitest-environment node
//
// The node environment, not jsdom: hyparquet-writer checks `instanceof Uint8Array` on the bytes it
// encodes, and an encoder from jsdom's realm hands it an array from the other realm, so every
// string column fails with "expected Uint8Array value, got object". The surface test beside this
// one builds its index in memory for the same reason — there is no parquet in it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditDataset } from '../src/main/audit/index.ts';
import { generateDemonstrations, rowsOf, VARIATION, type GenerationReport } from '../src/main/generate/index.ts';
import { readDatasetIndex, verifyDataset } from '../src/main/lerobot/index.ts';
import { writeGeneratedDataset } from '../src/main/lerobot/write.ts';
import { planFromSentence, type ScenePlan } from '../src/shared/scene.ts';
import type { DatasetEpisodeRows, GeneratedProvenance } from '../src/shared/lerobot.ts';
import { SO101_JOINTS } from '../src/renderer/src/stations/spatial/so101.ts';

const SENTENCE = 'a table, a drawer and a red cup. pick up the red cup and put it in the drawer.';
const EPISODES = 12;
const ROOT = path.join(os.tmpdir(), `kepler-generated-${process.pid}`);

function plan(): ScenePlan {
  const reading = planFromSentence(SENTENCE);
  if (reading.plan === null) throw new Error(`refused: ${reading.refusal?.sentence}`);
  return reading.plan;
}

function provenance(generated: GenerationReport, label: string): GeneratedProvenance {
  const seed = generated.seed;
  return {
    kind: 'generated',
    generator: 'kepler/demonstrate',
    generatorVersion: 1,
    sampling: 'scripted-kinematic',
    controller: 'pick-place/1',
    seed,
    episodes: generated.episodes.length,
    state: 'commanded pose, no dynamics, no contact',
    scene: {
      sentence: label,
      planHash: 'b3:test',
      mjcfHash: null,
      assumed: generated.assumed,
      warnings: generated.warnings,
    },
    variation: generated.coverage.map((coverage) => ({
      name: coverage.axis.name,
      unit: coverage.axis.unit === 'rad' ? 'rad' : 'm',
      low: coverage.axis.low,
      high: coverage.axis.high,
      observedLow: coverage.observedLow,
      observedHigh: coverage.observedHigh,
      strataHit: coverage.strataHit,
      strata: coverage.strata,
    })),
    success: generated.success,
    reach: generated.reach,
  };
}

async function writeAt(folder: string, rows: readonly DatasetEpisodeRows[], label: GeneratedProvenance): Promise<string> {
  await writeGeneratedDataset({
    root: folder,
    robotType: 'so101',
    task: SENTENCE,
    fps: 30,
    jointNames: SO101_JOINTS.map((joint) => joint.name),
    episodes: rows,
    provenance: label,
  });
  return folder;
}

let generated: GenerationReport;
let other: GenerationReport;
let generatedRows: readonly DatasetEpisodeRows[] = [];
let datasetRoot = '';

beforeAll(async () => {
  generated = generateDemonstrations({ plan: plan(), episodes: EPISODES, seed: 41 });
  other = generateDemonstrations({ plan: plan(), episodes: EPISODES, seed: 42 });
  generatedRows = generated.episodes.map(rowsOf);
  datasetRoot = await writeAt(path.join(ROOT, 'dataset'), generatedRows, provenance(generated, SENTENCE));
});

afterAll(async () => {
  const { rm } = await import('node:fs/promises');
  await rm(ROOT, { recursive: true, force: true });
});

describe('the episodes a sentence produces', () => {
  it('is the same run twice for the same seed, and a different run for a different one', () => {
    const again = generateDemonstrations({ plan: plan(), episodes: EPISODES, seed: 41 });
    expect(again.episodes[5]?.frames[60]).toEqual(generated.episodes[5]?.frames[60]);
    expect(other.episodes[5]?.frames[60]).not.toEqual(generated.episodes[5]?.frames[60]);
  });

  it('covers every tenth of every declared axis, which is the membership sentence', () => {
    expect(generated.coverage).toHaveLength(3 + VARIATION.start.length);
    for (const coverage of generated.coverage) {
      expect(coverage.strataHit).toBe(VARIATION.strata);
      expect(coverage.observedLow).toBeGreaterThanOrEqual(coverage.axis.low - 1e-9);
      expect(coverage.observedHigh).toBeLessThanOrEqual(coverage.axis.high + 1e-9);
    }
  });

  it('draws no two episodes from the same initial state', () => {
    const keys = new Set(generated.episodes.map((episode) => episode.start.map((value) => value.toFixed(6)).join(',')));
    expect(keys.size).toBe(EPISODES);
  });

  it('labels every episode with the scene’s own predicate, and every joint moves', () => {
    expect(generated.success).toEqual({ succeeded: EPISODES, total: EPISODES });
    for (const episode of generated.episodes) {
      for (let joint = 0; joint < 6; joint += 1) {
        const values = new Set(episode.frames.map((frame) => (frame.state[joint] ?? 0).toFixed(6)));
        expect(values.size).toBeGreaterThan(1);
      }
    }
  });

  it('never asks the arm for a pose its limits do not allow', () => {
    for (const episode of generated.episodes) {
      for (const frame of episode.frames) {
        SO101_JOINTS.forEach((joint, at) => {
          const value = frame.state[at] ?? 0;
          if (joint.limit === null) return;
          expect(value).toBeGreaterThanOrEqual(joint.limit.lower - 1e-6);
          expect(value).toBeLessThanOrEqual(joint.limit.upper + 1e-6);
        });
      }
    }
  });
});

describe('the dataset on disk', () => {
  it('reads back through the product’s own reader, and the label comes with it', async () => {
    const index = await readDatasetIndex(datasetRoot);
    expect(index.episodes).toHaveLength(EPISODES);
    expect(index.info.totalFrames).toBe(EPISODES * 120);
    expect(index.info.fps).toBe(30);
    expect(index.info.generated).not.toBeNull();
    expect(index.info.generated?.sampling).toBe('scripted-kinematic');
    expect(index.info.generated?.controller).toBe('pick-place/1');
    expect(index.info.generated?.seed).toBe(41);
    expect(index.info.generated?.scene.assumed.length).toBeGreaterThanOrEqual(3);
  });

  it('verifies every total its own info.json claims', async () => {
    const verified = await verifyDataset(datasetRoot);
    expect(verified.checks.filter((check) => !check.ok)).toEqual([]);
  });

  it('passes every quality check the build already has', async () => {
    const audit = await auditDataset({ root: datasetRoot });
    expect(audit.episodes).toBe(EPISODES);
    expect(audit.frames).toBe(EPISODES * 120);
    expect(audit.flags).toEqual([]);
    // The one check that cannot run says so rather than counting as a pass.
    expect(audit.byKind.resolution).toBe(0);
  });

  it('is refused when a generated dataset cannot name its seed', async () => {
    const broken = path.join(ROOT, 'broken');
    await writeAt(broken, generatedRows, provenance(generated, SENTENCE));
    const infoPath = path.join(broken, 'meta/info.json');
    const info = JSON.parse(await readFile(infoPath, 'utf8')) as { kepler: Record<string, unknown> };
    delete info.kepler['seed'];
    await writeFile(infoPath, JSON.stringify(info));
    await expect(readDatasetIndex(broken)).rejects.toThrow(/kepler\.seed/);
  });
});

describe('a gate that can fail, over the same columns', () => {
  it('flags a frozen arm in generated data, so a clean run is a measurement rather than silence', async () => {
    const frozen = generatedRows.map((episode, at) => {
      if (at !== 3) return episode;
      const states = episode.states.map((state) => [...state]);
      const actions = episode.actions.map((action) => [...action]);
      for (let frame = 60; frame <= 63; frame += 1) {
        states[frame] = [...(states[59] as number[])];
        actions[frame] = [...(actions[59] as number[])];
      }
      return { ...episode, states, actions };
    });
    const folder = await writeAt(path.join(ROOT, 'frozen'), frozen, provenance(generated, SENTENCE));
    const audit = await auditDataset({ root: folder });
    expect(audit.byKind.stall).toBeGreaterThan(0);
    const flag = audit.flags.find((candidate) => candidate.kind === 'stall');
    expect(flag?.episode).toBe(3);
    expect(flag?.detail).toContain('the same state and the same action');
  });
});
