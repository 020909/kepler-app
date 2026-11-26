// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readBisect } from '../src/main/bisect/index.ts';
import {
  bisectLine,
  bisectOf,
  boundaryAt,
  flippedBetween,
  pairingOf,
  rowsOf,
  type BisectMember,
} from '../src/shared/bisect.ts';

let root = '';

/** An evaluation file in the shape LeRobot writes, with one row per episode. */
async function evaluation(name: string, outcomes: readonly (boolean | null)[], extra: readonly number[] = []): Promise<string> {
  const perEpisode = [...outcomes, ...extra.map(() => null)].map((success, episode) =>
    success === null ? { episode_index: episode } : { episode_index: episode, success },
  );
  await writeFile(path.join(root, name), JSON.stringify({ per_episode: perEpisode }), 'utf8');
  return name;
}

function member(label: string, successes: readonly (boolean | null)[]): BisectMember {
  return {
    label,
    file: `${label}.json`,
    episodes: successes.map((success, episode) => ({ episode, success, rollouts: 1 })),
  };
}

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'kepler-bisect-'));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('the pairing is checked before any flip is counted', () => {
  it('holds when every member scores the same episodes in the same order', () => {
    const pairing = pairingOf([member('r3', [true, false]), member('r4', [false, false])]);
    expect(pairing.ok).toBe(true);
    expect(pairing.sentence).toContain('2 episodes, paired at every one of 2 members');
  });

  it('breaks when a member scored fewer episodes, and says how many it never ran', () => {
    const pairing = pairingOf([member('r3', [true, false, true]), member('r4', [false, false])]);
    expect(pairing.ok).toBe(false);
    expect(pairing.sentence).toContain('r4 does not score the pinned sequence');
    expect(pairing.sentence).toContain('1 of 3 episodes it did not run');
  });

  it('breaks when the same episodes arrive in a different order, which is silent in a rate', () => {
    const reordered: BisectMember = {
      label: 'r4',
      file: 'r4.json',
      episodes: [
        { episode: 1, success: false, rollouts: 1 },
        { episode: 0, success: false, rollouts: 1 },
      ],
    };
    const pairing = pairingOf([member('r3', [true, false]), reordered]);
    expect(pairing.ok).toBe(false);
    expect(pairing.sentence).toContain('in a different order');
  });

  it('refuses a bisect over a broken pairing rather than reporting a flip from it', () => {
    const report = bisectOf([member('r3', [true, true]), member('r4', [false])]);
    expect(report.flip).toBeNull();
    expect(report.refusal).toContain('the pairing does not hold');
  });
});

describe('the bisect names the first pair that flipped, and the episodes', () => {
  it('finds the boundary and only the episodes that changed across it', () => {
    const report = bisectOf([member('r3', [true, true, false]), member('r4', [true, false, false]), member('r5', [false, false, false])]);
    expect(report.flip).toEqual({ left: 'r3', right: 'r4', episodes: [1] });
    expect(bisectLine(report)).toBe('flipped between r3 and r4 \u00b7 1 episode');
  });

  it('reports the first boundary even when a later pair flips more', () => {
    const report = bisectOf([member('a', [true, true, true]), member('b', [true, true, false]), member('c', [false, false, false])]);
    /** a→b flips one episode and b→c flips three; the bisect reports the earlier boundary. */
    expect(report.flip?.left).toBe('a');
    expect(report.flip?.right).toBe('b');
    expect(report.flip?.episodes).toEqual([2]);
  });

  it('does not count an unknown outcome as a flip', () => {
    const report = bisectOf([member('r3', [true, null]), member('r4', [false, false])]);
    expect(flippedBetween(member('r3', [true, null]), member('r4', [false, false]))).toEqual([0]);
    expect(report.flip?.episodes).toEqual([0]);
  });

  it('says so when nothing flips rather than inventing a boundary', () => {
    const report = bisectOf([member('r3', [true]), member('r4', [true])]);
    expect(report.flip).toBeNull();
    expect(report.refusal).toContain('no outcome flips across 2 members');
    expect(bisectLine(report)).toContain('no outcome flips');
  });

  it('refuses a single member, because a flip needs a pair to happen between', () => {
    expect(bisectOf([member('r3', [true])]).refusal).toContain('one member is not a bisect');
  });
});

describe('the rows are the evidence for the sentence', () => {
  it('draws the pinned sample with both sides and the rule where it broke', () => {
    const report = bisectOf([member('r3', [true, true, false, true]), member('r4', [true, false, false, true])]);
    const rows = rowsOf(report);
    expect(rows.map((row) => row.episode)).toEqual([0, 1, 2, 3]);
    expect(rows.map((row) => row.flipped)).toEqual([false, true, false, false]);
    expect(boundaryAt(rows)).toBe(1);
  });

  it('has no rule to draw when nothing flipped, and still shows the last pair', () => {
    const rows = rowsOf(bisectOf([member('r3', [true, false]), member('r4', [true, false])]));
    expect(rows).toHaveLength(2);
    expect(boundaryAt(rows)).toBe(-1);
  });

  it('has no rows for a single member', () => {
    expect(rowsOf(bisectOf([member('r3', [true])]))).toEqual([]);
  });
});

describe('reading a bisect off the record', () => {
  it('reads each member from its own evaluation and finds the flip', async () => {
    const before = await evaluation('before.json', [true, true, true, true]);
    const after = await evaluation('after.json', [false, true, true, true]);
    const report = await readBisect({
      root,
      members: [
        { label: 'r3.1', file: before },
        { label: 'r3.2', file: after },
      ],
    });
    expect(report.pairing.ok).toBe(true);
    expect(report.flip).toEqual({ left: 'r3.1', right: 'r3.2', episodes: [0] });
    expect(bisectLine(report)).toBe('flipped between r3.1 and r3.2 \u00b7 1 episode');
  });

  it('counts the rollouts behind each cell, which is the tick count a row prints', async () => {
    const twice = await evaluation('twice.json', [true, true]);
    const report = await readBisect({ root, members: [{ label: 'r3', file: twice }] });
    expect(report.members[0]?.episodes[0]?.rollouts).toBe(1);
  });

  it('refuses a member with no per-episode outcomes instead of treating it as a failure on every episode', async () => {
    await writeFile(path.join(root, 'empty.json'), JSON.stringify({ aggregated: {} }), 'utf8');
    const report = await readBisect({
      root,
      members: [
        { label: 'r3', file: 'before.json' },
        { label: 'r4', file: 'empty.json' },
      ],
    });
    expect(report.flip).toBeNull();
    expect(report.refusal).toContain('r4 cannot take part');
    expect(report.refusal).toContain('holds no per_episode list');
  });

  it('reads a file that is not there as a refusal naming the member', async () => {
    const report = await readBisect({ root, members: [{ label: 'r9', file: 'missing.json' }] });
    expect(report.refusal).toContain('r9 cannot take part');
  });
});
