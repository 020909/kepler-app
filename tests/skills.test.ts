// @vitest-environment node
/**
 * Skills, held to three claims: the format parses what it documents, the nearest root wins, and a
 * built-in never names a tool this build does not have.
 *
 * The last claim is the one that matters most, and it is why this file builds the application's own
 * catalogue: the registrars mount the tools, the built-ins name the tools their steps use, and a
 * built-in that named a tool nobody declared would fail here rather than in front of a person.
 *
 * The folders under test are temporary ones, so nothing here reads the machine's real skill folder
 * or the repository's.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ledger } from '../src/main/ai/ledger.ts';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { CodeHost } from '../src/main/code/host.ts';
import { DesignBook } from '../src/main/designs/index.ts';
import { FitRunner } from '../src/main/fit/index.ts';
import { createIpcRegistrars, type IpcDeps } from '../src/main/ipc/registry.ts';
import { Launcher } from '../src/main/launch/index.ts';
import { RigSession } from '../src/main/rig/session.ts';
import { SearchIndex } from '../src/main/search/index.ts';
import { SkillLibrary, PROJECT_SKILLS } from '../src/main/skills/index.ts';
import { BUILTIN_SKILLS } from '../src/main/skills/builtin.ts';
import { skillTools } from '../src/main/ipc/skills.ts';
import { SKILL_READ } from '../src/main/skills/channel.ts';
import { SweepBook } from '../src/main/sweep/index.ts';
import { TakeQueryBook } from '../src/main/takes/index.ts';
import { TerminalHost } from '../src/main/terminal/index.ts';
import { ToolRefusal } from '../src/main/operation/tools.ts';
import { NO_SKILLS, parseSkill, skillSentence, splitFrontmatter, stepsOf } from '../src/shared/skills.ts';
import { SKILL_PACKS } from '../src/shared/skill-packs.ts';

const made: string[] = [];

async function folder(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  made.push(dir);
  return dir;
}

/** Write one skill folder under a root. */
async function writeSkill(root: string, id: string, text: string): Promise<void> {
  const dir = path.join(root, id);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'SKILL.md'), text, 'utf8');
}

const SAMPLE = `---
name: tidy-logs
title: Tidy the logs
description: Fold a run's log into one line.
tools: read_file, run_command
---

1. Read the log with \`read_file\`.
2. Run the fold with \`run_command\`.
`;

