// @vitest-environment node
/**
 * The two halves of a rollout that can be checked without running one: the command the surface
 * prints, and what the application accepts as a take afterwards.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rolloutArgv } from '../src/shared/rollout.ts';
import { parseTake, readTakes } from '../src/main/rollout/index.ts';

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-takes-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

const take = (episode: number, success: boolean): string =>
  JSON.stringify({
    episode,
    seed: 1000 + episode,
    env: 'gym_pusht/PushT-v0',
    policy: 'scripted',
    success,
    coverage: success ? 0.98 : 0.31,
    steps: 2,
    reward: success ? 1 : 0,
    states: [
      [1, 2, 3, 4, 5],
      [1, 2, 3, 4, 5],
    ],
    actions: [
      [0, 1],
      [1, 0],
    ],
  });

describe('the command', () => {
  it('names the interpreter, the runner, and every argument in order', () => {
    expect(
      rolloutArgv({ python: '/venv/bin/python', repoRoot: '/repo', episodes: 10, seed: 1000, policy: 'scripted', out: '/takes' }),
    ).toEqual([
      '/venv/bin/python',
      '/repo/sim/rollout.py',
      '--episodes',
      '10',
      '--seed',
      '1000',
      '--policy',
      'scripted',
      '--out',
      '/takes',
    ]);
  });

  it('states the step limit only when one was asked for', () => {
    const argv = rolloutArgv({ python: 'py', repoRoot: '/r', episodes: 1, seed: 2, policy: 'zero', out: '/t', maxSteps: 50 });
    expect(argv.slice(-2)).toEqual(['--max-steps', '50']);
  });

  it('names the config when the controller has one, because a gain is not a constant', () => {
    const argv = rolloutArgv({ python: 'py', repoRoot: '/r', episodes: 1, seed: 2, policy: 'expert', out: '/t', config: '/c/expert.json' });
    expect(argv.slice(-2)).toEqual(['--config', '/c/expert.json']);
  });
});

describe('the take', () => {
  it('reads one back with the fields a screen draws', () => {
    const parsed = parseTake(take(3, true), '/takes/episode-0003.json');
    expect(parsed.episode).toBe(3);
    expect(parsed.success).toBe(true);
    expect(parsed.coverage).toBeCloseTo(0.98);
    expect(parsed.states).toHaveLength(2);
    expect(parsed.actions[1]).toEqual([1, 0]);
  });

  it('refuses a file that is not a take, by name', () => {
    expect(() => parseTake('{ not json', '/takes/episode-0001.json')).toThrow('episode-0001.json is not JSON');
    expect(() => parseTake('{"episode":1}', '/takes/episode-0002.json')).toThrow('has no states');
    expect(() => parseTake('{"steps":2}', '/takes/episode-0009.json')).toThrow('names no episode');
  });

  it('reads a directory in episode order and ignores a half written file', async () => {
    await writeFile(path.join(workspace, 'episode-0001.json'), take(1, false));
    await writeFile(path.join(workspace, 'episode-0000.json'), take(0, true));
    await writeFile(path.join(workspace, 'episode-0002.json.part'), '{"episode":2}');
    const takes = await readTakes(workspace);
    expect(takes.map((entry) => entry.episode)).toEqual([0, 1]);
    expect(takes[0]?.success).toBe(true);
  });

  it('answers an empty directory with nothing rather than an error', async () => {
    expect(await readTakes(path.join(workspace, 'absent'))).toEqual([]);
  });
});
