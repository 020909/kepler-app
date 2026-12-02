// @vitest-environment node
/**
 * The agent's attribution tool and the chain it starts.
 *
 * The tool's answer is a typed object because a surface places a marker and a table from it; the
 * chain's value is its order, so the tests assert what did *not* run: a proposal whose smoke test
 * fails never reaches the sealed comparison, and a coupled failure never proposes a fix at all.
 */
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { attributeFailure, attributionTools, ATTRIBUTE_FAILURE } from '../src/main/attribution/tool.ts';
import { proposeFix } from '../src/main/attribution/fix.ts';
import { smokeTest, SMOKE_STEPS } from '../src/main/attribution/smoke.ts';
import { attributeAndFix } from '../src/main/attribution/chain.ts';
import { firstDivergence } from '../src/main/attribution/align.ts';
import type { StepLogFrame } from '../src/main/sim/step-log.ts';

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-attribution-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

const hashOf = (qpos: readonly number[]): string => createHash('sha256').update(JSON.stringify(qpos)).digest('hex');

function log(jumpAt: number | null): StepLogFrame[] {
  return Array.from({ length: 600 }, (_, index) => {
    const t = Number((index / 100).toFixed(3));
    const qpos = [0.1 * Math.sin(t) + (jumpAt !== null && t >= jumpAt ? 0.4 : 0)];
    return { t, qpos, qvel: [0.1 * Math.cos(t)], hash: hashOf(qpos) };
  });
}

async function logs(): Promise<{ failed: string; baseline: string; ablations: string }> {
  const failed = path.join(workspace, 'failed.jsonl');
  const baseline = path.join(workspace, 'baseline.jsonl');
  const ablations = path.join(workspace, 'ablations.json');
  await writeFile(failed, log(4.12).map((frame) => JSON.stringify(frame)).join('\n'));
  await writeFile(baseline, log(null).map((frame) => JSON.stringify(frame)).join('\n'));
  await writeFile(
    ablations,
    JSON.stringify([
      { factor: 'observation latency', trials: 6, flips: 6 },
      { factor: 'friction ×2', trials: 6, flips: 1 },
      { factor: 'sensor noise', trials: 6, flips: 0 },
    ]),
  );
  return { failed, baseline, ablations };
}

const RIG = 'latency_ms: 60\nsensor_noise: 0.004\naction_scale: 0.8\n';

describe('the attributeFailure tool', () => {
  it('answers with the divergence, the snapshot and ranked rows rather than prose', async () => {
    const files = await logs();
    const result = await attributeFailure({ failed: files.failed, baseline: files.baseline, ablations: files.ablations });

    expect(result.divergence.t).toBeGreaterThanOrEqual(4.12);
    expect(result.divergence.joint).toBe(0);
    expect(result.divergence.signal).toBe('qpos');
    expect(result.snapshot?.t).toBe(3.12);
    expect(result.snapshot?.hash).toBe(hashOf([0.1 * Math.sin(3.12)]));
    expect(result.verdict).toBe('cause');
    expect(result.causes).toHaveLength(2);
    expect(typeof result.causes[0]?.rate).toBe('number');
    expect(result.causes[0]?.factor).toBe('observation latency');
    expect(result.ablations).toBe(3);
    expect(result.missing).toEqual([]);
  });

  it('refuses by name when a step log is not there', async () => {
    const files = await logs();
    await expect(
      attributeFailure({ failed: files.failed, baseline: path.join(workspace, 'never-written.jsonl') }),
    ).rejects.toThrow(/never-written\.jsonl/);
  });

  it('declares one tool on one channel', () => {
    const tools = attributionTools();
    expect(tools).toHaveLength(1);
    expect(tools[0]?.spec.name).toBe('attributeFailure');
    expect(tools[0]?.spec.channel).toBe(ATTRIBUTE_FAILURE);
    expect(tools[0]?.spec.input.required).toEqual(['failed', 'baseline']);
  });
});

describe('proposing the fix a cause implies', () => {
  it('proposes the delay change a latency cause names', () => {
    const proposal = proposeFix(
      { factor: 'observation latency', trials: 6, flips: 6, rate: 1, low: 0.61, high: 1, rank: 1 },
      { file: 'rig.yaml', text: RIG },
    );
    expect(proposal.ok).toBe(true);
    if (!proposal.ok || proposal.fix.kind !== 'config') return;
    expect(proposal.fix.field).toBe('latency_ms');
    expect(proposal.fix.from).toBe(60);
    expect(proposal.fix.to).toBe(0);
    expect(proposal.fix.diff.text).toContain('-latency_ms: 60');
    expect(proposal.fix.diff.text).toContain('+latency_ms: 0');
    expect(proposal.fix.after).toBe(RIG.replace('latency_ms: 60', 'latency_ms: 0'));
  });

  it('proposes an overlay entry for a friction cause, and refuses one with no nominal value', () => {
    const cause = { factor: 'friction ×2', trials: 6, flips: 5, rate: 0.83, low: 0.44, high: 0.97, rank: 1 };
    const proposed = proposeFix(cause, { target: 'models/panda.xml', joint: 'panda_joint1', nominalFriction: 0.02 });
    expect(proposed.ok).toBe(true);
    if (!proposed.ok || proposed.fix.kind !== 'overlay') return;
    expect(proposed.fix.overrides).toEqual({ joints: { panda_joint1: { friction: 0.04 } } });

    const refused = proposeFix(cause, { target: 'models/panda.xml', joint: 'panda_joint1' });
    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.sentence).toContain('invented');
  });

  it('refuses a factor with no patch in this build, and a config with no such field', () => {
    const unknown = proposeFix({ factor: 'gravity', trials: 6, flips: 6, rate: 1, low: 0.6, high: 1, rank: 1 }, { file: 'rig.yaml', text: RIG });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.sentence).toContain('no fix in this build applies to gravity');

    const missing = proposeFix(
      { factor: 'action scale', trials: 6, flips: 6, rate: 1, low: 0.6, high: 1, rank: 1 },
      { file: 'rig.yaml', text: 'latency_ms: 60\n' },
    );
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.sentence).toContain('no action_scale line');
  });
});