afterEach(async () => {
  for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe('the format', () => {
  it('splits frontmatter from the body and reads numbered steps', () => {
    const { fields, body } = splitFrontmatter(SAMPLE);
    expect(fields['name']).toBe('tidy-logs');
    expect(fields['tools']).toBe('read_file, run_command');
    expect(stepsOf(body)).toHaveLength(2);
    expect(stepsOf(body)[0]).toMatchObject({ index: 1, text: 'Read the log with `read_file`.' });
  });

  it('parses a skill into the view every surface prints', () => {
    const parsed = parseSkill({ id: 'tidy-logs', text: SAMPLE, source: 'user', folder: '/tmp/x/tidy-logs' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value).toMatchObject({ id: 'tidy-logs', title: 'Tidy the logs', source: 'user' });
    expect(parsed.value.tools).toEqual(['read_file', 'run_command']);
    expect(skillSentence(parsed.value)).toBe('Tidy the logs · 2 steps · read_file, run_command');
  });

  it('refuses a bad id, a name that disagrees with its folder, and a skill with no steps', () => {
    const badId = parseSkill({ id: 'Not An Id', text: SAMPLE, source: 'user', folder: '/tmp/x' });
    expect(badId.ok).toBe(false);
    if (badId.ok) return;
    expect(badId.refusal.code).toBe('bad-id');

    const mismatch = parseSkill({ id: 'tidy-logs', text: SAMPLE.replace('name: tidy-logs', 'name: other'), source: 'user', folder: '/tmp/x/tidy-logs' });
    expect(mismatch.ok).toBe(false);
    if (mismatch.ok) return;
    expect(mismatch.refusal.code).toBe('no-name');
    expect(mismatch.refusal.sentence).toContain('other');

    const empty = parseSkill({ id: 'tidy-logs', text: '---\nname: tidy-logs\n---\n\njust prose, no list\n', source: 'user', folder: '/tmp/x/tidy-logs' });
    expect(empty.ok).toBe(false);
    if (empty.ok) return;
    expect(empty.refusal.code).toBe('no-steps');
  });
});

describe('the library', () => {
  it('lists the twelve built-ins on a first launch, and says so when there are none', async () => {
    const user = await folder('kepler-skills-user-');
    const library = new SkillLibrary({ user });
    const listed = await library.list(null);
    /** K31 added the model-test skills; the SOTA pass added the seven investigation procedures. */
    expect(listed.skills.map((one) => one.id).sort()).toEqual([
      'audit-urdf',
      'dataset-surgery',
      'dataset-triage',
      'failure-clusters',
      'fine-tune',
      'physics-rollout',
      'preflight-hardware',
      'ros2-bag-debug',
      'run-comparison',
      'set-up-ab',
      'sim-vs-real',
      'test-model',
    ]);
    expect(listed.sentence).toBe('');
    expect(listed.problems).toEqual([]);
    /**
     * A first launch with no folder at all still has the built-ins, so the empty sentence is not
     * reachable through a missing folder — it is the list's own answer when nothing parsed, which is
     * a build with a broken built-in rather than a person with no skills. It is asserted as the one
     * literal the settings section prints, so the wording lives in one place.
     */
    expect(NO_SKILLS).toContain('no skills yet');
  });

  it('lets a project’s copy outrank the person’s, which outranks the built-in', async () => {
    const user = await folder('kepler-skills-user-');
    const project = await folder('kepler-skills-project-');
    await writeSkill(user, 'audit-urdf', SAMPLE.replace(/tidy-logs/g, 'audit-urdf'));
    const userCopy = await new SkillLibrary({ user }).read('audit-urdf', null);
    expect(userCopy.ok).toBe(true);
    if (!userCopy.ok) return;
    expect(userCopy.value.source).toBe('user');

    await writeSkill(path.join(project, PROJECT_SKILLS), 'audit-urdf', SAMPLE.replace(/tidy-logs/g, 'audit-urdf').replace('Tidy the logs', 'Project copy'));
    const projectCopy = await new SkillLibrary({ user }).read('audit-urdf', project);
    expect(projectCopy.ok).toBe(true);
    if (!projectCopy.ok) return;
    expect(projectCopy.value.source).toBe('project');
    expect(projectCopy.value.title).toBe('Project copy');
  });

  it('keeps the good skills when one folder is broken, and names the broken one', async () => {
    const user = await folder('kepler-skills-user-');
    await writeSkill(user, 'good-one', SAMPLE.replace(/tidy-logs/g, 'good-one'));
    await writeSkill(user, 'bad-one', 'no frontmatter and no list\n');
    await mkdir(path.join(user, 'empty-one'), { recursive: true });
    const listed = await new SkillLibrary({ user }).list(null);
    expect(listed.skills.map((one) => one.id)).toContain('good-one');
    expect(listed.problems.map((one) => one.folder).sort()).toEqual(['bad-one', 'empty-one']);
  });

  it('refuses an unknown skill and lists the ones that exist', async () => {
    const user = await folder('kepler-skills-user-');
    const missing = await new SkillLibrary({ user }).read('nope', null);
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(missing.refusal.code).toBe('unknown-skill');
    expect(missing.refusal.sentence).toContain('audit-urdf');
  });
});

describe('against the application’s catalogue', () => {
  let workspace: string;
  let deps: IpcDeps;
  let code: CodeHost;
  let search: SearchIndex;

  beforeEach(async () => {
    workspace = await folder('kepler-skills-catalogue-');
    const ledger = new Ledger(path.join(workspace, 'profile', 'kepler.db'));
    const attempts = new AttemptBook({ file: path.join(workspace, 'profile', 'attempts.db') });
    code = new CodeHost({ file: path.join(workspace, 'profile', 'kepler.db'), rulesFile: path.join(workspace, 'profile', 'agent-rules.json'), emit: () => undefined });
    search = new SearchIndex({ file: path.join(workspace, 'profile', 'search.db') });
    deps = {
      userData: workspace,
      home: workspace,
      ledger,
      code,
      launcher: new Launcher({ book: attempts }),
      attempts,
      terminal: new TerminalHost({ file: path.join(workspace, 'profile', 'terminal.db'), spawn: () => { throw new Error('the skills harness opens no shell'); } }),
      rigs: new RigSession({ userData: workspace, open: async () => ({ ok: false, refusal: 'the skills harness connects no rig' }) }),
      designs: new DesignBook({ file: path.join(workspace, 'profile', 'designs.db') }),
      sweeps: new SweepBook(path.join(workspace, 'profile', 'sweeps.db')),
      sweepRunner: { submit: async () => { throw new Error('no sweep'); }, poll: async () => { throw new Error('no sweep'); }, score: async () => { throw new Error('no score'); } },
      fits: new FitRunner({ book: attempts, driverFor: async () => { throw new Error('no fit'); } }),
      search: { index: search, rows: async () => [], verdictsAt: () => [], cwdOf: () => null },
      takes: new TakeQueryBook(path.join(workspace, 'profile', 'take-queries.json')),
      sightings: async () => new Map(),
      score: async () => { throw new Error('no score'); },
      basePython: () => null,
      corpusRigs: { read: async () => new Map(), write: async () => { throw new Error('no rig'); }, checkpointOf: async () => null },
      envProgress: () => undefined,
      sweepProgress: () => undefined,
      intakeProgress: () => undefined,
    };
  });

  afterEach(() => {
    code.close();
    search.close();
  });

  it('declares run_skill, and every tool a built-in names is a declared tool', async () => {
    const tools = createIpcRegistrars(deps).flatMap((group) => group.tools ?? []);
    const names = new Set(tools.map((one) => one.spec.name));
    expect(names.has('run_skill')).toBe(true);
    const library = new SkillLibrary({ user: path.join(workspace, '.kepler', 'skills') });
    const listed = await library.list(null);
    expect(listed.problems).toEqual([]);
    for (const skill of listed.skills) {
      for (const tool of skill.tools) {
        expect(names.has(tool), `${skill.id} names \`${tool}\`, which the catalogue does not declare`).toBe(true);
      }
    }
    /** A pack is not installed on this machine, but its text is shipped, so its tools are held now. */
    for (const pack of SKILL_PACKS) {
      for (const one of pack.skills) {
        const parsed = parseSkill({ id: one.id, text: one.text, source: 'builtin', folder: 'built-in' });
        expect(parsed.ok, parsed.ok ? '' : parsed.refusal.sentence).toBe(true);
        if (!parsed.ok) continue;
        for (const tool of parsed.value.tools) {
          expect(names.has(tool), `${pack.id}/${one.id} names \`${tool}\`, which the catalogue does not declare`).toBe(true);
        }
      }
    }
    expect(tools.find((one) => one.spec.name === 'run_skill')?.spec.channel).toBe(SKILL_READ);
  });

  it('returns the steps and the tools through the tool the agent calls', async () => {
    const library = new SkillLibrary({ user: path.join(workspace, '.kepler', 'skills') });
    const [run] = skillTools(library, SKILL_READ);
    const answer = (await run!.call({ name: 'audit-urdf' }, { root: null, signal: new AbortController().signal })) as { steps: string[]; tools: string[] };
    expect(answer.steps).toHaveLength(4);
    expect(answer.steps[0]).toContain('1. ');
    expect(answer.tools).toContain('run_command');
    await expect(run!.call({ name: 'nope' }, { root: null, signal: new AbortController().signal })).rejects.toBeInstanceOf(ToolRefusal);
  });

  it('keeps the twelve built-ins parseable as written', () => {
    expect(BUILTIN_SKILLS.map((one) => one.id)).toEqual([
      'audit-urdf',
      'set-up-ab',
      'preflight-hardware',
      'test-model',
      'fine-tune',
      'dataset-triage',
      'failure-clusters',
      'run-comparison',
      'sim-vs-real',
      'physics-rollout',
      'ros2-bag-debug',
      'dataset-surgery',
    ]);
    for (const one of BUILTIN_SKILLS) {
      const parsed = parseSkill({ id: one.id, text: one.text, source: 'builtin', folder: 'built-in' });
      expect(parsed.ok, parsed.ok ? '' : parsed.refusal.sentence).toBe(true);
    }
  });
});
