// @vitest-environment node
/**
 * Building the environment a rollout needs.
 *
 * No network, no install: the builder takes its command runner as an argument, so every rule that
 * matters — never inventing an interpreter, staging and moving, never trusting a half built
 * environment — is tested without waiting on a package index.
 */
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BASE_CANDIDATES,
  buildEnvironment,
  environmentAt,
  findBase,
  inWindow,
  interpreterVersion,
  resolveInterpreter,
  usableEnvironment,
  type CommandRunner,
} from '../src/main/env/index.ts';
import { ENV_FOLDER, ENV_MARKER, pythonMinFor, type EnvProgress } from '../src/shared/environment.ts';

let workspace: string;
let base: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-env-'));
  base = path.join(workspace, 'base-python');
  await writeFile(base, '#!/bin/sh\n', 'utf8');
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

/** A runner that behaves like venv plus pip, without either: it just creates the files. */
const fakeRunner =
  (log: string[][]): CommandRunner =>
  async (command, args) => {
    log.push([command, ...args]);
    if (args[0] === '-m' && args[1] === 'venv') {
      const staging = args[2]!;
      await mkdir(path.join(staging, 'bin'), { recursive: true });
      await writeFile(path.join(staging, 'bin', 'python'), '', 'utf8');
      return;
    }
    if (args[1] === 'pip') return;
    throw new Error(`unexpected command ${command} ${args.join(' ')}`);
  };

describe('an environment that was never built', () => {
  it('answers null rather than a path to nothing', async () => {
    expect(await usableEnvironment(workspace)).toBeNull();
  });

  it('refuses a run with a sentence naming what is missing', async () => {
    await expect(resolveInterpreter(workspace)).rejects.toThrow(`no simulation environment yet`);
  });

  it('refuses a configured interpreter that is not there, without falling back', async () => {
    const missing = path.join(workspace, 'python-that-is-not-here');
    await expect(resolveInterpreter(workspace, missing)).rejects.toThrow(`no interpreter at ${missing}`);
  });
});

