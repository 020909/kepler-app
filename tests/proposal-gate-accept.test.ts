// @vitest-environment node
/**
 * The accept gate and its four proposal kinds.
 *
 * The rules under test are ordering rules: nothing is skeleton-tested after a failed parse, the
 * accept is disabled until the smoke test passes, and the sealed comparison runs after the accept
 * rather than before it. Each is asserted by what did *not* happen, because a gate that ran
 * everything and reported the last result would pass a weaker test.
 */
import { describe, expect, it, vi } from 'vitest';
import { AcceptGate, MAX_PROPOSALS, type GateRow } from '../src/main/code/accept-gate.ts';
import { PROPOSAL_KINDS, validateKind } from '../src/main/code/proposal-kind.ts';
import { proposePhysicalFix, physicalProposalTools, PROPOSE_PHYSICAL_FIX } from '../src/main/code/physical-tool.ts';
import { smokeTest } from '../src/main/attribution/smoke.ts';
import type { SmokeOutcome } from '../src/main/attribution/smoke.ts';
import type { CodeProposal } from '../src/shared/code.ts';

const pass = (steps = 20): SmokeOutcome => ({ ok: true, steps, ms: 5, timedOut: false, sentence: `the smoke test passed in ${steps} steps and 5 ms` });
const fail = (sentence = 'the run did not start'): SmokeOutcome => ({ ok: false, steps: 0, ms: 5, timedOut: false, sentence });

const CODE = { file: 'src/policy.ts', before: 'export const a = 1;\n', after: 'export const a = 2;\n' };
const CONFIG = { file: 'rig.yaml', before: 'latency_ms: 60\n', after: 'latency_ms: 0\n' };
const OVERLAY = {
  file: '.kepler/overlay.v1.yaml',
  before: null,
  after: 'schema_version: 1.0.0\ntarget_embodiment: models/panda.xml\noverrides:\n  joints:\n    j1:\n      friction: 0.04\n',
};
const SCENE = {
  file: 'scene.plan.json',
  before: null,
  after: JSON.stringify({ version: 1, units: 'm', up: 'z', origin: 'world', sentence: 'pick the cup', robot: { ref: 'panda', base: [0, 0, 0], jawOpeningM: 0.04 }, objects: [], task: null, assumed: [] }),
};

describe('the four proposal kinds', () => {
  it('has one validator per kind, and each accepts its own document', () => {
    expect(PROPOSAL_KINDS).toEqual(['code', 'config', 'overlay', 'scene']);
    expect(validateKind('code', CODE).ok).toBe(true);
    expect(validateKind('config', CONFIG).ok).toBe(true);
    expect(validateKind('overlay', OVERLAY).ok).toBe(true);
    expect(validateKind('scene', SCENE).ok).toBe(true);
  });

  it('refuses a document offered as the wrong kind', () => {
    expect(validateKind('overlay', CONFIG).ok).toBe(false);
    expect(validateKind('scene', OVERLAY).ok).toBe(false);
    /** A JSON plan is a YAML mapping, so it is a config document too: the kind is refused where it can be told apart. */
    expect(validateKind('config', { file: 'list.yaml', before: null, after: '- one\n- two\n' }).ok).toBe(false);
    expect(validateKind('overlay', OVERLAY).sentence).toContain('1.0.0');
    expect(validateKind('scene', SCENE).sentence).toContain('scene plan');
  });

  it('refuses an empty source file and one carrying conflict markers', () => {
    expect(validateKind('code', { file: 'a.ts', before: 'x\n', after: '   \n' }).ok).toBe(false);
    const conflicted = validateKind('code', { file: 'a.ts', before: 'x\n', after: '<<<<<<< HEAD\nx\n=======\ny\n>>>>>>> b\n' });
    expect(conflicted.ok).toBe(false);
    expect(conflicted.sentence).toContain('conflict markers');
  });
});

