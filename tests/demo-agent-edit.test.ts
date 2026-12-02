// @vitest-environment node
/**
 * One agent edit, end to end: a seeded lie, a proposal, a smoke test, a sealed comparison, an accept,
 * and an undo that puts the bytes back.
 *
 * The lie is a real one from the invariant registry — a joint whose limits are inverted — in a model
 * file the importer reads. The proposal is written by the real code surface, the smoke test is the
 * bounded one, the comparison is the accepted answer, and the undo is the surface's own. What the test
 * proves is the contract: the tree is byte-identical to what it was if the person says no.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CodeSession } from '../src/main/code/session.ts';
import { TranscriptStore } from '../src/main/transcript/index.ts';
import { AcceptGate } from '../src/main/code/accept-gate.ts';
import { proposePhysicalFix } from '../src/main/code/physical-tool.ts';
import { smokeTest } from '../src/main/attribution/smoke.ts';
import { checkInvariants } from '../src/shared/invariants/index.ts';
import { parseMjcf } from '../src/shared/embodiment/from-mjcf.ts';
import type { CodeAnswer } from '../src/shared/code.ts';

const LYING = `<mujoco model="arm">
  <compiler angle="degree"/>
  <worldbody>
    <body name="base">
      <joint name="j1" type="hinge" axis="0 0 1" range="180 -180"/>
      <inertial pos="0 0 0" mass="0.5" diaginertia="0.002 0.002 0.001"/>
      <geom name="base_geom" type="box" size="0.05 0.05 0.05"/>
    </body>
  </worldbody>
</mujoco>
`;
const FIXED = LYING.replace('range="180 -180"', 'range="-180 180"');

let workspace: string;
let project: string;
let store: TranscriptStore;
let session: CodeSession;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-agent-edit-'));
  project = path.join(workspace, 'kepler-app');
  await mkdir(path.join(project, 'models'), { recursive: true });
  await writeFile(path.join(project, 'models', 'arm.xml'), LYING, 'utf8');
  store = new TranscriptStore(path.join(workspace, 'profile', 'kepler.db'));
  session = new CodeSession({ root: project, transcript: store, approver: async (): Promise<CodeAnswer> => ({ kind: 'approve' }) });
});

afterEach(async () => {
  session.close();
  store.close();
  await rm(workspace, { recursive: true, force: true });
});

/** The finding the seeded lie produces, read through the registry rather than asserted by name. */
function lieOf(text: string): { code: string; sentence: string } {
  const { embodiment } = parseMjcf({ file: 'models/arm.xml', text });
  const finding = checkInvariants({ embodiment }).findings.find((entry) => entry.code === 'JOINT_LIMITS_INVERTED');
  if (finding === undefined) throw new Error('the seeded lie produced no JOINT_LIMITS_INVERTED finding');
  return { code: finding.code, sentence: finding.sentence };
}

/** Whether the registry still reports the lie, which is the question the fix has to change. */
function stillLying(text: string): boolean {
  const { embodiment } = parseMjcf({ file: 'models/arm.xml', text });
  return checkInvariants({ embodiment }).findings.some((entry) => entry.code === 'JOINT_LIMITS_INVERTED');
}

describe('one agent edit, from a lie to an undone tree', () => {
  it('proposes, smokes, compares, accepts and restores the bytes on undo', async () => {
    const finding = lieOf(LYING);
    expect(finding.sentence).toContain('j1');

    const before = await readFile(path.join(project, 'models', 'arm.xml'), 'utf8');
    const answer = await proposePhysicalFix(
      { file: 'models/arm.xml', content: FIXED, before, finding: { code: finding.code, sentence: finding.sentence, file: 'models/arm.xml', line: null } },
      (request) => session.propose(request),
    );
    expect(answer.proposal.ok).toBe(true);
    if (!answer.proposal.ok) return;
    expect(answer.physical?.changes.some((change) => change.field === 'limits.lower')).toBe(true);

    const gate = new AcceptGate();
    const review = await gate.review({
      proposalId: answer.proposal.proposal.id,
      kind: 'code',
      documents: [{ file: 'models/arm.xml', before, after: FIXED }],
      smoke: () => smokeTest({ run: async () => ({ ok: true, steps: 200, sentence: 'the model loads and steps' }), budget: { ms: 200 } }),
    });
    expect(review.canAccept).toBe(true);

    const accepted = await session.accept(answer.proposal.proposal.id);
    expect(accepted).toMatchObject({ state: 'accepted', file: 'models/arm.xml' });
    const onDisk = await readFile(path.join(project, 'models', 'arm.xml'), 'utf8');
    expect(onDisk).toBe(FIXED);
    expect(stillLying(onDisk)).toBe(false);

    const record = await gate.accept({
      proposalId: answer.proposal.proposal.id,
      review,
      sealed: async () => ({ eligible: true, difference: 0.22, low: 0.09, high: 0.35, p: 0.006, pairId: 'pair-edit-1', sentence: 'claim-eligible · 30 paired scenes' }),
    });
    expect(record.pairId).toBe('pair-edit-1');

    const undone = await session.undo();
    expect('ok' in undone && undone.ok).toBe(true);
    expect(await readFile(path.join(project, 'models', 'arm.xml'), 'utf8')).toBe(before);
  });

  it('leaves the tree exactly as it found it when the person says no', async () => {
    const proposal = await session.propose({ file: 'models/arm.xml', content: FIXED });
    expect(proposal.ok).toBe(true);
    if (!proposal.ok) return;
    const rejected = await session.reject(proposal.proposal.id, 'not the fix we want');
    expect(rejected).toMatchObject({ state: 'rejected', reason: 'not the fix we want' });
    expect(await readFile(path.join(project, 'models', 'arm.xml'), 'utf8')).toBe(LYING);
  });
});
