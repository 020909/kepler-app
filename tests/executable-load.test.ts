// @vitest-environment node
/**
 * The approved executable-load path.
 *
 * The real `sim/load.py` runs against stand-in `mujoco` and `xacro` modules, so the test needs neither
 * MuJoCo nor Xacro. It proves the worker loads an MJCF, expands a Xacro, tags the answer
 * `executable-load`, refuses an unapproved request, refuses a path outside the root, and is killed
 * on the timeout it was given.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runExecutableLoad } from '../src/main/discovery/executable-load.ts';

const APPROVAL = { approvedBy: 'aly', approvedAt: '2026-12-01T00:00:00.000Z', reason: 'load this scene once' };

let root: string;
let simRoot: string;

async function installWorker(): Promise<void> {
  const source = await readFile(path.resolve('sim/load.py'), 'utf8');
  await mkdir(path.join(simRoot, 'sim'), { recursive: true });
  await writeFile(path.join(simRoot, 'sim', 'load.py'), source, 'utf8');
  await writeFile(
    path.join(simRoot, 'sim', 'mujoco.py'),
    [
      'class MjModel:',
      '    @classmethod',
      '    def from_xml_path(cls, target):',
      '        return cls()',
      '    nbody = 3',
      '    njnt = 2',
      '    nq = 2',
      '    nu = 2',
      '__version__ = "3.4.0"',
    ].join('\n'),
    'utf8',
  );
  await writeFile(
    path.join(simRoot, 'sim', 'xacro.py'),
    [
      'class Document:',
      '    def toxml(self):',
      "        return '<robot name=\"expanded\"/>'",
      'def process_file(target):',
      '    return Document()',
    ].join('\n'),
    'utf8',
  );
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'kepler-load-root-'));
  simRoot = await mkdtemp(path.join(tmpdir(), 'kepler-load-sim-'));
  await writeFile(path.join(root, 'scene.mjcf'), '<mujoco model="desk"/>\n', 'utf8');
  await writeFile(path.join(root, 'robot.xacro'), '<robot name="x"/>\n', 'utf8');
  await installWorker();
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(simRoot, { recursive: true, force: true });
});

describe('the approved executable load', () => {
  it('loads one MJCF and tags the answer executable-load', async () => {
    const result = await runExecutableLoad({
      root,
      path: 'scene.mjcf',
      format: 'mjcf',
      approval: APPROVAL,
      simRoot,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.kind).toBe('executable-load');
    expect(result.path).toBe('scene.mjcf');
    expect(result.provenance.source).toBe('executable-load');
    expect(result.provenance.file).toBe('scene.mjcf');
    expect(result.provenance.note).toContain('aly');
    expect(result.details['kind']).toBe('loaded');
    expect(result.details['bodies']).toBe(3);
    expect(result.details['version']).toBe(1);
  });

  it('expands one Xacro and carries its hash', async () => {
    const result = await runExecutableLoad({
      root,
      path: 'robot.xacro',
      format: 'xacro',
      approval: APPROVAL,
      simRoot,
    });
    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
    expect(result.ok).toBe(true);
    expect(result.details['kind']).toBe('expanded');
    expect(result.details['bytes']).toBeGreaterThan(0);
    expect(String(result.details['sha256'])).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses before starting a worker when no person approved it', async () => {
    const result = await runExecutableLoad({
      root,
      path: 'scene.mjcf',
      format: 'mjcf',
      approval: { ...APPROVAL, approvedBy: '' },
      simRoot,
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('an unapproved load ran');
    expect(result.error.code).toBe('NOT_APPROVED');
  });

  it('refuses a file outside the project root', async () => {
    const result = await runExecutableLoad({
      root,
      path: '../outside.mjcf',
      format: 'mjcf',
      approval: APPROVAL,
      simRoot,
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('a path outside the root ran');
    expect(result.error.code).toBe('PATH_OUTSIDE_ROOT');
  });

  it('kills a load that misses its timeout and says so', async () => {
    await writeFile(
      path.join(simRoot, 'sim', 'mujoco.py'),
      [
        'import time',
        'class MjModel:',
        '    @classmethod',
        '    def from_xml_path(cls, target):',
        '        time.sleep(2)',
        '        return cls()',
        '    nbody = 1',
        '    njnt = 0',
        '    nq = 0',
        '    nu = 0',
      ].join('\n'),
      'utf8',
    );
    const started = Date.now();
    const result = await runExecutableLoad({
      root,
      path: 'scene.mjcf',
      format: 'mjcf',
      approval: APPROVAL,
      timeoutMs: 100,
      simRoot,
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('a slow load returned success');
    expect(result.error.code).toBe('LOAD_TIMEOUT');
    expect(Date.now() - started).toBeLessThan(1_500);
  });
});
