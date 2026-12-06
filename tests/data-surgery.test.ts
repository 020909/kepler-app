// @vitest-environment node
/**
 * Dataset surgery is a plan, not a rewrite.
 *
 * The generated Python is run here for its `--help` and dry run only: those paths must work with no
 * LeRobot installed and must write nothing. The real `--apply` path is intentionally not run in this
 * suite, because it would need LeRobot and a dataset; the script's own source is checked for the
 * LeRobot calls it would make.
 */
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { planSurgery, planTrimScript, surgeryReceipt } from '../src/main/data/surgery.ts';

const made: string[] = [];

async function folder(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  made.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

const PYTHON = (() => {
  for (const command of ['python3', 'python']) {
    const answer = spawnSync(command, ['--version'], { encoding: 'utf8' });
    if (answer.status === 0) return command;
  }
  return null;
})();

describe('planTrimScript', () => {
  it('embeds the plan as data and generates a LeRobot writer with an undo sentence', () => {
    const plan = planTrimScript({
      source: '/data/pusht',
      target: '/data/pusht-trimmed',
      episodes: [3, 1, 3],
      trimStart: 2,
      trimEnd: 4,
    });
    expect(plan.episodes).toEqual([1, 3]);
    expect(plan.scriptName).toBe('pusht-trimmed-trim.py');
    expect(plan.command).toBe('python3 pusht-trimmed-trim.py --apply');
    expect(plan.script).toContain('from lerobot.datasets.lerobot_dataset import LeRobotDataset');
    expect(plan.script).toContain('destination.add_frame(frame)');
    expect(plan.script).toContain('destination.save_episode()');
    expect(plan.script).toContain('source folder is read-only');
    expect(plan.script).toContain('# UNDO: The source is untouched.');
    expect(plan.script).toContain('refusing to write without --apply');
    expect(plan.undo).toContain('delete the derivative folder /data/pusht-trimmed');
  });

  it('refuses floats, negative trims, the same folder and a target inside the source', () => {
    const base = { source: '/data/pusht', target: '/data/pusht-trimmed', episodes: [0], trimStart: 1, trimEnd: 1 };
    expect(() => planTrimScript({ ...base, trimStart: 1.5 })).toThrow(/whole number/);
    expect(() => planTrimScript({ ...base, trimEnd: -1 })).toThrow(/whole number/);
    expect(() => planTrimScript({ ...base, episodes: [0.5] })).toThrow(/whole episode/);
    expect(() => planTrimScript({ ...base, episodes: [] })).toThrow(/at least one episode/);
    expect(() => planTrimScript({ ...base, target: base.source })).toThrow(/cannot be the source/);
    expect(() => planTrimScript({ ...base, target: '/data/pusht/inside' })).toThrow(/inside the source/);
    expect(() => planTrimScript({ ...base, source: '/data/pusht-trimmed/inner' })).toThrow(/cannot be inside the derivative|source folder cannot/);
    expect(() => planTrimScript({ ...base, trimStart: 0, trimEnd: 0 })).toThrow(/at least one frame/);
  });

  it.skipIf(PYTHON === null)('runs --help with no LeRobot, and its dry run refuses and writes nothing', async () => {
    const dir = await folder('kepler-surgery-');
    const source = path.join(dir, 'pusht');
    const target = path.join(dir, 'pusht-trimmed');
    const script = path.join(dir, 'trim.py');
    const plan = planTrimScript({ source, target, episodes: [0, 2], trimStart: 1, trimEnd: 2 });
    await writeFile(script, plan.script, 'utf8');

    const help = spawnSync(PYTHON as string, [script, '--help'], { encoding: 'utf8' });
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('--apply');
    expect(help.stdout).toMatch(/source is never\s+modified/);

    const dry = spawnSync(PYTHON as string, [script], { encoding: 'utf8' });
    expect(dry.status).toBe(3);
    expect(dry.stderr).toContain('refusing to write without --apply');
    const printed = JSON.parse(dry.stdout) as { applied: boolean; plan: { source: string; target: string; episodes: number[] } };
    expect(printed.applied).toBe(false);
    expect(printed.plan).toMatchObject({ source, target, episodes: [0, 2] });
    // Dry run is a read: neither folder is created.
    expect(await readdir(target).catch(() => 'missing')).toBe('missing');
    expect(await readdir(source).catch(() => 'missing')).toBe('missing');
  });
});

describe('planSurgery', () => {
  it('previews deletion through LeRobot’s own editor, with exact episodes and a receipt', () => {
    const at = new Date('2026-12-06T12:00:00.000Z');
    const plan = planSurgery({ source: '/data/pusht', episodes: [4, 2, 4], now: at });
    expect(plan.target).toBe('/data/pusht-without-2');
    expect(plan.episodes).toEqual([2, 4]);
    expect(plan.script).toBe('');
    expect(plan.command).toContain('--operation.type=delete_episodes');
    expect(plan.command).toContain('--operation.episode_indices=[2, 4]');
    expect(plan.provenance).toMatchObject({
      format: 'kepler-surgery-v1',
      source: '/data/pusht',
      target: '/data/pusht-without-2',
      episodes: [2, 4],
      trimStart: 0,
      trimEnd: 0,
      scriptSha256: null,
      createdAt: '2026-12-06T12:00:00.000Z',
    });
    expect(plan.provenance.deleteCommand).toContain('lerobot-edit-dataset');
    expect(plan.receipt).toMatchObject({ source: '/data/pusht', target: '/data/pusht-without-2', episodes: [2, 4], at: '2026-12-06T12:00:00.000Z' });
    expect(plan.sentence).toContain('source is untouched');
    expect(plan.undo).toContain('delete the derivative folder');
  });

  it('previews a trim with a generated script, a hash and the exact trims', async () => {
    const dir = await folder('kepler-surgery-');
    const source = path.join(dir, 'pusht');
    const target = path.join(dir, 'trimmed');
    const plan = planSurgery({ source, episodes: [1, 3], trimStart: 2, trimEnd: 5, target });
    expect(plan.script).toContain('from lerobot.datasets.lerobot_dataset import LeRobotDataset');
    expect(plan.script).toContain(`"trim_start": 2`);
    expect(plan.script).toContain(`"trim_end": 5`);
    expect(plan.provenance.scriptSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(plan.provenance.deleteCommand).toBeNull();
    expect(plan.receipt).toMatchObject({ source, target, episodes: [1, 3], trimStart: 2, trimEnd: 5 });
    expect(plan.command).toContain('trimmed-trim.py --apply');
    // Planning does not create the source or the derivative.
    expect(await readdir(source).catch(() => 'missing')).toBe('missing');
    expect(await readdir(target).catch(() => 'missing')).toBe('missing');
  });

  it('files a receipt with the timestamp it is given, not the plan’s', async () => {
    const plan = planSurgery({ source: '/data/pusht', episodes: [0], now: new Date('2026-12-06T12:00:00.000Z') });
    const receipt = surgeryReceipt(plan, new Date('2026-12-07T09:30:00.000Z'));
    expect(receipt.at).toBe('2026-12-07T09:30:00.000Z');
    expect(receipt.source).toBe('/data/pusht');
    expect(receipt.target).toBe('/data/pusht-without-1');
    expect(receipt.undo).toContain('source is untouched');
  });

  it('refuses a trim that names no episodes, an empty surgery, and a custom deletion target', () => {
    expect(() => planSurgery({ source: '/data/pusht', trimStart: 1, trimEnd: 1 })).toThrow(/names the episodes to copy/);
    expect(() => planSurgery({ source: '/data/pusht' })).toThrow(/Name episodes to delete/);
    expect(() => planSurgery({ source: '/data/pusht', episodes: [0], target: '/elsewhere' })).toThrow(/LeRobot's own version folder/);
  });
});
