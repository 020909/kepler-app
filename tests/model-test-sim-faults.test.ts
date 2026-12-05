// @vitest-environment node
/**
 * Simulator faults on PushT (K31 Task 1.6).
 *
 * The audit runs here against the real gym-pusht 0.1.8 in the repository's `.venv` (no torch
 * needed): episodes are reset on fixed seeds and stepped with the agent holding still, which is
 * exactly when a block that moves was moved by the simulator. Teleports are rare in pymunk, so they
 * are tested on synthetic logs.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditSimFaults, firstFault, withoutFaults } from '../src/main/model-test/sim-faults.ts';

const ROOT = path.join(__dirname, '..');
const VENV_PYTHON = path.join(ROOT, '.venv', 'bin', 'python');
const hasPushT =
  existsSync(VENV_PYTHON) && spawnSync(VENV_PYTHON, ['-c', 'import gym_pusht'], { encoding: 'utf8' }).status === 0;

describe('the PushT audit, on the real simulator', () => {
  it.skipIf(!hasPushT)('logs every episode and flags exactly the seeds that spawned the agent inside the T', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-audit-'));
    const script = [
      'import sys, json',
      `sys.path.insert(0, ${JSON.stringify(path.join(ROOT, 'sim'))})`,
      'import kepler_audit_pusht',
      `kepler_audit_pusht.install(${JSON.stringify(path.join(folder, 'audit', 'a'))})`,
      'import gymnasium as gym, gym_pusht, numpy as np',
      "env = gym.make('gym_pusht/PushT-v0', obs_type='state')",
      'u = env.unwrapped',
      'overlapping = []',
      'for seed in range(60):',
      '    env.reset(seed=seed)',
      '    if min(s.point_query(u.agent.position).distance for s in u.block.shapes) < 14: overlapping.append(seed)',
      '    for _ in range(3): env.step(np.array(u.agent.position))',
      'env.reset(seed=999)',
      'print(json.dumps(overlapping))',
    ].join('\n');
    const run = spawnSync(VENV_PYTHON, ['-c', script], { encoding: 'utf8' });
    expect(run.status, run.stderr).toBe(0);
    const expected = JSON.parse(run.stdout.trim().split('\n').at(-1)!) as number[];

    const audit = await auditSimFaults(folder);
    expect(audit.checked).toBe(true);
    expect(audit.episodes).toBe(61);
    expect(audit.faults.filter((fault) => fault.kind === 'spawn-overlap').map((fault) => fault.seed)).toEqual(expected);
    expect(expected.length).toBeGreaterThan(0);
    expect(audit.line).toBe(`${String(expected.length)} simulator fault${expected.length === 1 ? '' : 's'}`);
  });
});

describe('reading audit logs', () => {
  it('flags a teleport: the T jumps with the agent touching it at neither end', () => {
    const fault = firstFault(
      [
        { t: 'reset', seed: 7, gap: 80 },
        { t: 'step', i: 1, gap: 70, moved: 0, contact: false },
        { t: 'step', i: 2, gap: 70, moved: 34.2, contact: false },
      ],
      7,
    );
    expect(fault).toMatchObject({ kind: 'teleport', step: 2 });
    expect(fault?.sentence).toBe('Seed 7: the T jumped 34 px at step 2 with the agent not touching it.');
  });

  it('does not flag a big push the agent made, or a light graze at reset', () => {
    expect(firstFault([{ t: 'reset', seed: 1, gap: 14.5 }, { t: 'step', i: 1, gap: 15, moved: 40, contact: true }], 1)).toBeNull();
  });

  it('says the check was not run when there are no logs, never that there were no faults', async () => {
    const audit = await auditSimFaults(mkdtempSync(path.join(tmpdir(), 'kepler-no-audit-')));
    expect(audit.checked).toBe(false);
    expect(audit.line).toBe('Simulator check not run');
  });

  it('gives the score without the flagged episodes beside the one as run', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-faults-'));
    mkdirSync(path.join(folder, 'audit', 'a'), { recursive: true });
    writeFileSync(path.join(folder, 'audit', 'a', 'pusht-1000.jsonl'), `${JSON.stringify({ t: 'reset', seed: 1000, gap: 3 })}\n`);
    writeFileSync(path.join(folder, 'audit', 'a', 'pusht-1001.jsonl'), `${JSON.stringify({ t: 'reset', seed: 1001, gap: 90 })}\n`);
    const audit = await auditSimFaults(folder);
    const rows = [
      { seed: 1000, success: false },
      { seed: 1001, success: true },
    ];
    expect(withoutFaults(rows, audit)).toEqual({ successes: 1, episodes: 1, removed: 1, removedFailures: 1 });
    expect(audit.sentence).toMatch(/score is given both with and without them/);
  });

  /**
   * The first real run (5 Dec 2026) came back with no audit: LeRobot 0.7.0 steps PushT in worker
   * processes, which the driver's patch never reached. The job now installs the audit from
   * sitecustomize, so a spawned worker records its episodes too.
   */
  it.skipIf(!hasPushT)('records episodes made in a spawned worker process', () => {
    const work = mkdtempSync(path.join(tmpdir(), 'kepler-audit-work-'));
    const kernel = readFileSync(path.join(ROOT, 'sim', 'kepler_model_test_kernel.py'), 'utf8');
    const site = /SITECUSTOMIZE = '''([\s\S]*?)'''/.exec(kernel)?.[1];
    expect(site).toBeDefined();
    writeFileSync(path.join(work, 'sitecustomize.py'), site!);
    copyFileSync(path.join(ROOT, 'sim', 'kepler_audit_pusht.py'), path.join(work, 'kepler_audit_pusht.py'));
    const audit = path.join(work, 'audit', 'a');
    const script = [
      'import multiprocessing as mp',
      'def child():',
      '    import gymnasium as gym, gym_pusht',
      "    env = gym.make('gym_pusht/PushT-v0', obs_type='pixels_agent_pos')",
      '    env.reset(seed=7)',
      '    env.step(env.action_space.sample())',
      '    env.close()',
      "if __name__ == '__main__':",
      "    process = mp.get_context('spawn').Process(target=child)",
      '    process.start(); process.join()',
      '    raise SystemExit(process.exitcode)',
    ].join('\n');
    writeFileSync(path.join(work, 'spawn_child.py'), script);
    const run = spawnSync(VENV_PYTHON, [path.join(work, 'spawn_child.py')], {
      encoding: 'utf8',
      cwd: work,
      env: { ...process.env, PYTHONPATH: work, KEPLER_AUDIT_DIR: audit },
    });
    expect(run.status, run.stderr).toBe(0);
    const lines = readFileSync(path.join(audit, 'pusht-7.jsonl'), 'utf8').trim().split('\n');
    expect(JSON.parse(lines[0]!).t).toBe('reset');
    expect(lines.length).toBeGreaterThanOrEqual(2);
  });
});
