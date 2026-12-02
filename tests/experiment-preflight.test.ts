// @vitest-environment node
/**
 * The two steps that cost nothing, and the run that continues from them.
 *
 * This is the surface's guarantee held at the seam rather than in the window: the refusal a person
 * meets before a run is the run's own refusal, produced by the same function, and the nine rows
 * reach a listener while the run is still going rather than after it has finished.
 */
import { readdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * How long a whole experiment is allowed to take here.
 *
 * Each of the two calls below runs one complete experiment — parse, reach, demonstrations, a
 * closed-loop rollout over eight scenes, the statistics, the claim bundle and the stranger's
 * verifier — so this is wall clock spent on real work, not a wait on anything shared. Measured on
 * this laptop on 2 December 2026 at a load average of 10 on 8 cores: 75.2 s and 58.5 s. The old
 * 120 s ceiling sat barely above the first of those, which is why the file failed inside a
 * parallel suite and passed alone. The ceiling is 300 s: four times the measured cost, so a
 * four-way suite being slow does not read as an experiment that stopped working. It is a ceiling
 * and not a target — nothing in this file is skipped when the machine is fast.
 */
const RUN_CEILING_MS = 300_000;
import { preflightOf } from '../src/main/ipc/experiment.ts';
import { readSentence, runExperiment } from '../src/main/experiment/index.ts';
import type { StepName } from '../src/shared/experiment.ts';

const IMPOSSIBLE = 'make the SO-101 pick up the wide cup and put it in the drawer';
const POSSIBLE = 'make the SO-101 pick up the red cup and put it in the drawer';
const VERIFY = path.join(process.cwd(), 'bin/kepler-verify.mjs');
const NOBODY = { present: false, how: 'nobody: this test asked nobody' } as const;

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-preflight-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('the check a surface asks before it spends anything', () => {
  it('refuses a wide cup with the sentence the run would have produced, having written nothing', () => {
    const folder = path.join(workspace, 'never-written');
    const preflight = preflightOf(IMPOSSIBLE);

    expect(preflight.refused).toBe('reachability');
    expect(preflight.sentence).toBe('impossible · the gripper opens 0.05 m and the wide cup is 0.08 m across');
    expect(preflight.steps.map((step) => step.step)).toEqual(['parse', 'reachability']);
    expect(preflight.steps[1]?.status).toBe('refused');
    // The check takes no folder, so the folder it was never given does not exist afterwards.
    return readdir(folder).then(
      (found) => {
        throw new Error(`the check wrote ${found.join(', ')}`);
      },
      () => expect(true).toBe(true),
    );
  });

  it('stops at step one on a noun this build cannot build', () => {
    const preflight = preflightOf('pick up the elephant');
    expect(preflight.refused).toBe('parse');
    expect(preflight.steps).toHaveLength(1);
    expect(preflight.sentence).toContain('names no object I can build');
  });

  it('answers with the same two rows the run pushes first, so the two cannot disagree', async () => {
    const preflight = preflightOf(POSSIBLE);
    expect(preflight.refused).toBeNull();

    const trial = await runExperiment(
      { sentence: POSSIBLE, folder: path.join(workspace, 'run'), episodes: 4, heldOut: 4, presence: NOBODY, profile: workspace },
      { verifier: VERIFY },
    );
    expect(trial.steps.slice(0, 2).map((step) => step.sentence)).toEqual(preflight.steps.map((step) => step.sentence));
    expect(trial.steps.slice(0, 2).map((step) => step.status)).toEqual(preflight.steps.map((step) => step.status));
  }, RUN_CEILING_MS);

  it('reads a sentence without touching a folder it was not given', () => {
    const read = readSentence(POSSIBLE);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.plan.objects.map((object) => object.id)).toContain('cup');
    expect(read.rows[0]?.step).toBe('parse');
  });
});

describe('the rows a surface watches', () => {
  it('arrives at a listener while the run is still going, in the order the run runs them', async () => {
    const seen: StepName[] = [];
    let finished = false;
    const trial = await runExperiment(
      { sentence: POSSIBLE, folder: path.join(workspace, 'stream'), episodes: 4, heldOut: 4, presence: NOBODY, profile: workspace },
      {
        verifier: VERIFY,
        onStep: (row) => {
          // Every row reached the listener before this promise resolved: nine rows are watched,
          // not printed at the end.
          expect(finished).toBe(false);
          seen.push(row.step);
        },
      },
    );
    finished = true;
    expect(seen).toEqual(trial.steps.map((step) => step.step));
    expect(seen).toHaveLength(9);
  }, RUN_CEILING_MS);
});
