// @vitest-environment node
/**
 * The change a person asks for, on the surface that may make it.
 *
 * The acceptance in the brief is *add a docstring to `kinematics.ts`* — proposed as a diff, accepted,
 * applied, and undoable. This is that, against the real reader, the real diff, the real writer and
 * the real undo, on a copy of the real module. The model's judgement is a script here for the reason
 * it is a script everywhere in this suite: a real model answers differently every run, so a passing
 * test would prove only that it passed that time.
 *
 * The file is the product's own `kinematics.ts`, copied byte for byte. A fixture written for the
 * test would prove the test's file works; this proves the product's does.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CodeSession } from '../src/main/code/session.ts';
import { TranscriptStore } from '../src/main/transcript/index.ts';
import type { CodeAnswer } from '../src/shared/code.ts';

const KINEMATICS = path.resolve('src/renderer/src/stations/spatial/kinematics.ts');

/** The docstring a person asked for, added above the module's own header rather than inside it. */
const NOTE = '/**\n * The arm\'s forward kinematics, read from the URDF chain rather than re-implemented here.\n */\n';

let workspace: string;
let project: string;
let target: string;
let store: TranscriptStore;
let session: CodeSession;
let original: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-change-'));
  project = path.join(workspace, 'kepler-app');
  await (await import('node:fs/promises')).mkdir(path.join(project, 'src/renderer/src/stations/spatial'), { recursive: true });
  original = await readFile(KINEMATICS, 'utf8');
  target = path.join(project, 'src/renderer/src/stations/spatial/kinematics.ts');
  await writeFile(target, original, 'utf8');
  store = new TranscriptStore(path.join(workspace, 'profile', 'kepler.db'));
  session = new CodeSession({
    root: project,
    transcript: store,
    approver: async (): Promise<CodeAnswer> => ({ kind: 'approve' }),
  });
});

afterEach(async () => {
  session.close();
  store.close();
  await rm(workspace, { recursive: true, force: true });
});

describe('a docstring, as a diff a person reads before it lands', () => {
  it('proposes the change as a diff, and writes nothing until it is accepted', async () => {
    const read = await session.read({ file: 'src/renderer/src/stations/spatial/kinematics.ts', limit: 3 });
    expect(read.ok).toBe(true);

    const proposed = await session.propose({ file: 'src/renderer/src/stations/spatial/kinematics.ts', content: NOTE + original });
    if (!proposed.ok) throw new Error(proposed.sentence);
    expect(proposed.proposal.kind).toBe('modify');
    expect(proposed.proposal.state).toBe('pending');
    /** Three added lines, nothing removed: a docstring is an addition and a diff that deleted a line would be a finding. */
    expect(proposed.proposal.additions).toBeGreaterThanOrEqual(3);
    expect(proposed.proposal.deletions).toBe(0);
    expect(proposed.proposal.diff).toContain('+ * The arm\'s forward kinematics');

    /** The bytes on disk are the bytes that were there: a proposal is not a write. */
    expect(await readFile(target, 'utf8')).toBe(original);
  });

  it('accepts it, applies exactly the reviewed bytes, and undoes it byte for byte', async () => {
    const proposed = await session.propose({ file: 'src/renderer/src/stations/spatial/kinematics.ts', content: NOTE + original });
    if (!proposed.ok) throw new Error(proposed.sentence);

    const accepted = await session.accept(proposed.proposal.id);
    expect('state' in accepted && accepted.state).toBe('accepted');
    expect(await readFile(target, 'utf8')).toBe(NOTE + original);

    const undone = await session.undo();
    if (!undone.ok) throw new Error(undone.sentence);
    expect(undone.outcome).toBe('restored');
    expect(await readFile(target, 'utf8')).toBe(original);
  });

  it('refuses a patch that does not match the file, rather than guessing at it', async () => {
    const refused = await session.propose({
      file: 'src/renderer/src/stations/spatial/kinematics.ts',
      patch: '--- a/kinematics.ts\n+++ b/kinematics.ts\n@@ -1,1 +1,1 @@\n-a line this file does not hold\n+a line it never will\n',
    });
    expect(refused.ok).toBe(false);
    if (refused.ok) throw new Error('a patch against text the file does not hold was accepted');
    expect(refused.sentence).not.toBe('');
    expect(await readFile(target, 'utf8')).toBe(original);
  });

  it('will not reach outside the folder it was opened against', async () => {
    const refused = await session.propose({ file: '../outside.ts', content: 'export const x = 1;\n' });
    expect(refused.ok).toBe(false);
    if (refused.ok) throw new Error('a write outside the root was accepted');
    expect(refused.code).toBe('outside-root');
  });
});

describe('a deliberate error, and the repair that closes it', () => {
  it('finds the error the file holds, proposes one change, and reads clean after it', async () => {
    /** The error a person would really make: a call with the argument left off. */
    const broken = original.replace('export function identity(): Matrix {', 'export function identity(Matrix {');
    expect(broken).not.toBe(original);
    await writeFile(target, broken, 'utf8');

    const grep = await session.grep({ pattern: 'export function identity' });
    if (!grep.ok) throw new Error(grep.sentence);
    const hit = grep.hits.find((one) => one.file.includes('kinematics.ts'));
    expect(hit?.text).toContain('export function identity(Matrix {');

    const read = await session.read({ file: 'src/renderer/src/stations/spatial/kinematics.ts', offset: hit!.line, limit: 1 });
    if (!read.ok) throw new Error(read.sentence);
    expect(read.lines[0]?.text).toBe('export function identity(Matrix {');

    /** One hypothesis, one change: restore the signature, and touch nothing else. */
    const fix = await session.propose({ file: 'src/renderer/src/stations/spatial/kinematics.ts', content: original });
    if (!fix.ok) throw new Error(fix.sentence);
    expect(fix.proposal.deletions).toBe(1);
    expect(fix.proposal.additions).toBe(1);

    const accepted = await session.accept(fix.proposal.id);
    expect('state' in accepted && accepted.state).toBe('accepted');
    /** The read that failed is the read that closes: the same text, in the same place. */
    const after = await session.read({ file: 'src/renderer/src/stations/spatial/kinematics.ts', offset: hit!.line, limit: 1 });
    if (!after.ok) throw new Error(after.sentence);
    expect(after.lines[0]?.text).toBe('export function identity(): Matrix {');
    expect(await readFile(target, 'utf8')).toBe(original);
  });
});
