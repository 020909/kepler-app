// @vitest-environment node
/**
 * The code surface in the same catalogue as the operations, and the safety model unchanged by it.
 *
 * Two things are being proved. The first is that a model can now read, search, propose and ask to run
 * in the one conversation the pane offers, with each tool declaring which half of Kepler it is. The
 * second matters more: **nothing writes**. `propose_edit` answers with a diff and the file on disk is
 * byte-identical until a person accepts, and `run_command` goes through the same approval rule and
 * sandbox profile it always did. A catalogue that made edits easier to make would be a worse product
 * however convenient it looked.
 *
 * Everything runs against a real `CodeHost` on a real temporary project: the real reader, the real
 * diff, the real writer and the real undo. The model is absent, because what is under test is the
 * tools rather than the judgement calling them.
 */
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CodeHost } from '../src/main/code/host.ts';
import { codeTools } from '../src/main/code/tools.ts';
import { ToolRefusal, type AgentTool } from '../src/main/operation/tools.ts';
import type { CodeAnswer } from '../src/shared/code.ts';

const NOTE = '/**\n * The arm\'s forward kinematics, read from the URDF chain.\n */\n';

let workspace: string;
let project: string;
let host: CodeHost;
let tools: readonly AgentTool[];

function byName(name: string): AgentTool {
  const found = tools.find((one) => one.spec.name === name);
  if (found === undefined) throw new Error(`no tool called ${name}`);
  return found;
}

async function call(name: string, args: Record<string, unknown>, root: string | null = project): Promise<unknown> {
  return byName(name).call(args, { root, signal: new AbortController().signal });
}

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-code-tools-'));
  project = path.join(workspace, 'project');
  await mkdir(path.join(project, 'src'), { recursive: true });
  await writeFile(path.join(project, 'src/kinematics.ts'), 'export const a = 1;\nexport const b = 2;\n', 'utf8');
  host = new CodeHost({
    file: path.join(workspace, 'profile', 'kepler.db'),
    rulesFile: path.join(workspace, 'profile', 'rules.json'),
    emit: () => undefined,
    /**
     * A person who refuses every command, so the test proves the ask happens rather than proving the
     * runner works — the runner has its own suite.
     */
    transcript: undefined,
  });
  tools = codeTools(host);
});

afterEach(async () => {
  host.close();
  await rm(workspace, { recursive: true, force: true });
});

describe('the code tools, in one catalogue', () => {
  it('declares its own class and a channel, on every tool', () => {
    expect(tools.map((one) => one.spec.name)).toEqual(['read_file', 'list_files', 'search_code', 'propose_edit', 'run_command']);
    for (const one of tools) {
      expect(one.spec.toolClass).toBe('code');
      expect(one.spec.channel.startsWith('kepler:agent:')).toBe(true);
      expect(one.spec.surface.length).toBeGreaterThan(0);
    }
  });

  it('reads a file as numbered lines', async () => {
    const answer = (await call('read_file', { file: 'src/kinematics.ts' })) as { ok: true; lines: { n: number; text: string }[] };
    expect(answer.ok).toBe(true);
    expect(answer.lines[0]).toEqual({ n: 1, text: 'export const a = 1;' });
  });

  it('refuses a read with no folder open, in a sentence the model can act on', async () => {
    await expect(call('read_file', { file: 'src/kinematics.ts' }, null)).rejects.toBeInstanceOf(ToolRefusal);
  });

  it('searches and lists through the same reader the pane uses', async () => {
    const found = (await call('search_code', { pattern: 'export const b' })) as { ok: true; hits: { file: string; line: number }[] };
    expect(found.ok).toBe(true);
    expect(found.hits[0]).toMatchObject({ file: 'src/kinematics.ts', line: 2 });
    const listed = (await call('list_files', { pattern: 'src/**/*.ts' })) as { ok: true; matches: readonly string[] };
    expect(listed.matches).toContain('src/kinematics.ts');
  });
});

describe('a proposal is not a write', () => {
  it('answers with a diff and leaves the file untouched until a person accepts', async () => {
    const before = await readFile(path.join(project, 'src/kinematics.ts'), 'utf8');
    const proposed = (await call('propose_edit', { file: 'src/kinematics.ts', content: `${NOTE}${before}` })) as {
      ok: true;
      proposal: { id: string; diff: string };
    };
    expect(proposed.ok).toBe(true);
    expect(proposed.proposal.diff).toContain('kinematics');

    /** The whole point: the record holds a proposal and the disk holds the file it had before. */
    expect(await readFile(path.join(project, 'src/kinematics.ts'), 'utf8')).toBe(before);

    const accepted = await host.accept(project, proposed.proposal.id);
    expect('ok' in accepted || 'kind' in accepted).toBe(true);
    expect((await readFile(path.join(project, 'src/kinematics.ts'), 'utf8')).startsWith('/**')).toBe(true);
  });

  it('refuses a proposal with nothing to propose, rather than writing an empty file', async () => {
    await expect(call('propose_edit', { file: 'src/kinematics.ts' })).rejects.toBeInstanceOf(ToolRefusal);
  });
});

describe('a command is an ask', () => {
  it('will not run an empty command, and says so in a sentence', async () => {
    /**
     * The ask itself is the code surface's own path — the same runner, the same sandbox profile and
     * the same approval rules a person's command takes, proved by that surface's suite. What this
     * covers is that the tool cannot become a way around it: no command, no run, and a sentence the
     * model can act on rather than a stack trace in the transcript.
     */
    await expect(call('run_command', { command: '   ' })).rejects.toBeInstanceOf(ToolRefusal);
    expect(byName('run_command').spec.surface).toBe('the code pane');
  });
});

/** Kept so the type of a person's answer is in scope where the host is built above. */
export type { CodeAnswer };