describe('building it', () => {
  it('creates the environment, installs the pins and moves it into place', async () => {
    const log: string[][] = [];
    const progress: EnvProgress[] = [];
    const python = await buildEnvironment(
      { root: workspace, base, run: fakeRunner(log) },
      (entry) => progress.push(entry),
    );
    expect(python).toBe(environmentAt(workspace).python);
    expect(progress[0]).toEqual({ kind: 'step', text: `creating a virtual environment in ${environmentAt(workspace).folder}` });
    expect(progress.at(-1)).toEqual({ kind: 'done', python });

    /** The install ran against the staged interpreter, with the three pins, and nothing else. */
    const install = log.find((entry) => entry[1] === '-m' && entry[2] === 'pip')!;
    expect(install[3]).toBe('install');
    expect(install.join(' ')).toContain('gymnasium==1.0.0');
    expect(install.join(' ')).toContain('gym-pusht==0.1.8');
    expect(install.join(' ')).toContain('numpy<2');
    // The simulator is part of the one sim-venv spec, so a kinematic-only caller cannot leave
    // physics with an environment that has no MuJoCo.
    expect(install.join(' ')).toContain('mujoco==');

    const marker = JSON.parse(await readFile(environmentAt(workspace).marker, 'utf8'));
    expect(marker.packages).toHaveLength(4);
    expect(marker.packages.map((pin: { name: string }) => pin.name)).toContain('mujoco');
    expect(await usableEnvironment(workspace)).toBe(python);
    /** No staging folder survives a successful build. */
    const names = await readdir(workspace);
    expect(names.filter((name) => name.includes('.staging-'))).toEqual([]);
  });

  it('shares one build when two callers ask before the first has finished', async () => {
    const log: string[][] = [];
    const first = buildEnvironment({ root: workspace, base, run: fakeRunner(log) });
    const second = buildEnvironment({ root: workspace, base, run: fakeRunner(log) });
    const [one, two] = await Promise.all([first, second]);

    expect(one).toBe(two);
    expect(log.filter((entry) => entry[1] === '-m' && entry[2] === 'venv')).toHaveLength(1);
    expect(log.filter((entry) => entry[1] === '-m' && entry[2] === 'pip')).toHaveLength(1);
    expect(log.find((entry) => entry[1] === '-m' && entry[2] === 'pip')?.join(' ')).toContain('mujoco==');
    expect(await usableEnvironment(workspace)).toBe(one);
  });

  it('never answers a caller with a build of a different spec, three at once', async () => {
    /**
     * `lerobot-venv` grows its extras per test, so callers can name different specs for one
     * folder. Only a build of the caller's own spec may be shared: the others wait for it and
     * then build their own, so no caller silently receives an environment it did not ask for.
     */
    const log: string[][] = [];
    const ask = (extra: string) =>
      buildEnvironment({
        root: workspace,
        base,
        env: { folder: 'lerobot-venv', pins: [{ name: `lerobot[${extra}]`, version: '==0.7.0' }] },
        run: fakeRunner(log),
      });
    const answers = await Promise.all([ask('aloha'), ask('pusht'), ask('libero')]);

    /** One folder, one interpreter path, and every caller was answered with it. */
    expect(new Set(answers)).toEqual(new Set([environmentAt(workspace, 'lerobot-venv').python]));
    const installs = log.filter((entry) => entry[1] === '-m' && entry[2] === 'pip').map((entry) => entry.join(' '));
    expect(installs).toHaveLength(3);
    for (const extra of ['aloha', 'pusht', 'libero']) {
      expect(installs.some((line) => line.includes(`lerobot[${extra}]==0.7.0`))).toBe(true);
    }
    const marker = JSON.parse(await readFile(environmentAt(workspace, 'lerobot-venv').marker, 'utf8'));
    expect(marker.packages).toHaveLength(1);
  });

  it('rejects both callers when the shared build fails, then lets a later caller retry', async () => {
    let installs = 0;
    const flaky: CommandRunner = async (_command, args) => {
      if (args[0] === '-m' && args[1] === 'venv') {
        const staging = args[2]!;
        await mkdir(path.join(staging, 'bin'), { recursive: true });
        await writeFile(path.join(staging, 'bin', 'python'), '', 'utf8');
        return;
      }
      if (args[1] === 'pip') {
        installs += 1;
        if (installs === 1) throw new Error('the network is gone');
        return;
      }
      throw new Error(`unexpected command ${command} ${args.join(' ')}`);
    };

    const first = buildEnvironment({ root: workspace, base, run: flaky });
    const second = buildEnvironment({ root: workspace, base, run: flaky });
    await expect(Promise.all([first, second])).rejects.toThrow('the network is gone');
    expect(await usableEnvironment(workspace)).toBeNull();

    const python = await buildEnvironment({ root: workspace, base, run: flaky });
    expect(installs).toBe(2);
    expect(await usableEnvironment(workspace)).toBe(python);
  });

  it('refuses to build from an interpreter that does not exist, and creates nothing', async () => {
    const log: string[][] = [];
    await expect(
      buildEnvironment({ root: workspace, base: path.join(workspace, 'nope'), run: fakeRunner(log) }),
    ).rejects.toThrow('builds from one that exists rather than guessing one');
    expect(log).toEqual([]);
    expect(await readdir(workspace)).not.toContain(ENV_FOLDER);
  });

  it('leaves a working environment untouched when a rebuild fails', async () => {
    await buildEnvironment({ root: workspace, base, run: fakeRunner([]) });
    const before = await readFile(environmentAt(workspace).marker, 'utf8');

    const failing: CommandRunner = async (_command, args) => {
      if (args[1] === 'pip') throw new Error('the network is gone');
      await mkdir(path.join(args[2]!, 'bin'), { recursive: true });
      await writeFile(path.join(args[2]!, 'bin', 'python'), '', 'utf8');
    };
    const progress: EnvProgress[] = [];
    await expect(
      buildEnvironment({ root: workspace, base, run: failing }, (entry) => progress.push(entry)),
    ).rejects.toThrow('the environment was not built');

    expect(progress.at(-1)?.kind).toBe('failed');
    expect(await readFile(environmentAt(workspace).marker, 'utf8')).toBe(before);
    expect(await usableEnvironment(workspace)).toBe(environmentAt(workspace).python);
    const names = await readdir(workspace);
    expect(names.filter((name) => name.includes('.staging-'))).toEqual([]);
  });

  it('does not trust a folder with an interpreter and no marker', async () => {
    const location = environmentAt(workspace);
    await mkdir(path.join(location.folder, 'bin'), { recursive: true });
    await writeFile(location.python, '', 'utf8');
    expect(await usableEnvironment(workspace)).toBeNull();
  });

  it('does not trust a marker whose interpreter has gone', async () => {
    await buildEnvironment({ root: workspace, base, run: fakeRunner([]) });
    const location = environmentAt(workspace);
    const marker = JSON.parse(await readFile(location.marker, 'utf8'));
    await writeFile(location.marker, JSON.stringify({ ...marker, python: path.join(workspace, 'gone', 'python') }), 'utf8');
    expect(await usableEnvironment(workspace)).toBeNull();
    expect(ENV_MARKER).toBe('kepler-environment.json');
  });
});