describe('the accept gate', () => {
  it('smoke tests nothing after a failed validation, and disables the accept until smoke passes', async () => {
    const gate = new AcceptGate();
    const smoke = vi.fn(async () => pass());
    const rejected = await gate.review({ proposalId: 'p1', kind: 'overlay', documents: [CONFIG], smoke });
    expect(rejected.canAccept).toBe(false);
    expect(smoke).not.toHaveBeenCalled();

    const failing = await gate.review({ proposalId: 'p2', kind: 'code', documents: [CODE], smoke: async () => fail() });
    expect(failing.canAccept).toBe(false);
    expect(failing.sentence).toContain('the accept is disabled');

    const passing = await gate.review({ proposalId: 'p3', kind: 'code', documents: [CODE], smoke });
    expect(passing.canAccept).toBe(true);
  });

  it('reviews three files as one proposal, and runs the sealed comparison only after the accept', async () => {
    const gate = new AcceptGate();
    const sealed = vi.fn(async () => ({ eligible: true, difference: 0.2, low: 0.1, high: 0.3, p: 0.01, pairId: 'pair-7', sentence: 'claim-eligible · 30 paired scenes' }));

    const review = await gate.review({
      proposalId: 'multi',
      kind: 'code',
      documents: [CODE, { file: 'src/b.ts', before: 'x\n', after: 'y\n' }, { file: 'src/c.ts', before: 'p\n', after: 'q\n' }],
      smoke: async () => pass(),
    });
    expect(review.validations).toHaveLength(3);
    expect(review.canAccept).toBe(true);
    expect(sealed).not.toHaveBeenCalled();

    const record = await gate.accept({ proposalId: 'multi', review, sealed });
    expect(record.pairId).toBe('pair-7');
    expect(record.sealed?.difference).toBe(0.2);
    expect(gate.record('multi')?.pairId).toBe('pair-7');
    expect(gate.acceptedCount).toBe(1);
  });

  it('records no pair when the review did not pass', async () => {
    const gate = new AcceptGate();
    const sealed = vi.fn(async () => ({ eligible: true, difference: 1, low: 1, high: 1, p: 0, pairId: 'never', sentence: '' }));
    const review = await gate.review({ proposalId: 'p', kind: 'code', documents: [CODE], smoke: async () => fail() });
    const record = await gate.accept({ proposalId: 'p', review, sealed });
    expect(sealed).not.toHaveBeenCalled();
    expect(record.pairId).toBeNull();
    expect(record.sentence).toContain('no accept');
  });

  it('carries the five row kinds a transcript shows', async () => {
    const gate = new AcceptGate();
    const review = await gate.review({ proposalId: 'p', kind: 'code', documents: [CODE], smoke: async () => pass() });
    const record = await gate.accept({ proposalId: 'p', review, sealed: async () => ({ eligible: true, difference: 0.1, low: 0.02, high: 0.2, p: 0.04, pairId: 'pair-1', sentence: 'ok' }) });
    const rows: GateRow[] = [
      ...review.rows,
      { kind: 'sealed', ok: record.sealed?.eligible === true, sentence: record.sentence },
      { kind: 'accept', ok: record.pairId !== null, sentence: record.acceptedAt },
      gate.undoRow(true, 'restored the previous bytes'),
    ];
    expect(new Set(rows.map((row) => row.kind))).toEqual(new Set(['validate', 'smoke', 'sealed', 'accept', 'undo']));
  });

  it('refuses the eleventh proposal, a run past its clock, and a cancelled run', async () => {
    const gate = new AcceptGate({ maxProposals: MAX_PROPOSALS });
    for (let index = 0; index < MAX_PROPOSALS; index += 1) {
      const review = await gate.review({ proposalId: `p${index}`, kind: 'code', documents: [CODE], smoke: async () => pass() });
      expect(review.canAccept).toBe(true);
    }
    const eleventh = await gate.review({ proposalId: 'p10', kind: 'code', documents: [CODE], smoke: async () => pass() });
    expect(eleventh.canAccept).toBe(false);
    expect(eleventh.sentence).toContain('which is its limit');

    let clock = 0;
    const timed = new AcceptGate({ now: () => new Date(clock) });
    clock = 301_000;
    const late = await timed.review({ proposalId: 'late', kind: 'code', documents: [CODE], smoke: async () => pass() });
    expect(late.sentence).toContain('wall-clock limit');

    const cancelled = new AcceptGate();
    cancelled.cancel();
    const stopped = await cancelled.review({ proposalId: 'c', kind: 'code', documents: [CODE], smoke: async () => pass() });
    expect(stopped.sentence).toContain('cancelled');
  });

  it('turns a smoke test that never answers into a sentence rather than a hang', async () => {
    const outcome = await smokeTest({
      run: (budget) => new Promise((resolve) => setTimeout(() => resolve({ ok: true, steps: 1, sentence: 'late' }), 40)),
      budget: { ms: 10 },
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.timedOut).toBe(true);
    expect(outcome.sentence).toContain('10 ms cap');
    void ((budget: unknown) => budget);
  });
});

describe('proposing a physical fix', () => {
  const MODEL = `<mujoco model="arm"><worldbody><body name="base"><joint name="j1" type="hinge" range="-180 180"/>
    <inertial pos="0 0 0" mass="0.5" diaginertia="0.002 0.002 0.001"/></body></worldbody></mujoco>
`;
  const FIXED = MODEL.replace('range="-180 180"', 'range="-90 90"');

  it('answers with the surface\'s proposal and the physical diff, through one writer', async () => {
    const proposal: CodeProposal = {
      id: 'prop-1', runId: 'run-1', file: 'models/arm.xml', kind: 'modify', before: MODEL, after: FIXED,
      diff: '--- a/models/arm.xml\n+++ b/models/arm.xml\n', additions: 1, deletions: 1, state: 'pending', reason: null, at: '2026-12-01T00:00:00.000Z',
    };
    const propose = vi.fn(async () => ({ ok: true as const, proposal }));
    const answer = await proposePhysicalFix(
      { file: 'models/arm.xml', content: FIXED, before: MODEL, finding: { code: 'joint-limit', sentence: 'j1 range is out of reach', file: 'models/arm.xml', line: 1 } },
      propose,
    );
    expect(propose).toHaveBeenCalledTimes(1);
    expect(propose.mock.calls[0]?.[0]).toEqual({ file: 'models/arm.xml', content: FIXED });
    expect(answer.proposal.ok).toBe(true);
    expect(answer.physical?.changes.some((change) => change.field === 'limits.lower')).toBe(true);
    expect(answer.finding.code).toBe('joint-limit');
    expect(answer.sentence).toContain('1 added');
  });

  it('declares one tool on its own channel', () => {
    const tools = physicalProposalTools({ session: () => ({ propose: async () => ({ ok: false, code: 'not-a-file' as const, sentence: 'no' }) }) });
    expect(tools).toHaveLength(1);
    expect(tools[0]?.spec.name).toBe('proposePhysicalFix');
    expect(tools[0]?.spec.channel).toBe(PROPOSE_PHYSICAL_FIX);
  });

  /**
   * The root comes from the run's own context, and a run with no folder is refused before any session
   * is looked up: a map lookup on an empty root is the failure that reaches a person as a stack trace.
   */
  it('takes the folder from the call context and proposes through that folder\'s session', async () => {
    const seen: string[] = [];
    const tools = physicalProposalTools({
      session: (root) => ({
        propose: async (request) => {
          seen.push(`${root}|${request.file}`);
          return { ok: true as const, proposal: { id: 'p', runId: 'r', file: request.file, kind: 'modify' as const, before: MODEL, after: request.content ?? MODEL, diff: '', additions: 1, deletions: 1, state: 'pending' as const, reason: null, at: '2026-12-01T00:00:00.000Z' } };
        },
      }),
    });
    const tool0 = tools[0]!;
    const answer = await tool0.call({ file: 'models/arm.xml', content: FIXED, before: MODEL, finding: 'j1 range' }, { root: '/tmp/kepler-open-folder', signal: new AbortController().signal });
    expect(seen).toEqual(['/tmp/kepler-open-folder|models/arm.xml']);
    expect((answer as { proposal: { ok: boolean } }).proposal.ok).toBe(true);

    await expect(tool0.call({ file: 'models/arm.xml', content: FIXED, before: MODEL, finding: 'j1 range' }, { root: null, signal: new AbortController().signal })).rejects.toThrow(/opened with no folder/);
    expect(seen).toHaveLength(1);
  });
});