describe('the smoke test', () => {
  it('never raises its cap, and reports a failed run in the run\'s own words', async () => {
    let asked = 0;
    const capped = await smokeTest({
      run: async (budget) => {
        asked = budget.steps;
        return { ok: true, steps: 12, sentence: 'ran' };
      },
      budget: { steps: 400, ms: 30_000 },
    });
    expect(asked).toBe(SMOKE_STEPS);
    expect(capped.ok).toBe(true);

    const failed = await smokeTest({
      run: async () => ({ ok: false, steps: 3, sentence: 'SyntaxError: unexpected token' }),
    });
    expect(failed.ok).toBe(false);
    expect(failed.sentence).toContain('SyntaxError');
  });

  it('reports a run that does not answer inside its cap as a timeout', async () => {
    const outcome = await smokeTest({
      run: (budget) =>
        new Promise((resolve) => {
          setTimeout(() => resolve({ ok: true, steps: 4, sentence: 'late' }), 60);
          void budget.signal;
        }),
      budget: { ms: 10 },
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.timedOut).toBe(true);
  });
});

describe('the chain', () => {
  const divergence = firstDivergence({ failed: log(4.12), baseline: log(null) });
  const ablations = [
    { factor: 'observation latency', trials: 6, flips: 6 },
    { factor: 'sensor noise', trials: 6, flips: 0 },
  ];
  const propose = () => proposeFix({ factor: 'observation latency', trials: 6, flips: 6, rate: 1, low: 0.61, high: 1, rank: 1 }, { file: 'rig.yaml', text: RIG });

  it('stops before the sealed comparison when the smoke test fails', async () => {
    let sealedRan = false;
    const report = await attributeAndFix({
      divergence,
      ablations,
      propose,
      smoke: async () => ({ ok: false, steps: 2, ms: 5, timedOut: false, sentence: 'SyntaxError: unexpected token' }),
      sealed: async () => {
        sealedRan = true;
        return { eligible: true, difference: 0.2, low: 0.1, high: 0.3, p: 0.01, sentence: 'sealed' };
      },
    });
    expect(sealedRan).toBe(false);
    expect(report.stopped).toBe('smoke');
    expect(report.sealed).toBeNull();
    expect(report.rows.map((row) => row.kind)).toEqual(['attribute', 'propose', 'smoke']);
    expect(report.sentence).toContain('no sealed comparison was run');
  });

  it('runs the whole loop on an eligible comparison and reports the improvement', async () => {
    const report = await attributeAndFix({
      divergence,
      ablations,
      propose,
      smoke: async () => ({ ok: true, steps: 10, ms: 8, timedOut: false, sentence: 'the smoke test passed in 10 steps and 8 ms' }),
      sealed: async () => ({ eligible: true, difference: 0.25, low: 0.11, high: 0.38, p: 0.004, sentence: 'claim-eligible · 30 paired scenes' }),
    });
    expect(report.stopped).toBeNull();
    expect(report.improved).toBe(true);
    expect(report.rows.map((row) => row.kind)).toEqual(['attribute', 'propose', 'smoke', 'sealed', 'report']);
    expect(report.sentence).toContain('25.0 pp');
    expect(report.fix?.factor).toBe('observation latency');
  });

  it('does not propose a fix for a coupled failure', async () => {
    let proposed = false;
    const report = await attributeAndFix({
      divergence,
      ablations: [{ factor: 'friction ×2', trials: 6, flips: 0 }, { factor: 'sensor noise', trials: 6, flips: 0 }],
      propose: () => {
        proposed = true;
        return { ok: false, sentence: 'nothing' };
      },
      smoke: async () => ({ ok: true, steps: 0, ms: 0, timedOut: false, sentence: '' }),
      sealed: async () => ({ eligible: false, difference: 0, low: 0, high: 0, p: 1, sentence: '' }),
    });
    expect(proposed).toBe(false);
    expect(report.verdict).toBe('coupled');
    expect(report.stopped).toBe('coupled');
    expect(report.rows).toHaveLength(1);
  });
});
