// @vitest-environment node
/**
 * The four URDF descriptions K8 compares against their MJCF twins.
 *
 * `docs/simulators-urdf.json` is the record: one entry per model with the upstream repository, the
 * pin, the licence, the sha256 of the description as installed and what MuJoCo 3.4.0 did with it.
 * This test is the half that can fail — it recomputes the digest of the cache copy and counts the
 * meshes, so a record that drifts from the files it names is caught rather than quoted.
 *
 * The cache is populated by `sim/fetch_urdf.py`, which reaches the network, so this file skips when
 * the cache is absent and says which run installs it. The record's own shape is asserted either way,
 * because a record is a claim even where the files are missing.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const RECORD = path.join(ROOT, 'docs', 'simulators-urdf.json');
const CACHE = path.join(ROOT, '.cache', 'conformance', 'urdf');

interface UrdfSource {
  readonly id: string;
  readonly label: string;
  readonly repo: string;
  readonly pin: string;
  readonly licence: string;
  readonly sourcePath: string;
  readonly installedPath: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly meshFiles: number;
  readonly meshDigest: string | null;
  readonly meshesInstalled: boolean;
  readonly meshesNote?: string;
  readonly compiled: {
    readonly attempted: boolean;
    readonly compiles?: boolean;
    readonly error?: string;
    readonly mujoco?: string;
    readonly njnt?: number;
    readonly nq?: number;
    readonly bodies?: readonly string[];
  };
}

const record = JSON.parse(readFileSync(RECORD, 'utf8')) as { note: string; sources: UrdfSource[] };
const byId = new Map(record.sources.map((source) => [source.id, source]));
const cached = existsSync(path.join(CACHE, 'panda', 'model.urdf'));
const mujoco = existsSync(PYTHON) && spawnSync(PYTHON, ['-c', 'import mujoco'], { timeout: 10_000 }).status === 0;

function sha256(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

describe('the URDF pin record', () => {
  it('names the four models with a pin, a licence and a digest each', () => {
    expect([...byId.keys()].sort()).toEqual(['crazyflie', 'g1', 'panda', 'stretch']);
    for (const source of record.sources) {
      expect(source.pin).toMatch(/^[0-9a-f]{40}$/);
      expect(source.repo).toMatch(/^https:\/\/github\.com\//);
      expect(source.licence.length).toBeGreaterThan(0);
      expect(source.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(source.bytes).toBeGreaterThan(0);
      expect(source.installedPath.startsWith('.cache/conformance/urdf/')).toBe(true);
    }
  });

  it('says which descriptions it could not compile, and why', () => {
    for (const source of record.sources) {
      if (source.compiled.compiles === true) {
        expect(source.compiled.mujoco).toBe('3.4.0');
        continue;
      }
      expect(source.meshesInstalled).toBe(false);
      expect((source.meshesNote ?? '').length).toBeGreaterThan(20);
      expect(source.compiled.attempted).toBe(false);
    }
  });
});

describe.skipIf(!cached)('the installed descriptions', () => {
  it('hold the bytes their record claims', () => {
    for (const source of record.sources) {
      const file = path.join(ROOT, source.installedPath);
      expect(existsSync(file)).toBe(true);
      expect(sha256(file)).toBe(source.sha256);
    }
  });

  it('install every mesh the Panda description names, by basename', () => {
    const panda = byId.get('panda');
    expect(panda).toBeDefined();
    const directory = path.dirname(path.join(ROOT, (panda as UrdfSource).installedPath));
    const text = readFileSync(path.join(ROOT, (panda as UrdfSource).installedPath), 'utf8');
    const named = [...text.matchAll(/filename="([^"]+)"/g)].map((match) => path.basename(match[1] as string));
    expect(named.length).toBeGreaterThan(10);
    const installed = new Set(readdirSync(directory));
    for (const mesh of named) expect(installed.has(mesh)).toBe(true);
    expect((panda as UrdfSource).meshFiles).toBe(new Set(named).size);
  });

  it.skipIf(!mujoco)('compiles the Panda URDF to the same joint count as the MJCF twin', () => {
    const panda = byId.get('panda') as UrdfSource;
    const script = [
      'import mujoco, json, sys',
      'urdf = mujoco.MjModel.from_xml_path(sys.argv[1])',
      'print(json.dumps({"njnt": int(urdf.njnt), "nq": int(urdf.nq)}))',
    ].join('\n');
    const result = spawnSync(PYTHON, ['-c', script, path.join(ROOT, panda.installedPath)], { timeout: 60_000, encoding: 'utf8' });
    expect(result.status).toBe(0);
    const compiled = JSON.parse(result.stdout.trim()) as { njnt: number; nq: number };
    expect(compiled.njnt).toBe(9);
    expect(compiled.nq).toBe(9);
    expect(panda.compiled.njnt).toBe(compiled.njnt);
  });
});
