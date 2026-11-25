// @vitest-environment node
/**
 * Reading a run's takes back from its folder.
 *
 * The record keeps the last take, so a panel opened mid run needs this to be complete. The two
 * refusals matter as much as the list: a folder that is gone and a folder that is empty are
 * different facts, and a reader that shows both as "no takes" is a reader that lies once.
 */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { Launcher } from '../src/main/launch/index.ts';

let workspace: string;
let book: AttemptBook;
let launcher: Launcher;

const take = (episode: number): string =>
  JSON.stringify({
    episode,
    seed: 1000 + episode,
    env: 'gym_pusht/PushT-v0',
    policy: 'expert',
    params: { contact: 65 },
    success: false,
    coverage: 0.2 + episode / 100,
    bestCoverage: 0.3,
    steps: 300,
    reward: 0.2,
    states: [],
    actions: [],
  });

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-attempt-takes-'));
  book = new AttemptBook({ file: path.join(workspace, 'attempts.db') });
  launcher = new Launcher({ book });
});

afterEach(async () => {
  book.close();
  await rm(workspace, { recursive: true, force: true });
});

const plan = (attemptId: string, out: string) => ({
  attemptId,
  argv: ['/usr/bin/false', 'sim/rollout.py', '--episodes', '2', '--out', out],
  cwd: workspace,
  configFile: path.join(workspace, 'sim/rollout.py'),
});

describe('an attempt', () => {
  it('reads its takes back in episode order, even mid run', async () => {
    const out = path.join(workspace, 'takes');
    await mkdir(out, { recursive: true });
    await writeFile(path.join(out, 'episode-0001.json'), take(1));
    await writeFile(path.join(out, 'episode-0000.json'), take(0));
    book.plan(plan('run-a', out));

    const takes = await launcher.takes('run-a');
    expect(takes.map((entry) => entry.episode)).toEqual([0, 1]);
    expect(takes[0]?.coverage).toBeCloseTo(0.2);
  });

  it('refuses by name when the folder is gone', async () => {
    const out = path.join(workspace, 'never-written');
    book.plan(plan('run-b', out));
    await expect(launcher.takes('run-b')).rejects.toThrow('the takes folder for run-b is gone');
  });

  it('says when an attempt names no folder at all', async () => {
    book.plan({ ...plan('run-c', ''), argv: ['/usr/bin/false', 'sim/rollout.py'] });
    await expect(launcher.takes('run-c')).rejects.toThrow('names no take folder');
  });

  it('answers an existing but empty folder with nothing, which is a different fact', async () => {
    const out = path.join(workspace, 'empty');
    await mkdir(out, { recursive: true });
    book.plan(plan('run-d', out));
    expect(await launcher.takes('run-d')).toEqual([]);
  });
});
