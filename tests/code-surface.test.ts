// @vitest-environment node
/**
 * The code surface, end to end, against a scripted provider.
 *
 * The provider below is a fake model and nothing else: it holds a list of tool calls and makes
 * them in order, exactly as a loop would. Everything it calls is the real surface — the real
 * reader, the real diff, the real runner, the real record — so what this test proves is what the
 * product does, with the model's judgement replaced by a script.
 *
 * The script is the brief's own: read a file, propose a valid change, propose one that must be
 * refused, run a command that succeeds, run one that exits non-zero, cancel one mid-flight, then
 * undo a write. Every row of the record is asserted, the diff is asserted as the text a person
 * would read, the undo's bytes are compared, and the cancelled command's children are proved gone
 * with `pgrep` rather than a promise.
 */
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CodeSession } from '../src/main/code/session.ts';
import { TranscriptStore } from '../src/main/transcript/index.ts';
import type { CodeAnswer, CodeCommandAsk, CodeProposal, CodeRefusal } from '../src/shared/code.ts';

/** The sleep duration the cancellation case uses, so `pgrep` cannot find anybody else's. */
const MARKER = 'sleep 917';

let workspace: string;
let project: string;
let profile: string;
let store: TranscriptStore;
let asks: CodeCommandAsk[];
let session: CodeSession;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-code-'));
  project = path.join(workspace, 'robot');
  profile = path.join(workspace, 'profile');
  await mkdir(path.join(project, 'envs'), { recursive: true });
  await mkdir(path.join(project, 'rewards'), { recursive: true });
  await mkdir(path.join(project, 'scripts'), { recursive: true });
  await writeFile(
    path.join(project, 'envs', 'wrap.py'),
    'def make(seed: int) -> int:\n    return seed\n',
    'utf8',
  );
  await writeFile(path.join(project, 'scripts', 'train.py'), 'lr = 3e-4\nsteps = 100\n', 'utf8');
  await writeFile(path.join(project, 'scripts', 'gone.py'), 'KEEP = "the bytes an undo must put back"\n', 'utf8');
  store = new TranscriptStore(path.join(profile, 'kepler.db'));
  asks = [];
  session = new CodeSession({
    root: project,
    transcript: store,
    approver: async (ask): Promise<CodeAnswer> => {
      asks.push(ask);
      // The scripted person says yes to everything the surface even asks about.
      return { kind: 'approve' };
    },
  });
});

afterEach(async () => {
  session.close();
  store.close();
  await rm(workspace, { recursive: true, force: true });
});

function kinds(): string[] {
  return session.entries().map((entry) => entry.kind);
}

function entryOf(kind: string): ReturnType<CodeSession['entries']>[number] {
  const found = session.entries().find((entry) => entry.kind === kind);
  if (found === undefined) throw new Error(`the record has no ${kind} row`);
  return found;
}

/** A proposal from a call that may have refused, with the refusal's own sentence when it did. */
function proposalOf(result: { ok: true; proposal: CodeProposal } | CodeProposal | CodeRefusal): CodeProposal {
  if ('proposal' in result) return result.proposal;
  if ('ok' in result && result.ok === false) throw new Error(`expected a proposal and got a refusal: ${result.sentence}`);
  return result;
}

async function outputWithTwoPids(id: string): Promise<number[]> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const command = session.state().commands.find((candidate) => candidate.id === id);
    const found = (command?.output ?? '').match(/\d+/g);
    if (found !== null && found.length >= 2) return found.slice(0, 2).map(Number);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('the command never printed its children');
}

