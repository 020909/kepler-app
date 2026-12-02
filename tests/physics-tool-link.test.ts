// @vitest-environment node
/**
 * The tool link crosses the protocol, not just the TypeScript types.
 *
 * A5's protocol is JSON lines in and out of `sim/physics.py`. The first test pins the request shape;
 * the second runs the real Python entry point with a stand-in `mujoco` module, sends a body the
 * scene does not have and then the jaw body, and reads the refusals and the loaded answer back.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadCommand } from '../src/main/generate/physics.ts';
import { SO101_EMBODIMENT } from '../src/shared/embodiment/so101.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

/**
 * The interpreter that can import numpy, resolved the way the rest of the repo resolves it.
 *
 * The app spawns `sim/physics.py` with a Python the caller names, and the demo scripts in `scripts/`
 * name the project's virtualenv. A bare `python3` is whatever Homebrew last linked, which on this
 * machine is a 3.15 with no numpy, so the test spawns a process that dies on its first import and
 * reads zero answer lines. `KEPLER_PYTHON` wins, then the repo's own `.venv`, then PATH.
 */
function python(): string {
  const named = process.env['KEPLER_PYTHON'];
  if (named !== undefined && named !== '') return named;
  const venv = path.join(ROOT, '.venv', 'bin', 'python3');
  return existsSync(venv) ? venv : 'python3';
}

const FAKE_MUJOCO = [
  'from types import SimpleNamespace',
  '',
  'ARM_JOINTS = ("shoulder_pan", "shoulder_lift", "elbow_flex", "wrist_flex", "wrist_roll", "gripper")',
  'BODIES = {"cup": 2, "moving_jaw_so101_v1_link": 1}',
  'JOINTS = {name: index for index, name in enumerate(ARM_JOINTS)}',
  '',
  'class _Entity:',
  '    def __init__(self, identifier, name):',
  '        self.id = identifier',
  '        self.name = name',
  '',
  'class MjModel:',
  '    nbody = 3',
  '    nq = 6',
  '    nu = 6',
  '    njnt = 0',
  '    ngeom = 0',
  '    jnt_type = []',
  '    geom_bodyid = []',
  '    body_mass = [0.0, 0.1, 0.12]',
  '    body_inertia = [[0.0, 0.0, 0.0], [0.001, 0.0, 0.0], [0.0, 0.001, 0.0], [0.0, 0.0, 0.001]]',
  '    opt = SimpleNamespace(timestep=0.002)',
  '',
  '    @classmethod',
  '    def from_xml_string(cls, xml):',
  '        return cls()',
  '',
  '    def joint(self, key):',
  '        if isinstance(key, int):',
  '            return _Entity(key, ARM_JOINTS[key])',
  '        if key not in JOINTS:',
  '            raise KeyError(key)',
  '        return _Entity(JOINTS[key], key)',
  '',
  '    def body(self, name):',
  '        if name not in BODIES:',
  '            raise KeyError(name)',
  '        return _Entity(BODIES[name], name)',
  '',
  'class MjData:',
  '    def __init__(self, model):',
  '        self.warning = []',
  '',
  'class mjtJoint:',
  '    mjJNT_SLIDE = 3',
].join('\n');

describe('the physics load names the tool link', () => {
  it('puts the embodiment\'s tool body in the request', () => {
    const toolLink = SO101_EMBODIMENT.tools[0]!.link;
    expect(toolLink).toBe('moving_jaw_so101_v1_link');
    expect(loadCommand('<mujoco/>', toolLink)).toEqual({
      op: 'load',
      xml: '<mujoco/>',
      tool_link: 'moving_jaw_so101_v1_link',
    });
  });

  it('refuses a body the scene does not have, then loads the jaw by name', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'kepler-tool-link-'));
    try {
      await writeFile(path.join(directory, 'mujoco.py'), FAKE_MUJOCO);
      const child = spawnSync(python(), [path.join(ROOT, 'sim/physics.py')], {
        cwd: ROOT,
        encoding: 'utf8',
        timeout: 15_000,
        env: { ...process.env, PYTHONPATH: directory },
        input: [
          JSON.stringify({ id: 1, op: 'load', xml: '<mujoco/>', tool_link: 'missing_body' }),
          JSON.stringify({ id: 2, op: 'load', xml: '<mujoco/>', tool_link: 'moving_jaw_so101_v1_link' }),
          JSON.stringify({ id: 3, op: 'close' }),
          '',
        ].join('\n'),
      });
      expect(child.error).toBeUndefined();
      const answers = child.stdout
        .trim()
        .split('\n')
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      expect(answers).toHaveLength(3);
      expect(answers[0]?.kind).toBe('refused');
      expect(String(answers[0]?.reason)).toContain('missing_body');
      expect(answers[1]?.kind).toBe('loaded');
      expect(answers[1]?.joints).toContain('shoulder_pan');
      expect(answers[2]?.kind).toBe('closed');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
