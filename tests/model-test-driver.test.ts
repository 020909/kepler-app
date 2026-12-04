// @vitest-environment node
/**
 * Kepler's driver around `lerobot-eval` (K31 Task 1.3, ENG-A1 as amended by the outside review).
 *
 * This Mac cannot install LeRobot 0.7.0 (it needs PyTorch 2.7+, which has no Intel-mac wheel), so
 * the driver runs here against a stand-in with the same call shape (`fixtures/model-test/fake-lerobot`):
 * eval_main → run_one(task) → eval_policy(n_episodes) → per_episode with seeds. The real wheel is
 * exercised on Kaggle by the M1 checkpoint run.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.join(__dirname, '..');
const DRIVER = path.join(ROOT, 'sim', 'kepler_lerobot_eval.py');
const FAKE = path.join(ROOT, 'fixtures', 'model-test', 'fake-lerobot');

interface Row {
  label: string;
  task_group: string;
  task_id: number;
  episode: number;
  seed: number;
  success: boolean;
  sum_reward: number;
  video: string | null;
}

function drive(env: Record<string, string>, args: string[]): { code: number | null; stderr: string; rows: Row[] } {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-driver-'));
  const rows = path.join(folder, 'rows.jsonl');
  const run = spawnSync('python3', [DRIVER, `--output_dir=${path.join(folder, 'out')}`, ...args], {
    env: { ...process.env, PYTHONPATH: FAKE, KEPLER_ROWS: rows, ...env },
    encoding: 'utf8',
  });
  let text = '';
  try {
    text = readFileSync(rows, 'utf8');
  } catch {
    text = '';
  }
  const parsed = text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as Row);
  return { code: run.status, stderr: run.stderr, rows: parsed };
}

describe('the LeRobot driver', () => {
  it('writes one row per episode with its task and seed, which eval_info.json no longer carries', () => {
    const { code, rows } = drive({ KEPLER_LABEL: 'a' }, ['--eval.n_episodes=4', '--seed=1000']);
    expect(code).toBe(0);
    expect(rows).toHaveLength(8);
    const keys = rows.map((row) => `${row.task_group}/${String(row.task_id)}/${String(row.seed)}`);
    expect(new Set(keys).size).toBe(8);
    expect(rows.filter((row) => row.task_id === 1).map((row) => row.seed)).toEqual([1000, 1001, 1002, 1003]);
    expect(rows.every((row) => row.label === 'a')).toBe(true);
  });

  it('puts every episode on video, past the ten LeRobot stops at', () => {
    const { rows } = drive({}, ['--eval.n_episodes=12', '--seed=1000']);
    expect(rows.filter((row) => row.task_id === 0).every((row) => row.video !== null)).toBe(true);
    expect(rows.find((row) => row.task_id === 0 && row.episode === 11)?.video).toMatch(/eval_episode_11\.mp4$/);
  });

  it("offsets LIBERO's initial states with the seed, so a round replays nothing an earlier round ran", () => {
    const first = drive({ KEPLER_EPISODE_OFFSET: '0' }, ['--eval.n_episodes=3', '--seed=1000']).rows;
    const second = drive({ KEPLER_EPISODE_OFFSET: '3' }, ['--eval.n_episodes=3', '--seed=1003']).rows;
    const whole = drive({ KEPLER_EPISODE_OFFSET: '0' }, ['--eval.n_episodes=6', '--seed=1000']).rows;
    const summary = (rows: Row[]) => rows.map((row) => [row.task_id, row.episode, row.seed, row.sum_reward, row.success]);
    /** sum_reward is the initial state the stand-in started from: two rounds equal one long run. */
    expect(summary([...first, ...second]).sort()).toEqual(summary(whole).sort());
  });

  it('refuses to run on any LeRobot but the pinned one', () => {
    const { code, stderr, rows } = drive({ FAKE_LEROBOT_VERSION: '0.6.1' }, ['--eval.n_episodes=2']);
    expect(code).not.toBe(0);
    expect(stderr).toMatch(/LeRobot 0\.6\.1 is installed and this driver is written for 0\.7\.0/);
    expect(rows).toHaveLength(0);
  });

  it('refuses to run with nowhere to write the episodes', () => {
    const run = spawnSync('python3', [DRIVER, '--eval.n_episodes=2'], {
      env: { ...process.env, PYTHONPATH: FAKE, KEPLER_ROWS: '' },
      encoding: 'utf8',
    });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toMatch(/KEPLER_ROWS names no file/);
  });
});
