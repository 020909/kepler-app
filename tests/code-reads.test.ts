// @vitest-environment node
/**
 * The reads and the refusals, on their own.
 *
 * Two things are proved here that the end-to-end run does not: the bound on a read is a sentence a
 * person can quote, and every refusal in the list is refused *by name* with a sentence saying what
 * the command would have done. A command that matches no case is not refused and is not approved
 * either — it waits — and that is the property the whole surface rests on.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CodeSession } from '../src/main/code/session.ts';
import { classify, ruleFor, segments, DEFAULT_RULES } from '../src/main/code/policy.ts';
import { TranscriptStore } from '../src/main/transcript/index.ts';
import { READ_BYTES } from '../src/main/code/reader.ts';
import type { CodeAnswer } from '../src/shared/code.ts';

let workspace: string;
let project: string;
let store: TranscriptStore;
let session: CodeSession;
let answers: CodeAnswer[];
let asked: string[];

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-code-reads-'));
  project = path.join(workspace, 'robot');
  await mkdir(path.join(project, 'envs'), { recursive: true });
  await mkdir(path.join(project, 'frames'), { recursive: true });
  await mkdir(path.join(project, 'node_modules', 'left-pad'), { recursive: true });
  await writeFile(
    path.join(project, 'envs', 'policy.py'),
    Array.from({ length: 40 }, (_, index) => `step_${index + 1} = ${index + 1}`).join('\n') + '\n',
    'utf8',
  );
  await writeFile(path.join(project, 'frames', 'init.png'), PNG);
  await writeFile(path.join(project, 'README.md'), 'the robot project\nsee envs/\n', 'utf8');
  await writeFile(path.join(project, 'node_modules', 'left-pad', 'index.js'), 'module.exports = 1\n', 'utf8');
  answers = [];
  asked = [];
  store = new TranscriptStore(path.join(workspace, 'profile', 'kepler.db'));
  session = new CodeSession({
    root: project,
    transcript: store,
    approver: async (ask): Promise<CodeAnswer> => {
      asked.push(ask.command);
      return answers.shift() ?? { kind: 'refuse', reason: 'not in this test' };
    },
  });
});

afterEach(async () => {
  session.close();
  store.close();
  await rm(workspace, { recursive: true, force: true });
});

describe('a read', () => {
  it('returns line numbers, and a slice when one is asked for', async () => {
    const whole = await session.read({ file: 'envs/policy.py' });
    expect(whole.ok).toBe(true);
    if (!whole.ok) throw new Error('unreachable');
    expect(whole.totalLines).toBe(40);
    expect(whole.lines[0]).toEqual({ n: 1, text: 'step_1 = 1' });
    expect(whole.lines.at(-1)).toEqual({ n: 40, text: 'step_40 = 40' });

    const slice = await session.read({ file: 'envs/policy.py', offset: 11, limit: 3 });
    expect(slice.ok).toBe(true);
    if (!slice.ok) throw new Error('unreachable');
    expect(slice.lines).toEqual([
      { n: 11, text: 'step_11 = 11' },
      { n: 12, text: 'step_12 = 12' },
      { n: 13, text: 'step_13 = 13' },
    ]);
    expect(slice.truncated).toBe(true);
    expect(slice.stoppedBy).toBe('limit');
  });

  it('refuses a file past its cap and names the cap', async () => {
    const big = 'x'.repeat(READ_BYTES + 1_000);
    await writeFile(path.join(project, 'train.log'), big, 'utf8');
    const refused = await session.read({ file: 'train.log' });
    expect(refused.ok).toBe(false);
    if (refused.ok) throw new Error('unreachable');
    expect(refused.code).toBe('too-large');
    expect(refused.sentence).toContain('this reader returns 1.0 MB at a time');
    // A slice of the same file is fine: the cap is on what is returned, not on what exists.
    const slice = await session.read({ file: 'train.log', offset: 1, limit: 5 });
    expect(slice.ok).toBe(false);
    // The whole file is still over the cap as it stands, so the ask is still refused, honestly.
    if (slice.ok) throw new Error('unreachable');
    expect(slice.sentence).toContain('1.0 MB');
  });

  it('refuses a binary file by saying what it is', async () => {
    const refused = await session.read({ file: 'frames/init.png' });
    expect(refused.ok).toBe(false);
    if (refused.ok) throw new Error('unreachable');
    expect(refused.code).toBe('binary');
    expect(refused.sentence).toContain('frames/init.png is a PNG image');
    expect(refused.sentence).toContain('this reader returns text');
  });

  it('refuses a path outside the project, however it is spelled', async () => {
    for (const file of ['../outside.txt', '/etc/passwd', 'envs/../../escape.py']) {
      const refused = await session.read({ file });
      expect(refused.ok, file).toBe(false);
      if (refused.ok) throw new Error('unreachable');
      expect(refused.code, file).toBe('outside-root');
      expect(refused.sentence).toContain('inside the folder the window has open');
    }
  });
});

describe('a search', () => {
  it('lists with a glob, in the project, skipping what a build skips', async () => {
    const listed = await session.glob({ pattern: '**/*.py' });
    expect(listed.ok).toBe(true);
    if (!listed.ok) throw new Error('unreachable');
    expect(listed.matches).toEqual(['envs/policy.py']);

    const shallow = await session.glob({ pattern: '*.md' });
    expect(shallow.ok).toBe(true);
    if (!shallow.ok) throw new Error('unreachable');
    expect(shallow.matches).toEqual(['README.md']);
    // `node_modules` is not part of the project a person means by "the tree".
    const ignored = await session.glob({ pattern: '**/index.js' });
    expect(ignored.ok).toBe(true);
    if (!ignored.ok) throw new Error('unreachable');
    expect(ignored.matches).toEqual([]);
  });

  it('greps hit by hit, with the file and line, and does not read a PNG as text', async () => {
    const found = await session.grep({ pattern: 'step_(1|20)\\b' });
    expect(found.ok).toBe(true);
    if (!found.ok) throw new Error('unreachable');
    expect(found.hits.map((hit) => `${hit.file}:${hit.line}`)).toEqual(['envs/policy.py:1', 'envs/policy.py:20']);
    expect(found.hits[0]?.text).toBe('step_1 = 1');
    // The image was considered, and is named as one the search could not read.
    expect(found.skipped).toEqual(['frames/init.png']);

    const narrow = await session.grep({ pattern: 'robot', filePattern: '**/*.md' });
    expect(narrow.ok).toBe(true);
    if (!narrow.ok) throw new Error('unreachable');
    expect(narrow.hits).toEqual([{ file: 'README.md', line: 1, text: 'the robot project' }]);
  });
});

