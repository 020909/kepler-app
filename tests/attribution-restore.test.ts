// @vitest-environment node
/**
 * The snapshot one second before the divergence, and the restore checked against the log.
 *
 * The hash is the whole test: a restore that returns a state the log does not carry is a different
 * episode, and every ablation run from it would measure a world nobody was in. The failing case is
 * therefore as important as the passing one, and it is asserted by name.
 */
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readStepLogFrame, restoreAndVerify, snapshotBeforeDivergence } from '../src/main/attribution/restore.ts';
import type { StepLogFrame } from '../src/main/sim/step-log.ts';

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-restore-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

function hashOf(qpos: readonly number[]): string {
  return createHash('sha256').update(JSON.stringify(qpos)).digest('hex');
}

/** A run at 100 Hz whose joint steps at 4.12 s, with every frame's state hash as the worker writes it. */
const LOG: readonly StepLogFrame[] = Array.from({ length: 600 }, (_, index) => {
  const t = Number((index / 100).toFixed(3));
  const qpos = [0.1 * Math.sin(t) + (t >= 4.12 ? 0.4 : 0)];
  return { t, qpos, qvel: [0.1 * Math.cos(t)], hash: hashOf(qpos) };
});

describe('the snapshot before a divergence', () => {
  it('picks the last frame at or before t_div minus one second', () => {
    const pick = snapshotBeforeDivergence(LOG, 4.12);
    expect(pick.ok).toBe(true);
    if (!pick.ok) return;
    expect(pick.point.t).toBe(3.12);
    expect(pick.point.frame).toBe(312);
    expect(pick.point.hash).toBe(hashOf([0.1 * Math.sin(3.12)]));
    expect(pick.sentence).toContain('3.120');
  });

  it('refuses a log that starts after the instant it would have to restore', () => {
    const pick = snapshotBeforeDivergence(LOG.slice(500), 4.12);
    expect(pick.ok).toBe(false);
    expect(pick.sentence).toContain('starts after the instant');
  });

  it('refuses an empty log instead of restoring nothing', () => {
    expect(snapshotBeforeDivergence([], 1).ok).toBe(false);
  });
});

describe('restoring to that snapshot', () => {
  it('passes when the restored hash matches the log', async () => {
    const pick = snapshotBeforeDivergence(LOG, 4.12);
    const check = await restoreAndVerify(pick, async (point) => ({ hash: hashOf(point.qpos) }));
    expect(check.ok).toBe(true);
    expect(check.restored).toBe(check.logged);
    expect(check.sentence).toContain('matches the log');
  });

  it('fails and names both hashes when the machine comes back in a different state', async () => {
    const pick = snapshotBeforeDivergence(LOG, 4.12);
    const check = await restoreAndVerify(pick, async () => ({ hash: hashOf([9.9]) }));
    expect(check.ok).toBe(false);
    expect(check.sentence).toContain('cannot be recreated');
    expect(check.sentence).toContain(check.logged);
  });
});

describe('reading a step log', () => {
  it('reads frames, and refuses a line that is not one', async () => {
    const file = path.join(workspace, 'run.jsonl');
    await writeFile(file, LOG.slice(0, 3).map((frame) => JSON.stringify(frame)).join('\n'));
    const frames = await readStepLogFrame(file);
    expect(frames).toHaveLength(3);

    await writeFile(file, `${JSON.stringify(LOG[0])}\n{"kind":"episode"}\n`);
    await expect(readStepLogFrame(file)).rejects.toThrow(/line 2 is JSON but not a frame/);
  });
});