describe('a scripted run', () => {
  it('reads, proposes, is refused once, runs, cancels and undoes, and the record says all of it', async () => {
    /* 1. A read, with the line numbers a person would see in the editor. */
    const read = await session.read({ file: 'envs/wrap.py' });
    expect(read.ok).toBe(true);
    if (!read.ok) throw new Error('unreachable');
    expect(read.lines).toEqual([
      { n: 1, text: 'def make(seed: int) -> int:' },
      { n: 2, text: '    return seed' },
    ]);

    /* 2. A proposal the person can review: a new reward function, shown as a diff. */
    const reward = `"""Sparse reach reward: 1.0 inside the goal radius, 0.0 outside."""


def reward(distance: float, radius: float = 0.05) -> float:
    return 1.0 if distance <= radius else 0.0
`;
    const created = proposalOf(await session.propose({ file: 'rewards/reach.py', content: reward }));
    expect(created.kind).toBe('create');
    expect(created.state).toBe('pending');
    // Nothing is on disk until a person accepts: the proposal is a review, not a write.
    await expect(stat(path.join(project, 'rewards', 'reach.py'))).rejects.toThrow();
    expect(created.diff).toContain('--- /dev/null');
    expect(created.diff).toContain('+++ b/rewards/reach.py');
    expect(created.diff).toContain('+def reward(distance: float, radius: float = 0.05) -> float:');
    expect(created.additions).toBe(5);

    const accepted = proposalOf(await session.accept(created.id));
    expect(accepted.state).toBe('accepted');
    expect(await readFile(path.join(project, 'rewards', 'reach.py'), 'utf8')).toBe(reward);

    /* 3. A proposal that must be refused: a patch whose context is not in the file. */
    const refused = await session.propose({
      file: 'scripts/train.py',
      patch: ['--- a/scripts/train.py', '+++ b/scripts/train.py', '@@ -1,2 +1,2 @@', ' batch = 64', '-lr = 3e-4', '+lr = 1e-3'].join('\n'),
    });
    expect(refused.ok).toBe(false);
    if (refused.ok) throw new Error('unreachable');
    expect(refused.code).toBe('patch-mismatch');
    expect(refused.sentence).toContain('the patch does not apply');
    expect(refused.sentence).toContain('line 1 expects `batch = 64`');
    // The file is untouched, and the refusal is a row rather than a silent no-op.
    expect(await readFile(path.join(project, 'scripts', 'train.py'), 'utf8')).toBe('lr = 3e-4\nsteps = 100\n');
    expect(entryOf('refusal').say).toContain('the patch does not apply');

    /* A valid patch, on the same file, to prove the refusal was about the patch and not the tool. */
    const patched = proposalOf(
      await session.propose({
        file: 'scripts/train.py',
        patch: ['--- a/scripts/train.py', '+++ b/scripts/train.py', '@@ -1,2 +1,2 @@', '-lr = 3e-4', '+lr = 1e-3', ' steps = 100'].join('\n'),
      }),
    );
    expect(patched.kind).toBe('modify');
    expect(patched.before).toBe('lr = 3e-4\nsteps = 100\n');
    expect(patched.after).toBe('lr = 1e-3\nsteps = 100\n');
    expect(patched.diff).toContain('-lr = 3e-4');
    expect(patched.diff).toContain('+lr = 1e-3');
    expect(proposalOf(await session.accept(patched.id)).state).toBe('accepted');
    expect(await readFile(path.join(project, 'scripts', 'train.py'), 'utf8')).toBe('lr = 1e-3\nsteps = 100\n');

    /* 4. A command that succeeds, held to a rule rather than to a person. */
    const fine = await session.run({ command: 'pwd' });
    expect(fine.ok).toBe(true);
    if (!fine.ok) throw new Error('unreachable');
    expect(fine.command.approvedBy).toBe('rule:print');
    const finished = await session.waitFor(fine.command.id);
    expect(finished.state).toBe('exited');
    expect(finished.exitCode).toBe(0);
    // The runner's folder is the resolved root: on macOS `/var` is a symlink and a comparison
    // against the written path would call the right answer wrong.
    expect(finished.output.trim()).toBe(await realpath(project));

    /* 5. A command that exits non-zero: the code is a fact in the record, not a silence. */
    const failing = await session.run({ command: 'sh -c "exit 3"' });
    expect(failing.ok).toBe(true);
    if (!failing.ok) throw new Error('unreachable');
    // A compound command matches no rule, so a person was asked. The ask is in the record.
    expect(failing.command.approvedBy).toBe('person');
    expect(asks.map((ask) => ask.command)).toContain('sh -c "exit 3"');
    const failed = await session.waitFor(failing.command.id);
    expect(failed.state).toBe('exited');
    expect(failed.exitCode).toBe(3);
    // The last exit row is this command's, and it names the code rather than a silence.
    expect(session.entries().filter((entry) => entry.kind === 'command-exit').at(-1)?.say).toBe('`sh -c "exit 3"` exited 3');

    /* 6. A command cancelled mid-flight, and its children proved gone afterwards. */
    const long = await session.run({ command: `sh -c '${MARKER} & echo $!; ${MARKER} & echo $!; wait'` });
    expect(long.ok).toBe(true);
    if (!long.ok) throw new Error('unreachable');
    const children = await outputWithTwoPids(long.command.id);
    expect(children).toHaveLength(2);
    for (const pid of children) {
      // Alive before the cancel, so the assertion after it means something.
      expect(() => process.kill(pid, 0)).not.toThrow();
    }
    expect(session.cancel(long.command.id)).toBe(true);
    const cancelled = await session.waitFor(long.command.id);
    expect(cancelled.state).toBe('cancelled');
    expect(cancelled.exitCode).toBeNull();

    // Give the group's KILL a moment, then prove it with the machine rather than with our own flag.
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const alive = children.filter((pid) => {
        try {
          process.kill(pid, 0);
          return true;
        } catch {
          return false;
        }
      });
      if (alive.length === 0) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    for (const pid of children) {
      expect(() => process.kill(pid, 0), `child ${pid} outlived the cancel`).toThrow();
    }
    // `pgrep` exits 1 when nothing matches, which is the answer this assertion wants.
    const pgrep = spawnSync('/usr/bin/pgrep', ['-f', MARKER], { encoding: 'utf8' });
    expect(pgrep.status, `pgrep said: ${String(pgrep.stdout)}${String(pgrep.stderr)}`).toBe(1);
    expect(String(pgrep.stdout).trim()).toBe('');
    expect(entryOf('command-cancelled').say).toContain('its process group was signalled');

    /* 7. A delete, and then three undos that put every byte back. */
    const removed = proposalOf(await session.propose({ file: 'scripts/gone.py', delete: true }));
    expect(removed.kind).toBe('delete');
    expect(removed.after).toBeNull();
    expect(removed.diff).toContain('+++ /dev/null');
    expect(proposalOf(await session.accept(removed.id)).state).toBe('accepted');
    await expect(stat(path.join(project, 'scripts', 'gone.py'))).rejects.toThrow();

    // The delete first: undo restores the file it removed.
    const undoDelete = await session.undo();
    expect(undoDelete.ok).toBe(true);
    if (!undoDelete.ok) throw new Error('unreachable');
    expect(undoDelete.outcome).toBe('restored');
    expect(await readFile(path.join(project, 'scripts', 'gone.py'), 'utf8')).toBe(
      'KEEP = "the bytes an undo must put back"\n',
    );

    // Then the modify: the original line is back, not the patch's.
    const undoModify = await session.undo();
    expect(undoModify.ok).toBe(true);
    if (!undoModify.ok) throw new Error('unreachable');
    expect(undoModify.file).toBe('scripts/train.py');
    expect(await readFile(path.join(project, 'scripts', 'train.py'), 'utf8')).toBe('lr = 3e-4\nsteps = 100\n');

    // Then the create: undo deletes the file the write had made, and says so.
    const undoCreate = await session.undo();
    expect(undoCreate.ok).toBe(true);
    if (!undoCreate.ok) throw new Error('unreachable');
    expect(undoCreate.outcome).toBe('deleted');
    expect(undoCreate.remaining).toBe(0);
    await expect(stat(path.join(project, 'rewards', 'reach.py'))).rejects.toThrow();

    // A fourth undo has nothing to restore, and says that rather than doing something.
    const nothing = await session.undo();
    expect(nothing.ok).toBe(false);
    if (nothing.ok) throw new Error('unreachable');
    expect(nothing.code).toBe('no-undo');

    /**
     * Every row, in order. This is the assertion the brief is really about: if a kind is missing
     * from this list then an action happened that the record cannot show.
     */
    expect(kinds()).toEqual([
      'read',
      'proposal',
      'accepted',
      'write',
      'refusal',
      'proposal',
      'accepted',
      'write',
      'command-asked',
      // Every command says whether it ran under the kernel's boundary, before anything runs.
      'command-sandbox',
      'command-approved',
      'command-started',
      'command-output',
      'command-exit',
      'command-asked',
      'command-sandbox',
      'command-approved',
      'command-started',
      'command-exit',
      'command-asked',
      'command-sandbox',
      'command-approved',
      'command-started',
      'command-cancelled',
      // The cancelled command had already printed its children, so its output is a row too.
      'command-output',
      'command-exit',
      'proposal',
      'accepted',
      'write',
      'undo',
      'undo',
      'undo',
      'refusal',
    ]);

    /* The run replays from the record alone: the order, said in the record's own words. */
    const replay = session.replay();
    expect(replay.map((step) => step.kind)).toEqual(kinds());
    expect(replay[0]?.say).toBe('read envs/wrap.py lines 1-2 of 2');
    expect(replay[1]?.say).toBe('proposed a new file: rewards/reach.py (+5 −0)');
    expect(replay[2]?.say).toBe('a person accepted the create of rewards/reach.py (+5 −0)');
    const undos = replay.filter((step) => step.kind === 'undo').map((step) => step.say);
    expect(undos).toEqual([
      'undid the write to scripts/gone.py: the previous 1 lines are back',
      'undid the write to scripts/train.py: the previous 2 lines are back',
      'undid the write: deleted rewards/reach.py, which the agent had created',
    ]);
    expect(replay.at(-1)?.say).toContain('nothing in this run has written a file');
  });

  it('lets a person edit a proposal before it is written, and writes what they edited', async () => {
    const proposed = proposalOf(
      await session.propose({ file: 'envs/wrap.py', content: 'def make(seed: int) -> int:\n    return seed + 1\n' }),
    );
    const edited = session.edit(proposed.id, 'def make(seed: int) -> int:\n    return seed + 2\n');
    expect(edited.ok).toBe(true);
    if (!edited.ok) throw new Error('unreachable');
    expect(edited.proposal.diff).toContain('+    return seed + 2');
    expect(edited.proposal.diff).not.toContain('+    return seed + 1');
    expect(kinds()).toEqual(['proposal', 'edited']);

    proposalOf(await session.accept(edited.proposal.id));
    expect(await readFile(path.join(project, 'envs', 'wrap.py'), 'utf8')).toBe('def make(seed: int) -> int:\n    return seed + 2\n');
    // The edit is in the record as the person's act, before the write it produced.
    expect(kinds()).toEqual(['proposal', 'edited', 'accepted', 'write']);
    expect(entryOf('edited').say).toBe('edited the proposal for envs/wrap.py: now (+1 −1)');
  });

  it('writes nothing when a person rejects, and says why', async () => {
    const proposed = proposalOf(await session.propose({ file: 'envs/wrap.py', content: 'nothing useful\n' }));
    const rejected = session.reject(proposed.id, 'that is not a policy wrapper');
    expect('ok' in rejected).toBe(false);
    if ('ok' in rejected) throw new Error('unreachable');
    expect(rejected.state).toBe('rejected');
    expect(await readFile(path.join(project, 'envs', 'wrap.py'), 'utf8')).toBe('def make(seed: int) -> int:\n    return seed\n');
    expect(entryOf('rejected').say).toBe(
      'a person rejected the change to envs/wrap.py — that is not a policy wrapper — and nothing was written',
    );
    expect(kinds()).toEqual(['proposal', 'rejected']);
  });

  it('refuses to apply a proposal against a file that changed after it was made', async () => {
    const proposed = proposalOf(await session.propose({ file: 'scripts/train.py', content: 'lr = 1e-4\nsteps = 100\n' }));
    // Somebody edits the file by hand between the proposal and the click.
    await writeFile(path.join(project, 'scripts', 'train.py'), 'lr = 9e-9\n', 'utf8');
    const refused = await session.accept(proposed.id);
    expect('ok' in refused && refused.ok === false).toBe(true);
    if (!('ok' in refused) || refused.ok !== false) throw new Error('unreachable');
    expect(refused.code).toBe('stale-proposal');
    expect(refused.sentence).toContain('changed after this proposal was made');
    expect(await readFile(path.join(project, 'scripts', 'train.py'), 'utf8')).toBe('lr = 9e-9\n');
  });
});
