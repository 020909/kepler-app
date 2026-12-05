// @vitest-environment node
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readCache, readDatasets, readHistory, readOutputs, scanAdoption } from '../src/main/adoption/index.ts';
import {
  STAYS_LOCAL,
  foundNothing,
  progressLine,
  progressShare,
  summaryLine,
  visibleRows,
} from '../src/shared/adoption.ts';
import { ADOPTION_FIXTURES } from '../src/renderer/src/stations/adopt/adopt-fixtures.ts';

let home: string;

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'kepler-adopt-'));
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

async function put(relative: string, contents = ''): Promise<string> {
  const target = path.join(home, relative);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, contents);
  return target;
}

describe('the shell history is read with each launcher\'s own grammar', () => {
  it('counts invocations, including zsh\'s extended format', async () => {
    await put(
      '.zsh_history',
      [
        ': 1699999999:0;lerobot-train --policy.type=act',
        ': 1700000000:0;lerobot-record --dataset.repo_id=me/pusht',
        'lerobot-train --policy.type=diffusion',
        'python train.py --config x.yaml',
        'accelerate launch train.py',
        'ros2 topic list',
        'ls -la',
      ].join('\n'),
    );

    const reading = await readHistory(home);
    const byId = new Map(reading.rows.map((row) => [row.id, row]));
    expect(byId.get('shell-history/lerobot-train')?.label).toBe('2 invocations of lerobot-train');
    expect(byId.get('shell-history/lerobot-record')?.label).toBe('1 invocation of lerobot-record');
    expect(byId.get('shell-history/python train.py')).toBeDefined();
    expect(byId.get('shell-history/accelerate launch')).toBeDefined();
    expect(byId.get('shell-history/ros2')).toBeDefined();
    expect(reading.lines).toBe(7);
    expect(reading.skipped).toBeNull();
  });

  it('says how much of the history it left unread rather than implying it read it all', async () => {
    const lines = Array.from({ length: 40 }, (_, at) => `lerobot-train --seed ${at}`);
    await put('.zsh_history', lines.join('\n'));
    const reading = await readHistory(home, 10);
    expect(reading.skipped).toBe('read the last 10 of 40 lines in .zsh_history');
    expect(reading.lines).toBe(10);
  });

  it('returns nothing at all on a machine with no history, and says nothing about it', async () => {
    const reading = await readHistory(home);
    expect(reading.rows).toEqual([]);
    expect(reading.lines).toBe(0);
    expect(reading.skipped).toBeNull();
  });
});

describe('attempts are reconstructed from outputs/', () => {
  it('finds a config per attempt and stops at its bound', async () => {
    await put('work/outputs/train/2026-11-01/checkpoints/train_config.json', '{}');
    await put('work/outputs/train/2026-11-02/checkpoints/train_config.json', '{}');
    await put('work/outputs/train/2026-11-03/checkpoints/notes.txt', 'no config');
    const found = await readOutputs([path.join(home, 'work')]);
    expect(found.attempts).toBe(2);
    expect(found.skipped).toBeNull();
  });

  it('stops at the folder bound and says what it stopped at', async () => {
    for (let at = 0; at < 12; at += 1) {
      await put(`deep/a${at}/outputs/train/x/checkpoints/train_config.json`, '{}');
    }
    const found = await readOutputs([path.join(home, 'deep')], 5, 6);
    expect(found.skipped).toContain('stopped after 5 folders');
  });
});

describe('the cache is counted, never opened', () => {
  it('counts model and dataset folders', async () => {
    await mkdir(path.join(home, '.cache/huggingface/hub/models--lerobot--act'), { recursive: true });
    await mkdir(path.join(home, '.cache/huggingface/hub/datasets--kepler--pusht'), { recursive: true });
    const cache = await readCache(home);
    expect(cache.models).toBe(1);
    expect(cache.datasets).toBe(1);
  });
});

describe('the datasets a first launch can open', () => {
  it('finds a folder by the one file that makes it a dataset, and reads what is in it', async () => {
    await put(
      'work/kepler-datasets/pusht/meta/info.json',
      JSON.stringify({ total_episodes: 206, total_tasks: 1 }),
    );
    await put('work/kepler-datasets/pusht/data/chunk-000/file-000.parquet', '');
    // A folder that looks like a dataset and is not one: no info, so it is not found.
    await put('work/not-a-dataset/meta/other.json', '{}');

    const found = await readDatasets([home]);
    expect(found.datasets).toHaveLength(1);
    expect(found.datasets[0]).toMatchObject({ name: 'pusht', episodes: 206, tasks: 1 });
    expect(found.datasets[0]!.root).toBe(path.join(home, 'work/kepler-datasets/pusht'));
    expect(found.skipped).toBeNull();
  });

  it('lists three and counts the rest rather than turning a first launch into an inventory', async () => {
    for (const name of ['one', 'two', 'three', 'four']) {
      await put(`d/${name}/meta/info.json`, JSON.stringify({ total_episodes: 10, total_tasks: 2 }));
    }
    const found = await readDatasets([home]);
    expect(found.datasets).toHaveLength(3);
    expect(found.total).toBe(4);
    expect(found.skipped).toBe('listed 3 of 4 datasets found');
  });

  it('says when the walk stopped, because a bound is coverage and not silence', async () => {
    for (const name of ['a', 'b', 'c', 'd', 'e']) await mkdir(path.join(home, `x/${name}/y`), { recursive: true });
    const found = await readDatasets([home], 2, 4);
    expect(found.skipped).toContain('stopped after 2 folders');
  });

  it('carries the folder on the row, so the surface can offer the one useful thing to do', async () => {
    await put('lab/pusht/meta/info.json', JSON.stringify({ total_episodes: 206, total_tasks: 1 }));
    const report = await scanAdoption({ home, repository: null, now: '2026-11-25T00:00:00Z' });
    const row = report.rows.find((candidate) => candidate.source === 'datasets');
    expect(row).toBeDefined();
    expect(row!.openRoot).toBe(path.join(home, 'lab/pusht'));
    expect(row!.label).toBe('206 episodes · 1 task · pusht');
    expect(row!.inference).toContain('read from your own disk');
    // The progress line names this source like every other, so a scan that found a dataset says so
    // before it hands over rather than presenting a finished list with no account of the read.
    expect(report.progress.map((entry) => entry.id)).toContain('datasets');
    expect(report.progress.find((entry) => entry.id === 'datasets')!.detail).toBe('1 datasets');
  });
});

