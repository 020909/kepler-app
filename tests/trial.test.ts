// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readTrial } from '../src/main/trial/index.ts';
import {
  ARM_LETTER,
  countsOf,
  halfRun,
  labelOf,
  planOf,
  resolved,
  trialLine,
  verdictOf,
  type TrialRow,
  type TrialState,
} from '../src/shared/trial.ts';

let root = '';

async function evaluation(name: string, outcomes: readonly (boolean | null)[]): Promise<string> {
  const perEpisode = outcomes.map((success, episode) =>
    success === null ? { episode_index: episode } : { episode_index: episode, success },
  );
  await writeFile(path.join(root, name), JSON.stringify({ per_episode: perEpisode }), 'utf8');
  return name;
}

function state(id: string): TrialState {
  return { id, label: `state ${id}` };
}

function row(id: string, candidate: boolean | null, baseline: boolean | null): TrialRow {
  return {
    state: state(id),
    cells: [
      { arm: 'candidate', success: candidate },
      { arm: 'baseline', success: baseline },
    ],
  };
}

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'kepler-trial-'));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('the trial interleaves the arms, so drift is shared', () => {
  it('runs the candidate first on even states and the baseline first on odd ones', () => {
    const plan = planOf([state('0'), state('1'), state('2')]);
    expect(plan.map((one) => `${one.state.id}:${one.arm}`)).toEqual([
      '0:candidate',
      '0:baseline',
      '1:baseline',
      '1:candidate',
      '2:candidate',
      '2:baseline',
    ]);
  });
});

describe('the arm is hidden until the outcome is scored', () => {
  it('wears a letter while blind and its arm once revealed', () => {
    const cell = { arm: 'candidate' as const, success: true };
    expect(labelOf(cell, false)).toBe(ARM_LETTER.candidate);
    expect(labelOf(cell, false)).not.toBe('cand');
    expect(labelOf(cell, true)).toBe('cand');
    expect(labelOf({ arm: 'baseline', success: false }, true)).toBe('base');
  });

  it('resolves only when both arms have an outcome, and hatches a half-run row', () => {
    expect(resolved(row('0', true, false))).toBe(true);
    expect(resolved(row('0', true, null))).toBe(false);
    expect(halfRun(row('0', true, null))).toBe(true);
    expect(halfRun(row('0', null, null))).toBe(false);
  });
});

describe('the statistic is the discordant pairs, because the rest carry no information', () => {
  it('counts where the arms agreed and where they did not, and excludes half-run rows', () => {
    const counts = countsOf([row('0', true, false), row('1', true, true), row('2', false, false), row('3', true, null)]);
    expect(counts).toEqual({ pairs: 3, candidateOnly: 1, baselineOnly: 0, both: 1, neither: 1, halfRun: 1 });
  });

  it('reports an exact McNemar p over the discordant pairs', () => {
    /** Seven states the candidate won and one the baseline won: exact two-tailed p = 2 * P(X <= 1 | 8). */
    const rows = [
      ...Array.from({ length: 7 }, (_, at) => row(`c${at}`, true, false)),
      row('b0', false, true),
      ...Array.from({ length: 4 }, (_, at) => row(`n${at}`, false, false)),
    ];
    const verdict = verdictOf(countsOf(rows));
    expect(verdict.discordant).toBe(8);
    expect(verdict.p).toBeCloseTo(0.0703, 3);
    expect(verdict.delta).toBeCloseTo(6 / 12, 5);
    expect(verdict.sentence).toContain('the candidate won more of the states the arms disagreed on');
  });

  it('says nothing distinguishes the arms when they never disagreed', () => {
    const verdict = verdictOf(countsOf([row('0', true, true), row('1', false, false)]));
    expect(verdict.p).toBeNull();
    expect(verdict.sentence).toContain('no disagreement');
  });

  it('has nothing to test when no state has both arms scored', () => {
    const verdict = verdictOf(countsOf([row('0', true, null)]));
    expect(verdict.p).toBeNull();
    expect(verdict.sentence).toContain('no state has both arms scored');
  });
});

describe('reading a trial off two evaluations', () => {
  it('pairs the same episodes across the two arms and counts the disagreements', async () => {
    const candidate = await evaluation('cand.json', [true, true, true, false, true]);
    const baseline = await evaluation('base.json', [true, false, true, false, false]);
    const report = await readTrial({ root, sample: 'libero', arms: { candidate, baseline } });

    expect(report.refusal).toBeNull();
    expect(report.counts.pairs).toBe(5);
    expect(report.counts.candidateOnly).toBe(2);
    expect(report.counts.baselineOnly).toBe(0);
    expect(report.counts.both).toBe(2);
    expect(report.verdict.discordant).toBe(2);
    expect(report.line).toContain('5 of 5');
  });

  it('marks a state one arm scored and the other did not as a half-run row rather than a failure', async () => {
    const candidate = await evaluation('cand2.json', [true, true, true]);
    const baseline = await evaluation('base2.json', [true, false]);
    const report = await readTrial({ root, sample: 'libero', arms: { candidate, baseline } });

    expect(report.rows).toHaveLength(3);
    expect(report.rows[2]?.cells[1]?.success).toBeNull();
    expect(report.counts.halfRun).toBe(1);
    expect(report.counts.pairs).toBe(2);
  });

  it('names the arm that cannot be read, rather than reporting an empty trial', async () => {
    await writeFile(path.join(root, 'empty.json'), JSON.stringify({ aggregated: {} }), 'utf8');
    const report = await readTrial({
      root,
      sample: 'libero',
      arms: { candidate: 'cand.json', baseline: 'empty.json' },
    });
    expect(report.refusal).toContain('the baseline arm cannot be read');
    expect(report.refusal).toContain('holds no per_episode list');
  });

  it('plans the interleaving from the states the pair actually holds', async () => {
    const candidate = await evaluation('cand3.json', [true, false]);
    const baseline = await evaluation('base3.json', [false, false]);
    const report = await readTrial({ root, sample: 'libero', arms: { candidate, baseline } });
    expect(report.plan).toEqual([
      { state: '0', arm: 'candidate' },
      { state: '0', arm: 'baseline' },
      { state: '1', arm: 'baseline' },
      { state: '1', arm: 'candidate' },
    ]);
  });

  it('writes the head line the spec names', () => {
    expect(trialLine([row('0', true, false), row('1', false, false)], countsOf([row('0', true, false), row('1', false, false)]))).toBe(
      '2 of 2 \u00b7 paired \u00b7 2 disagreements or shared failures',
    );
  });
});
