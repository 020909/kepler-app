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
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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

/**
 * The same contract over three files: one review, one accept, one undo.
 *
 * An agent's fix is usually the model, the config that describes it and the test that pins both. The
 * bar is the one-file bar — after the undo every one of the three reads byte for byte as it did before
 * the accept — and the two failure cases are here because a grouped write is where "half applied"
 * becomes possible: a stale file must stop the whole accept, and a write that fails must put back the
 * files it already wrote.
 */
/** A refusal carries `ok: false`; a successful group does not carry `ok` at all. */
function refused(value: unknown): value is { readonly ok: false; readonly sentence: string; readonly code: string } {
  return typeof value === 'object' && value !== null && (value as { ok?: unknown }).ok === false;
}

describe('a grouped change', () => {
  const MODEL = 'models/arm.xml';
  const CONFIG = 'rig.yaml';
  const TEST = 'src/arm.test.ts';

  async function seed(): Promise<{ model: string; config: string }> {
    await mkdir(path.join(project, 'models'), { recursive: true });
    await mkdir(path.join(project, 'src'), { recursive: true });
    await writeFile(path.join(project, MODEL), LYING, 'utf8');
    await writeFile(path.join(project, CONFIG), 'latency_ms: 60\n', 'utf8');
    return { model: LYING, config: 'latency_ms: 60\n' };
  }

  it('accepts three files as one change and restores all three byte for byte on one undo', async () => {
    const original = await seed();
    const proposed = await session.proposeGroup([
      { file: MODEL, content: FIXED },
      { file: CONFIG, content: 'latency_ms: 0\n' },
      { file: TEST, content: 'expect(true).toBe(true);\n' },
    ]);
    expect(proposed.ok).toBe(true);
    if (!proposed.ok) return;
    expect(proposed.group.proposals).toHaveLength(3);
    expect(proposed.group.additions).toBeGreaterThan(0);

    const accepted = await session.acceptGroup(proposed.group.id);
    expect(accepted).toMatchObject({ state: 'accepted' });
    expect(await readFile(path.join(project, MODEL), 'utf8')).toBe(FIXED);
    expect(await readFile(path.join(project, CONFIG), 'utf8')).toBe('latency_ms: 0\n');
    expect(await readFile(path.join(project, TEST), 'utf8')).toBe('expect(true).toBe(true);\n');

    const undone = await session.undo();
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.files).toHaveLength(3);
    expect(undone.files.find((entry) => entry.file === TEST)?.outcome).toBe('deleted');
    expect(undone.files.find((entry) => entry.file === MODEL)?.outcome).toBe('restored');
    expect(await readFile(path.join(project, MODEL), 'utf8')).toBe(original.model);
    expect(await readFile(path.join(project, CONFIG), 'utf8')).toBe(original.config);
    await expect(readFile(path.join(project, TEST), 'utf8')).rejects.toThrow(/ENOENT/);
  });

  it('writes nothing when one file of the group changed after the proposal', async () => {
    const original = await seed();
    const proposed = await session.proposeGroup([
      { file: MODEL, content: FIXED },
      { file: CONFIG, content: 'latency_ms: 0\n' },
    ]);
    expect(proposed.ok).toBe(true);
    if (!proposed.ok) return;

    await writeFile(path.join(project, CONFIG), 'latency_ms: 45\n', 'utf8');
    const answer = await session.acceptGroup(proposed.group.id);
    expect(refused(answer)).toBe(true);
    if (refused(answer)) expect(answer.sentence).toContain(CONFIG);

    expect(await readFile(path.join(project, MODEL), 'utf8')).toBe(original.model);
    expect(await readFile(path.join(project, CONFIG), 'utf8')).toBe('latency_ms: 45\n');
  });

  it('puts back the files it already wrote when a later write fails', async () => {
    const original = await seed();
    const folder = path.join(project, 'locked');
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'third.txt'), 'before\n', 'utf8');

    const proposed = await session.proposeGroup([
      { file: MODEL, content: FIXED },
      { file: 'locked/third.txt', content: 'after\n' },
    ]);
    expect(proposed.ok).toBe(true);
    if (!proposed.ok) return;

    /** The folder refuses new files, which is the first thing a write needs and the check pass does not. */
    await chmod(folder, 0o500);
    try {
      const answer = await session.acceptGroup(proposed.group.id);
      expect(refused(answer)).toBe(true);
      if (refused(answer)) expect(answer.sentence).toContain('put back');
    } finally {
      await chmod(folder, 0o700);
    }

    expect(await readFile(path.join(project, MODEL), 'utf8')).toBe(original.model);
    expect(await readFile(path.join(folder, 'third.txt'), 'utf8')).toBe('before\n');
  });

  it('restores nothing when one file of an accepted group was edited afterwards', async () => {
    await seed();
    const proposed = await session.proposeGroup([
      { file: MODEL, content: FIXED },
      { file: CONFIG, content: 'latency_ms: 0\n' },
    ]);
    expect(proposed.ok).toBe(true);
    if (!proposed.ok) return;
    await session.acceptGroup(proposed.group.id);

    await writeFile(path.join(project, CONFIG), 'latency_ms: 5\n', 'utf8');
    const answer = await session.undo();
    expect(answer.ok).toBe(false);
    if (!answer.ok) expect(answer.sentence).toContain('other 1 file');
    expect(await readFile(path.join(project, MODEL), 'utf8')).toBe(FIXED);
    expect(await readFile(path.join(project, CONFIG), 'utf8')).toBe('latency_ms: 5\n');
  });
});