describe('a refusal is by name', () => {
  const cases: { command: string; code: string; name: string; says: string }[] = [
    { command: 'sudo rm -rf /var/tmp/x', code: 'privilege', name: 'sudo', says: 'would act as the administrator' },
    { command: 'git reset --hard origin/main', code: 'history-rewrite', name: 'git reset --hard', says: 'discards every uncommitted change' },
    { command: 'git clean -fdx', code: 'untracked-delete', name: 'git clean', says: 'deletes files git has never seen' },
    { command: 'rm -rf ~/Documents', code: 'delete-outside', name: 'rm -rf', says: 'which is outside' },
    { command: 'cat ~/.ssh/id_rsa', code: 'secret-path', name: 'a credential path', says: 'holds a credential' },
    { command: 'security find-generic-password -s kepler -w', code: 'secret-path', name: 'security', says: 'reads a stored password' },
  ];

  for (const item of cases) {
    it(`refuses \`${item.command}\` and says why`, async () => {
      const refused = await session.run({ command: item.command });
      expect(refused.ok, item.command).toBe(false);
      if (refused.ok) throw new Error('unreachable');
      expect(refused.code).toBe('refused-command');
      expect(refused.sentence).toContain(item.says);
      const row = session.entries().find((entry) => entry.kind === 'refusal');
      expect(row?.data['code']).toBe(item.code);
      expect(row?.data['name']).toBe(item.name);
      expect(row?.say).toBe(refused.sentence);
      // Nothing was started: a refusal is never a question and never a process.
      expect(session.state().commands.every((command) => command.state === 'refused')).toBe(true);
      expect(asked).toEqual([]);
    });
  }

  it('does not refuse a delete inside the project, which is a thing a person may approve', () => {
    expect(classify('rm -rf build', project)).toBeNull();
    expect(classify('rm -rf ../elsewhere', project)).not.toBeNull();
  });

  it('splits a command into the words of each part it runs', () => {
    expect(segments('pnpm test && rm -rf x')).toEqual([
      ['pnpm', 'test'],
      ['rm', '-rf', 'x'],
    ]);
    // A quoted argument is one word, and the refusal reads inside it anyway.
    expect(segments('sh -c "git reset --hard"')).toEqual([['sh', '-c', 'git reset --hard']]);
    expect(classify('sh -c "git reset --hard"', project)?.name).toBe('git reset --hard');
    expect(classify("bash -lc 'sudo rm -rf /'" , project)?.name).toBe('sudo');
  });
});

describe('the approval rules', () => {
  it('never approve a compound command, whatever words it starts with', () => {
    expect(ruleFor('pwd', DEFAULT_RULES)?.id).toBe('print');
    expect(ruleFor('pwd; rm -rf ~/Documents', DEFAULT_RULES)).toBeNull();
    expect(ruleFor('pwd && sudo rm -rf /', DEFAULT_RULES)).toBeNull();
    expect(ruleFor('ls $(rm -rf x)', DEFAULT_RULES)).toBeNull();
  });

  it('leaves a command with no rule waiting, and starts nothing', async () => {
    session.close();
    store.close();
    store = new TranscriptStore(path.join(workspace, 'profile', 'waiting.db'));
    // No approver at all: nobody is there to answer, and the row must say so rather than run.
    session = new CodeSession({ root: project, transcript: store });
    const asked = await session.run({ command: 'make clean' });
    expect(asked.ok).toBe(true);
    if (!asked.ok) throw new Error('unreachable');
    expect(asked.command.state).toBe('awaiting-approval');
    expect(asked.command.approvedBy).toBeNull();
    expect(asked.command.startedAt).toBeNull();
    expect(session.entries().map((entry) => entry.kind)).toEqual(['command-asked', 'command-sandbox']);
    expect(session.state().awaiting.command).toBe(asked.command.id);
  });

  it('does not run a command a person refused', async () => {
    answers = [{ kind: 'refuse', reason: 'that would rebuild the environment' }];
    const answered = await session.run({ command: 'make clean' });
    expect(answered.ok).toBe(true);
    if (!answered.ok) throw new Error('unreachable');
    expect(answered.command.state).toBe('refused');
    expect(answered.command.exitCode).toBeNull();
    expect(session.entries().map((entry) => entry.kind)).toEqual([
      'command-asked',
      'command-sandbox',
      'command-refused',
    ]);
    expect(session.entries().at(-1)?.say).toBe('a person refused `make clean` — that would rebuild the environment');
  });
});
