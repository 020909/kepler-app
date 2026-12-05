/**
 * K31: a team's shared results. One engineer shares a finished test into a shared folder (videos
 * left home); a teammate's Kepler lists it beside their own, scores it, and compares their
 * checkpoint against it on the same starts. A half-copied result is never listed.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { KaggleModelTests } from '../src/main/model-test/kaggle-eval.ts';
import { readKernelSources } from '../src/main/model-test/kernel.ts';
import { compareModelTests, scoreRun } from '../src/main/model-test/score.ts';
import { mergeWithTeam, readTeamFolder, setTeamFolder, shareResult, teamResults } from '../src/main/team/index.ts';

const ROOT = path.join(__dirname, '..');

function machine(at: string) {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-team-machine-'));
  let tick = 0;
  return new KaggleModelTests({
    storeFile: path.join(folder, 'model-tests.json'),
    book: new AttemptBook({ file: path.join(folder, 'attempts.db') }),
    username: async () => 'nobody',
    driverFor: () => {
      throw new Error('no Kaggle here');
    },
    inspect: () => {
      throw new Error('no Hub here');
    },
    sources: () => readKernelSources(path.join(ROOT, 'sim')),
    outputRoot: () => path.join(folder, 'out'),
    now: () => new Date(new Date(at).getTime() + 61_000 * tick++),
  });
}

const trials = (rate: number, salt: string) =>
  Array.from({ length: 30 }, (_, i) => {
    let h = 2166136261;
    for (const c of `${salt}-${String(i)}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return { task: 'pick-cube', seed: 1000 + i, success: ((h >>> 0) % 1000) / 1000 < rate };
  });

describe('team results', () => {
  it('remembers the team folder and refuses one that is not there', async () => {
    const userData = mkdtempSync(path.join(tmpdir(), 'kepler-team-user-'));
    expect(await readTeamFolder(userData)).toBeNull();
    await expect(setTeamFolder(userData, '/no/such/team/folder')).rejects.toThrow(/not a folder/);
    await expect(setTeamFolder(userData, 'relative/team')).rejects.toThrow(/absolute/);
    const team = mkdtempSync(path.join(tmpdir(), 'kepler-team-'));
    await setTeamFolder(userData, team);
    expect(await readTeamFolder(userData)).toBe(team);
    await setTeamFolder(userData, null);
    expect(await readTeamFolder(userData)).toBeNull();
  });

  it("shares a result without videos, and a teammate scores and compares against it", async () => {
    const team = mkdtempSync(path.join(tmpdir(), 'kepler-team-'));
    const alice = machine('2026-12-05T06:00:00Z');
    const bob = machine('2026-12-05T07:00:00Z');
    const old = await alice.recordReal({ modelName: 'step 10000', taskSet: 'pick-cube', seed: 1000, trials: trials(0.3, 'old') });
    /** A video beside the rows stays home. */
    mkdirSync(path.join(old.folder!, 'runs', 'a', 'videos'), { recursive: true });
    writeFileSync(path.join(old.folder!, 'runs', 'a', 'videos', 'eval_episode_0.mp4'), Buffer.alloc(4096, 1));
    const shared = await shareResult(old, team, 'alice', new Date('2026-12-05T06:30:00Z'));
    expect(shared.shared).toEqual({ by: 'alice', at: '2026-12-05T06:30:00.000Z' });
    expect(existsSync(path.join(shared.folder!, 'kepler_episodes.json'))).toBe(true);
    expect(existsSync(path.join(shared.folder!, 'runs', 'a', 'videos', 'eval_episode_0.mp4'))).toBe(false);

    const listed = await teamResults(team);
    expect(listed.map((one) => one.id)).toEqual([old.id]);
    expect(listed[0]!.line).toMatch(/· shared by alice$/);
    expect(listed[0]!.kaggle).toBeNull();
    expect((await scoreRun(listed[0]!.folder!)).episodes).toBe(30);

    const mine = await bob.recordReal({ modelName: 'step 20000', taskSet: 'pick-cube', seed: 1000, trials: trials(0.8, 'new') });
    const merged = mergeWithTeam(await bob.list(), listed);
    expect(merged.map((one) => one.id)).toEqual([mine.id, old.id]);
    /** Alice's own list does not show her result twice. */
    expect(mergeWithTeam(await alice.list(), listed).map((one) => one.id)).toEqual([old.id]);

    const answer = await compareModelTests({ folder: listed[0]!.folder! }, { folder: mine.folder! });
    expect(answer.ok).toBe(true);
    if (answer.ok) expect(answer.pairs).toBe(30);
  });

  it('replaces an earlier copy whole and never lists a half-copied one', async () => {
    const team = mkdtempSync(path.join(tmpdir(), 'kepler-team-'));
    const alice = machine('2026-12-05T06:00:00Z');
    const run = await alice.recordReal({ modelName: 'step 10000', taskSet: 'pick-cube', seed: 1000, trials: trials(0.5, 'x') });
    await shareResult(run, team, 'alice', new Date('2026-12-05T06:30:00Z'));
    await shareResult(run, team, 'alice', new Date('2026-12-05T06:40:00Z'));
    expect((await teamResults(team)).map((one) => one.shared.at)).toEqual(['2026-12-05T06:40:00.000Z']);
    mkdirSync(path.join(team, 'results', `.${run.id}.99.part`), { recursive: true });
    mkdirSync(path.join(team, 'results', 'not-a-result'), { recursive: true });
    expect((await teamResults(team)).length).toBe(1);
    expect(readdirSync(path.join(team, 'results')).filter((name) => name.endsWith('.part'))).toHaveLength(1);
  });

  it('refuses an unfinished test and an unsafe name', async () => {
    const team = mkdtempSync(path.join(tmpdir(), 'kepler-team-'));
    const run = await machine('2026-12-05T06:00:00Z').recordReal({ modelName: 'x', taskSet: 'pick-cube', seed: 1000, trials: trials(0.5, 'y') });
    await expect(shareResult({ ...run, state: 'running' }, team, 'alice')).rejects.toThrow(/Only a finished test/);
    await expect(shareResult(run, team, 'alice; rm -rf ~')).rejects.toThrow(/Name who is sharing/);
    await expect(shareResult({ ...run, id: '../escape' }, team, 'alice')).rejects.toThrow(/not a test id/);
  });
});
