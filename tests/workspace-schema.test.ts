// @vitest-environment node
/**
 * The workspace report and its JSON Schema.
 *
 * Every field in the sample carries status, evidence and a reason; every entity carries the same
 * three facts about itself; the bounds say what the scan skipped. The schema test checks that the
 * published JSON mirrors those requirements rather than only existing.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  WORKSPACE_SCHEMA,
  type WorkspaceField,
  type WorkspaceReport,
  type WorkspaceStatus,
} from '../src/shared/workspace.ts';

const STATUSES: readonly WorkspaceStatus[] = ['found', 'inferred', 'unknown', 'error'];

function field<T>(value: T | null, status: WorkspaceStatus = value === null ? 'unknown' : 'found'): WorkspaceField<T> {
  return {
    value,
    status,
    evidence: value === null ? [] : [{ file: 'project/robot.urdf', line: 12 }],
    reason: value === null ? 'the scan did not find it' : 'read from the source',
  };
}

const SAMPLE: WorkspaceReport = {
  schema: WORKSPACE_SCHEMA,
  root: '/lab/project',
  generatedAt: '2026-12-01T00:00:00.000Z',
  robots: [
    {
      id: 'robot:so101',
      status: 'found',
      evidence: [{ file: 'project/robot.urdf', line: 1 }],
      reason: 'a URDF names the arm',
      name: field('SO-101'),
      source: field('project/robot.urdf'),
      links: field(8),
      joints: field(7),
    },
  ],
  sensors: [
    {
      id: 'sensor:overhead',
      status: 'inferred',
      evidence: [{ file: 'project/config.yaml', line: 4 }],
      reason: 'a camera key names it',
      kind: field('rgb', 'inferred'),
      frame: field('overhead', 'inferred'),
      hz: field(30, 'inferred'),
    },
  ],
  datasets: [
    {
      id: 'dataset:pusht',
      status: 'found',
      evidence: [{ file: 'project/data/meta/info.json', line: 1 }],
      reason: 'a LeRobot index declares it',
      format: field('lerobot'),
      episodes: field(206),
      fps: field(10),
    },
  ],
  worlds: [
    {
      id: 'world:table',
      status: 'found',
      evidence: [{ file: 'project/scene.mjcf', line: 1 }],
      reason: 'an MJCF file is present',
      format: field('mjcf'),
      path: field('project/scene.mjcf'),
    },
  ],
  simulators: [
    {
      id: 'simulator:mujoco',
      status: 'found',
      evidence: [{ file: 'project/requirements.txt', line: 8 }],
      reason: 'a pin names the engine',
      engine: field('mujoco'),
      version: field('3.4.0'),
    },
  ],
  policies: [
    {
      id: 'policy:act',
      status: 'found',
      evidence: [{ file: 'project/checkpoints/last', line: 1 }],
      reason: 'a checkpoint is on disk',
      family: field('act'),
      checkpoint: field('checkpoints/000400'),
    },
  ],
  commands: [
    {
      id: 'command:train',
      status: 'found',
      evidence: [{ file: 'project/README.md', line: 21 }],
      reason: 'the README prints a train command',
      argv: field(['python', 'train.py', 'seed=7']),
      cwd: field('/lab/project'),
    },
  ],
  compute: [
    {
      id: 'compute:local',
      status: 'found',
      evidence: [{ file: 'project/robot.urdf', line: 1 }],
      reason: 'this machine is the local target',
      kind: field('local'),
      hardware: field('8 cores, no GPU'),
      costPerHourUsd: field(0),
    },
  ],
  unknowns: [
    {
      id: 'unknown:gripper-mesh',
      status: 'unknown',
      evidence: [{ file: 'project/robot.urdf', line: 30 }],
      reason: 'the mesh file is named but not present',
      path: 'robots[0].links[3].mesh',
      needed: 'user',
    },
  ],
  diagnostics: [
    {
      id: 'diagnostic:mass-missing',
      status: 'error',
      evidence: [{ file: 'project/robot.urdf', line: 44 }],
      reason: 'a free body has no mass',
      code: 'MASS_MISSING_DYNAMIC',
      severity: 'error',
      message: 'link wrist_link is dynamic and has no mass',
    },
  ],
  bounds: {
    filesScanned: 42,
    filesSkipped: 3,
    bytesRead: 8192,
    seconds: 0.42,
    skipped: ['project/.git', 'project/assets/large.usd', 'project/cache'],
    cancelled: false,
  },
};

function everyFact(value: unknown, at = 'root'): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => everyFact(entry, `${at}[${index}]`));
    return;
  }
  if (value === null || typeof value !== 'object') return;
  const record = value as Record<string, unknown>;
  if ('value' in record) {
    expect(STATUSES, at).toContain(record['status']);
    expect(Array.isArray(record['evidence']), at).toBe(true);
    expect(typeof record['reason'], at).toBe('string');
    if (record['value'] === null) expect(record['status'], at).not.toBe('found');
  }
  if ('id' in record) {
    expect(STATUSES, at).toContain(record['status']);
    expect(Array.isArray(record['evidence']), at).toBe(true);
    expect(typeof record['reason'], at).toBe('string');
  }
  for (const [key, entry] of Object.entries(record)) everyFact(entry, `${at}.${key}`);
}

describe('the workspace report', () => {
  it('gives every field and every entity a status, evidence and a reason', () => {
    everyFact(SAMPLE);
    expect(SAMPLE.schema).toBe(WORKSPACE_SCHEMA);
    expect(SAMPLE.bounds.skipped).toHaveLength(3);
    expect(SAMPLE.unknowns[0]?.needed).toBe('user');
  });

  it('publishes a JSON Schema that mirrors the required facts', async () => {
    const file = path.resolve(import.meta.dirname, '../docs/schemas/workspace.v0.1.json');
    const schema = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    expect(schema['$schema']).toContain('2020-12');
    expect(schema['title']).toBe('Kepler workspace v0.1');
    expect((schema['properties'] as Record<string, { const?: string }>)['schema']?.const).toBe(WORKSPACE_SCHEMA);
    for (const key of ['robots', 'sensors', 'datasets', 'worlds', 'simulators', 'policies', 'commands', 'compute', 'unknowns', 'diagnostics', 'bounds']) {
      expect(schema['required'], key).toContain(key);
    }
    const defs = schema['$defs'] as Record<string, { required?: string[] }>;
    for (const name of ['robot', 'sensor', 'dataset', 'world', 'simulator', 'policy', 'command', 'compute', 'unknown', 'diagnostic']) {
      expect(defs[name], name).toBeDefined();
    }
    for (const fieldName of ['stringField', 'numberField', 'stringArrayField']) {
      expect(defs[fieldName]?.required, fieldName).toEqual(['value', 'status', 'evidence', 'reason']);
    }
    expect(defs['evidence']?.required).toEqual(['file', 'line']);
    expect(defs['bounds']?.required).toContain('cancelled');
  });
});
