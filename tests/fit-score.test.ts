// @vitest-environment node
/**
 * A checkpoint is measured by driving it, not by existing.
 *
 * A fit hands back a file; the result is two real arms over the same episodes, compared with the
 * product's own arithmetic. This drives that with a stand-in launcher that writes takes the way the
 * runner does, so what is asserted is the orchestration: the right argv for each arm, the baseline
 * before the learned arm, a refusal when the checkpoint is missing, and a refusal when an arm did
 * not finish — because a comparison against a run that did not happen is not a comparison.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AttemptRecord, LaunchPlan } from '../src/shared/attempt.ts';
import { scoreFit, type ScoreLauncher } from '../src/main/fit/score.ts';

let workspace: string;
let checkpoint: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-fit-score-'));
  checkpoint = path.join(workspace, 'checkpoint.json');
  await writeFile(checkpoint, '{"kind":"kepler-checkpoint"}\n');
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

const take = (episode: number, policy: string, coverage: number): string =>
  JSON.stringify({
    episode,
    seed: 1000,
    env: 'gym_pusht/PushT-v0',
    policy,
    success: false,
    coverage,
    bestCoverage: coverage,
    params: { torque_gain: policy === 'checkpoint' ? 60 : 40 },
    states: [[0, 0]],
    actions: [[0, 0]],
  });

const flag = (plan: LaunchPlan, name: string): string => plan.argv[plan.argv.indexOf(name) + 1] ?? '';

/** A launcher that writes the takes the runner would, on submit, and ends at once. */
function recorder(exit = 0): { launcher: ScoreLauncher; plans: LaunchPlan[] } {
  const plans: LaunchPlan[] = [];
  const launcher: ScoreLauncher = {
    submit(plan) {
      plans.push(plan);
      const out = flag(plan, '--out');
      const policy = flag(plan, '--policy');
      const episodes = Number(flag(plan, '--episodes'));
      mkdirSync(out, { recursive: true });
      for (let index = 0; index < episodes; index += 1) {
        const coverage = policy === 'checkpoint' ? 0.05 + index * 0.001 : 0.13 + index * 0.001;
        writeFileSync(path.join(out, `episode-${index}.json`), take(index, policy, coverage));
      }
      return { id: plan.attemptId, state: 'starting' } as unknown as AttemptRecord;
    },
    read: (attemptId) => ({ id: attemptId, state: 'exited', exitCode: exit }) as unknown as AttemptRecord,
  };
  return { launcher, plans };
}

const options = (launcher: ScoreLauncher, at = checkpoint) => ({
  launcher,
  python: '/usr/bin/python3',
  repoRoot: workspace,
  checkpoint: at,
  into: path.join(workspace, 'score'),
  episodes: 5,
  attemptId: (arm: string) => `score-test-${arm}`,
  runner: path.join(workspace, 'rollout.py'),
});

describe('measuring a checkpoint', () => {
  it('runs the arm it replaces first, then the checkpoint, over the same episodes and seed', async () => {
    const { launcher, plans } = recorder();
    const score = await scoreFit(options(launcher));

    expect(plans.map((plan) => flag(plan, '--policy'))).toEqual(['expert', 'checkpoint']);
    expect(flag(plans[1]!, '--checkpoint')).toBe(checkpoint);
    expect(plans[0]!.argv).not.toContain('--checkpoint');
    for (const plan of plans) {
      expect(flag(plan, '--episodes')).toBe('5');
      expect(flag(plan, '--seed')).toBe('1000');
    }
    expect(score.attempts).toEqual(['score-test-baseline', 'score-test-learned']);
    expect(score.baseline.policy).toBe('expert');
    expect(score.learned.policy).toBe('checkpoint');
    expect(score.baseline.config['torque_gain']).toBe(40);
    expect(score.learned.config['torque_gain']).toBe(60);
    expect(score.comparison.differing).toContain('torque_gain');
    expect(score.comparison.sentence.length).toBeGreaterThan(0);
  });

  it('refuses when the fit produced no checkpoint, naming the path', async () => {
    const { launcher } = recorder();
    const error = await scoreFit(options(launcher, path.join(workspace, 'missing.json'))).catch(
      (thrown: unknown) => thrown,
    );
    expect(String((error as Error).message)).toContain('no checkpoint at');
    expect(String((error as Error).message)).toContain('missing.json');
  });

  it('refuses when an arm did not finish rather than comparing a run to nothing', async () => {
    const { launcher } = recorder(2);
    const error = await scoreFit(options(launcher)).catch((thrown: unknown) => thrown);
    expect(String((error as Error).message)).toContain('did not finish');
    expect(String((error as Error).message)).toContain('exit 2');
  });
});
