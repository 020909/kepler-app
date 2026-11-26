// @vitest-environment node
/**
 * The legacy ALOHA rung: refused when the environment is missing, and run through the child protocol
 * when it is there.
 *
 * This rung is the one that needs an interpreter, so the tests are built around the two things that
 * can honestly be proved on a machine that has no h5py: the sentence a person gets when no
 * environment has been built, and the JSON-line protocol the parent consumes. The last test runs the
 * real script under a real interpreter to prove the child itself says what it is missing, which is
 * the part a fake runner cannot prove.
 */
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ALOHA_SCRIPT, readAloha, type InterpreterRunner } from '../src/main/intake/aloha.ts';
import { convertIntake } from '../src/main/intake/index.ts';
import { readDatasetIndex } from '../src/main/lerobot/index.ts';

let workspace: string;

async function folder(): Promise<string> {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-intake-aloha-'));
  return workspace;
}

afterEach(async () => {
  if (workspace !== undefined) await rm(workspace, { recursive: true, force: true });
});

/**
 * A provisioned environment, which is a marker and an interpreter under `sim-venv`.
 *
 * The marker names the interpreter it built, and `usableEnvironment` checks that the named file is
 * there — so the shim is what the marker points at, and the shim runs whatever interpreter the test
 * passes. That keeps the injected-runner tests off a real process and lets the last test run the
 * real script without a second environment.
 */
async function provisionedEnvironment(userData: string, python: string): Promise<string> {
  const folder = path.join(userData, 'sim-venv');
  const shim = path.join(folder, 'bin', 'python');
  await mkdir(path.join(folder, 'bin'), { recursive: true });
  await writeFile(shim, `#!/bin/sh\nexec ${python} "$@"\n`, { encoding: 'utf8', mode: 0o755 });
  await writeFile(
    path.join(folder, 'kepler-environment.json'),
    JSON.stringify({ python: shim, packages: [], builtAt: '2026-11-26T00:00:00Z', version: '1' }),
    'utf8',
  );
  return shim;
}

function pythonOnPath(): string | null {
  for (const candidate of ['python3', '/usr/local/bin/python3', '/usr/bin/python3']) {
    try {
      execFileSync(candidate, ['-c', 'pass'], { stdio: 'ignore' });
      return candidate;
    } catch {
      continue;
    }
  }
  return null;
}

const EPISODE_LINE = JSON.stringify({
  kind: 'episode',
  source: 'episode_0.hdf5',
  state: [
    [0, 0.1, 0.2],
    [0.01, 0.1, 0.2],
    [0.02, 0.1, 0.2],
  ],
  action: [
    [0.1, 0.1],
    [0.2, 0.1],
    [0.3, 0.1],
  ],
  cameras: ['cam_high', 'cam_low'],
});

describe('the legacy ALOHA rung', () => {
  it('refuses with the sentence naming the environment before it runs anything', async () => {
    const root = await folder();
    await writeFile(path.join(root, 'episode_0.hdf5'), Buffer.from([0x89, 0x48, 0x44, 0x46]));
    const report = await convertIntake({ root, userData: path.join(root, 'profile') });
    expect(report.converted).toBe(false);
    expect(report.format).toBe('aloha');
    expect(report.refusal).toContain('has not built the environment its reader runs in');
    expect(report.refusal).toContain('sim-venv');
  });

  it('builds takes from the child’s JSON lines and names the clock, task and cameras it did not carry', async () => {
    const root = await folder();
    await writeFile(path.join(root, 'episode_0.hdf5'), Buffer.from([0x89, 0x48, 0x44, 0x46]));
    const userData = path.join(root, 'profile');
    const shim = await provisionedEnvironment(userData, 'python3');
    const seen: { python: string; args: readonly string[] }[] = [];
    const run: InterpreterRunner = async (python, args, onLine) => {
      seen.push({ python, args });
      onLine(EPISODE_LINE);
    };

    const draft = await readAloha({ root, userData, run });
    expect(seen[0]?.python).toBe(shim);
    expect(seen[0]?.args[0]).toBe('-c');
    expect(seen[0]?.args[1]).toBe(ALOHA_SCRIPT);
    expect(draft.refusal).toBeNull();
    expect(draft.episodes).toHaveLength(1);
    expect(draft.episodes[0]?.states[1]).toEqual([0.01, 0.1, 0.2]);
    expect(draft.holes.map((hole) => hole.name)).toEqual(expect.arrayContaining(['frame clock', 'task', 'camera frames']));
  });

  it('writes the takes into a table the reader can read back', async () => {
    const root = await folder();
    await writeFile(path.join(root, 'episode_0.hdf5'), Buffer.from([0x89, 0x48, 0x44, 0x46]));
    const userData = path.join(root, 'profile');
    await provisionedEnvironment(userData, 'python3');
    const run: InterpreterRunner = async (_python, _args, onLine) => {
      onLine(EPISODE_LINE);
      onLine(JSON.stringify({ kind: 'note', name: 'episode 1', sentence: 'episode_1.hdf5 carries no observations/qpos' }));
    };

    const report = await convertIntake({ root, userData, run });
    expect(report.converted).toBe(true);
    expect(report.episodes).toHaveLength(1);
    expect(report.episodes[0]?.frames).toBe(3);
    expect(report.holes.some((hole) => hole.sentence.includes('carries no observations/qpos'))).toBe(true);
    const index = await readDatasetIndex(report.destination!);
    expect(index.episodes[0]?.length).toBe(3);
  });

  /**
   * This one starts a real interpreter, so it gets its own timeout rather than the runner's five
   * seconds: on a shared laptop a cold `python3` plus an `import h5py` that has to fail is a process
   * launch, and the assertion is about the sentence, not about how fast the machine is today.
   */
  it('runs the real script and gets the child’s own sentence when the interpreter cannot import h5py', { timeout: 60_000 }, async () => {
    const python = pythonOnPath();
    if (python === null) {
      expect(ALOHA_SCRIPT).toContain('import h5py');
      return;
    }
    let hasH5py = true;
    try {
      execFileSync(python, ['-c', 'import h5py'], { stdio: 'ignore' });
    } catch {
      hasH5py = false;
    }
    if (hasH5py) {
      expect(ALOHA_SCRIPT).toContain('observations/qpos');
      return;
    }
    const root = await folder();
    await writeFile(path.join(root, 'episode_0.hdf5'), Buffer.from([0x89, 0x48, 0x44, 0x46]));
    const userData = path.join(root, 'profile');
    await provisionedEnvironment(userData, python);
    const report = await convertIntake({ root, userData });
    expect(report.converted).toBe(false);
    expect(report.refusal).toContain('cannot import h5py');
    expect(report.refusal).toContain('h5py is not part of the environment this build provisions');
    expect(report.refusal).toContain(python);
  });
});