describe('the whole scan', () => {
  it('settles every source, and reports the skips beside the findings', async () => {
    await put('.zsh_history', 'lerobot-train --a\nlerobot-train --b');
    await put('work/outputs/train/one/checkpoints/train_config.json', '{}');
    await put('repo/pyproject.toml', '[project]\nname = "lerobot-lab"\ndependencies = ["lerobot>=0.1"]');

    const report = await scanAdoption({ home, repository: path.join(home, 'repo'), now: '2026-11-25T00:00:00Z' });
    expect(report.progress.every((entry) => entry.state === 'done' || entry.state === 'skipped')).toBe(true);
    expect(report.historyLines).toBe(2);
    const ids = report.rows.map((row) => row.id);
    expect(ids).toContain('shell-history/lerobot-train');
    expect(ids).toContain('outputs/attempts');
    expect(ids).toContain('repository/project');
    expect(report.scannedAt).toBe('2026-11-25T00:00:00Z');
  });

  it('never opens shell history when asked for none, as the app asks (beta)', async () => {
    await put('.zsh_history', 'lerobot-train --a\nlerobot-train --b');
    const report = await scanAdoption({ home, repository: null, now: '2026-11-25T00:00:00Z', historyLines: 0 });
    expect(report.historyLines).toBe(0);
    expect(report.rows.some((row) => row.source === 'shell-history')).toBe(false);
    expect(report.progress.some((entry) => entry.id === 'shell-history')).toBe(false);
    expect(report.skipped.join(' ')).not.toContain('history');
  });

  it('finds nothing on an empty machine and says so instead of inventing rows', async () => {
    const report = await scanAdoption({ home, repository: null, now: '2026-11-25T00:00:00Z' });
    expect(report.rows).toEqual([]);
    expect(foundNothing(report, [])).toBe(true);
    expect(summaryLine([])).toBe('nothing found on this machine');
  });
});

describe('a person removes a row and the inference with it', () => {
  const report = ADOPTION_FIXTURES.found;

  it('filters the report through the deletions', () => {
    const before = visibleRows(report, []);
    expect(before.length).toBe(report.rows.length);
    const after = visibleRows(report, ['outputs/attempts']);
    expect(after.length).toBe(before.length - 1);
    expect(after.some((row) => row.id === 'outputs/attempts')).toBe(false);
  });

  it('reports nothing left once every row is removed', () => {
    expect(foundNothing(report, report.rows.map((row) => row.id))).toBe(true);
    expect(foundNothing(report, ['shell-history/lerobot-train'])).toBe(false);
  });

  it('counts what is left in the line the surface prints', () => {
    expect(summaryLine(visibleRows(report, []))).toBe('6 things found, and none of them used yet');
    expect(
      summaryLine(visibleRows(report, ['model-cache/datasets', 'repository/project', 'outputs/attempts'])),
    ).toBe('3 things found, and none of them used yet');
  });
});

describe('the progress line names its source', () => {
  it('reads the source and its count while it runs, and the sources after', () => {
    const reading = [
      { id: 'repository' as const, label: 'reading the repository', detail: null, state: 'pending' as const, skipped: null },
      { id: 'shell-history' as const, label: 'reading shell history', detail: '4,102 lines', state: 'reading' as const, skipped: null },
      { id: 'model-cache' as const, label: 'reading the model cache', detail: null, state: 'pending' as const, skipped: null },
    ];
    expect(progressLine(reading)).toBe('reading shell history \u00b7 4,102 lines');
    expect(progressShare(reading)).toBeCloseTo(0.5 / 3, 5);

    const done = reading.map((entry) => ({ ...entry, state: 'done' as const }));
    expect(progressLine(done)).toBe('read everything this machine offers');
    expect(progressShare(done)).toBe(1);
  });

  it('says where the data went, in one sentence', () => {
    expect(STAYS_LOCAL).toBe('Nothing leaves this machine.');
  });
});