describe('resolving an interpreter for a run', () => {
  it('prefers what it was told to use', async () => {
    await buildEnvironment({ root: workspace, base, run: fakeRunner([]) });
    const chosen = path.join(workspace, 'system-python');
    await writeFile(chosen, '', 'utf8');
    expect(await resolveInterpreter(workspace, chosen)).toBe(chosen);
  });

  it('falls back to the one it built', async () => {
    const built = await buildEnvironment({ root: workspace, base, run: fakeRunner([]) });
    expect(await resolveInterpreter(workspace)).toBe(built);
  });
});

describe('choosing an interpreter by asking', () => {
  /** A runner that answers a version question with whichever version the path pretends to be. */
  const versioned =
    (versions: Record<string, string>): CommandRunner =>
    async (command, args, onLine) => {
      if (args[0] === '-c') {
        const version = versions[command];
        if (version === undefined) throw new Error(`${command} is not a python`);
        answered.push(version);
        onLine(version);
        return;
      }
      throw new Error(`unexpected ${command} ${args.join(' ')}`);
    };
  let answered: string[] = [];

  beforeEach(() => {
    answered = [];
  });

  it('accepts the window gym-pusht has wheels for and nothing outside it', () => {
    expect(inWindow([3, 10], [3, 10])).toBe(true);
    expect(inWindow([3, 10], pythonMinFor('linux-x64'))).toBe(false);
    expect(inWindow([3, 11], pythonMinFor('linux-x64'))).toBe(true);
    expect(inWindow([3, 10], pythonMinFor('darwin-x64'))).toBe(true);
    expect(inWindow([3, 10], pythonMinFor('darwin-arm64'))).toBe(false);
    expect(inWindow([3, 13])).toBe(true);
    expect(inWindow([3, 9])).toBe(false);
    expect(inWindow([3, 14])).toBe(false);
    expect(inWindow([2, 7])).toBe(false);
  });

  it('reads a version from the interpreter itself', async () => {
    await writeFile(base, '#!/bin/sh\n', 'utf8');
    expect(await interpreterVersion(base, versioned({ [base]: '3 13' }))).toEqual([3, 13]);
  });

  it('passes over a version below the window and names what it passed', async () => {
    const tooOld = path.join(workspace, 'py-old');
    const good = path.join(workspace, 'py-good');
    await writeFile(tooOld, '', 'utf8');
    await writeFile(good, '', 'utf8');
    const choice = await findBase([tooOld, path.join(workspace, 'missing'), good], versioned({ [tooOld]: '3 9', [good]: '3 13' }));
    expect(choice.base).toBe(good);
    expect(choice.version).toBe('3.13');
    expect(choice.tried).toEqual([
      { command: tooOld, version: '3.9' },
      { command: path.join(workspace, 'missing'), version: null },
      { command: good, version: '3.13' },
    ]);
  });

  it('refuses with the versions it actually found rather than saying no python', async () => {
    const tooNew = path.join(workspace, 'py-new');
    await writeFile(tooNew, '', 'utf8');
    await expect(findBase([tooNew], versioned({ [tooNew]: '3 15' }))).rejects.toThrow(
      `no interpreter between 3.10 and 3.13 on this machine: ${tooNew} is 3.15`,
    );
  });

  it('looks where a Mac keeps its pythons, newest usable first', () => {
    expect(BASE_CANDIDATES[0]).toContain('python3.13');
    expect(BASE_CANDIDATES.some((candidate) => candidate.includes('/Library/Frameworks/Python.framework/Versions/3.12/'))).toBe(true);
    expect(BASE_CANDIDATES.at(-1)).toBe('/usr/bin/python3');
  });
});
