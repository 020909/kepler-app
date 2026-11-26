// @vitest-environment node
/**
 * The rig: a file beside an attempt, and the sentences for what this machine cannot say.
 *
 * The failure this guards is a rig that answers with the reader's machine instead of the run's.
 * A rig is written once, before a run starts, and read by id — never reconstructed at read time.
 */
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectRig, hashedRows, readRigs, rigDirectory, writeRig } from '../src/main/rig/index.ts';
import { rigEquivalence } from '../src/shared/rig-drift.ts';
import {
  compareRigs,
  diffRigs,
  factLine,
  factRows,
  rigAbsences,
  rigLine,
  upgradeRig,
  type RigRecord,
  type RigRecordV1,
} from '../src/shared/rig.ts';

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-rig-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

function rig(overrides: Partial<RigRecord> = {}): RigRecord {
  return {
    version: 2,
    rigId: 'sim-alys-macbook-pro',
    kind: 'simulated',
    attemptId: '413',
    hostname: 'alys-macbook-pro',
    platform: 'darwin 25.0.0',
    arch: 'x64',
    cpu: 'Intel(R) Core(TM) i5-1038NG7',
    cores: 8,
    memoryGb: 16,
    python: '3.11.9',
    pythonPath: '/Users/a/.capy/env/bin/python',
    torch: null,
    gpu: null,
    device: {
      serials: { arm: null, leader: null, gripper: null },
      firmware: [],
      jointZeroOffsets: null,
      encoderResolution: null,
      gearRatios: null,
      declaredLimits: null,
      cameras: [],
      controlLoopPeriodMs: null,
      controlLoopTailMs: null,
      clockDomain: null,
      realtimePosture: null,
      kernel: null,
    },
    facts: [],
    root: '',
    recordedAt: '2026-11-25T20:00:00.000Z',
    ...overrides,
  };
}

describe('the rig beside an attempt', () => {
  it('records the machine it was asked on, and says what it cannot answer', async () => {
    // No interpreter is given, so python is an absence rather than the system's version.
    const collected = await collectRig({ attemptId: '413', python: null });
    expect(collected.hostname.length).toBeGreaterThan(0);
    expect(collected.cores).toBeGreaterThan(0);
    expect(collected.python).toBeNull();
    expect(collected.torch).toBeNull();
    expect(collected.gpu).toBeNull();
    const absences = rigAbsences(collected);
    expect(absences).toContain('torch: this environment holds none, so this run was not a torch fit');
    expect(absences).toContain('gpu: none was queried, because the simulation runs on the CPU');
    expect(absences).toContain('python: nothing answered for the interpreter this run used');
  });

  it('writes one file per attempt and reads it back by id', async () => {
    await writeRig(workspace, rig({ attemptId: '413' }));
    await writeRig(workspace, rig({ attemptId: '414', hostname: 'other' }));
    const rigs = await readRigs(workspace);
    expect([...rigs.keys()].sort()).toEqual(['413', '414']);
    expect(rigs.get('414')?.hostname).toBe('other');
  });

  it('skips a file that is not a rig rather than making the corpus unreadable', async () => {
    await mkdir(rigDirectory(workspace), { recursive: true });
    await writeFile(path.join(rigDirectory(workspace), 'broken.json'), 'not json');
    await writeRig(workspace, rig({ attemptId: '413' }));
    const rigs = await readRigs(workspace);
    expect([...rigs.keys()]).toEqual(['413']);
  });

  it('reads as one line, with the hostname first so two rigs are told apart', () => {
    expect(rigLine(rig())).toBe(
      'alys-macbook-pro \u00b7 darwin 25.0.0 x64 \u00b7 8 cores \u00b7 16 GB \u00b7 python 3.11.9 \u00b7 simulated',
    );
  });
});

describe('two rigs', () => {
  it('names the fields that differ, and says nothing when they are the same machine', () => {
    expect(diffRigs(rig(), rig()).differences).toEqual([]);
    const moved = diffRigs(rig(), rig({ cores: 16, memoryGb: 32, hostname: 'the-cluster' }));
    expect(moved.differences).toEqual([
      'rig.hostname  alys-macbook-pro \u2192 the-cluster',
      'rig.cores  8 \u2192 16',
      'rig.memoryGb  16 \u2192 32',
    ]);
  });

  it('refuses to diff across an absent rig, and names the side that has one', () => {
    expect(diffRigs(null, null).absence).toBe('rig: neither attempt names one, so there is nothing to compare');
    expect(diffRigs(rig(), null, { left: '413', right: '#412' }).absence).toBe(
      'rig: only 413 names one, so the difference is an absence rather than a change',
    );
  });
});

describe('the device shape', () => {
  it('draws twenty four rows, and a row with no measurement carries the sentence saying why', () => {
    const rows = factRows(rig());
    expect(rows).toHaveLength(24);
    const serial = rows.find((row) => row.key === 'armSerial');
    expect(serial?.value).toBeNull();
    expect(serial?.reason).toContain('simulated');
    // A row with a value has no reason at all: the two are different claims.
    const host = rows.find((row) => row.key === 'hostname');
    expect(host?.value).toBe('alys-macbook-pro');
    expect(host?.reason).toBeNull();
  });

  it('reads a device record as measurements, including the date the intrinsics were taken', () => {
    const device = {
      ...rig().device,
      serials: { arm: 'FX-2211-0042', leader: null, gripper: null },
      firmware: [{ part: 'servo bus', version: '2.4.1' }],
      jointZeroOffsets: [0.01, -0.02],
      gearRatios: [1, 1],
      cameras: [
        {
          id: 'wrist',
          serial: 'CAM-77',
          width: 640,
          height: 480,
          fps: 30,
          exposureMs: 8,
          intrinsics: { fx: 320, fy: 320, cx: 320, cy: 240, width: 640, height: 480, distortion: [] },
          intrinsicsAt: '2026-11-20T09:00:00.000Z',
          extrinsic: null,
        },
      ],
      controlLoopPeriodMs: 16.7,
      controlLoopTailMs: 21.4,
    };
    const rows = factRows(rig({ device, kind: 'device' }));
    const byKey = new Map(rows.map((row) => [row.key, row]));
    expect(byKey.get('armSerial')?.value).toBe('FX-2211-0042');
    expect(byKey.get('cameraIntrinsics')?.value).toContain('taken 2026-11-20T09:00:00.000Z');
    expect(byKey.get('controlLoop')?.value).toBe('16.70 ms median, 21.40 ms p99, 59.9 Hz');
    expect(byKey.get('leaderSerial')?.reason).toContain('the device was asked and did not answer');
  });

  it('hashes every row and the record over its rows, and a changed measurement changes both', async () => {
    const record = await collectRig({ attemptId: '413', python: null });
    expect(record.facts).toHaveLength(24);
    expect(record.facts.every((row) => /^[0-9a-f]{64}$/.test(row.hash))).toBe(true);
    expect(record.root).toMatch(/^[0-9a-f]{64}$/);
    const other = await collectRig({ attemptId: '413', python: null, now: new Date('2026-11-26T00:00:00.000Z') });
    // The same machine at another moment is the same rig: nothing in the rows is a timestamp.
    expect(other.root).toBe(record.root);
    // The root is over the rows, and the rows are derived from the record: a record that says a
    // different thing about the machine has a different root.
    const rehashed = await hashedRows({ ...record, cores: record.cores + 1 });
    expect(rehashed.root).not.toBe(record.root);
  });

  it('canonicalises a row so an absence is hashed as an absence rather than as an empty string', () => {
    expect(factLine({ key: 'armSerial', value: null })).toBe('rig\u0000armSerial\u0000?');
    expect(factLine({ key: 'armSerial', value: '' })).toBe('rig\u0000armSerial\u0000');
  });

  it('reads a version one record as the device shape, and says the record predates it', () => {
    const old: RigRecordV1 = {
      version: 1,
      attemptId: '12',
      hostname: 'lab-2',
      platform: 'linux 6.8.0',
      arch: 'x64',
      cpu: 'Ryzen',
      cores: 16,
      memoryGb: 32,
      python: '3.11.9',
      pythonPath: '/usr/bin/python3',
      torch: '2.5.1',
      gpu: 'RTX 4090',
      recordedAt: '2026-11-01T00:00:00.000Z',
    };
    const upgraded = upgradeRig(old);
    expect(upgraded.version).toBe(2);
    expect(upgraded.kind).toBe('host');
    expect(upgraded.facts).toEqual([]);
    expect(upgraded.device.serials.arm).toBeNull();
    expect(factRows(upgraded).find((row) => row.key === 'armSerial')?.reason).toContain('predates');
  });

  it('compares the body a calibration belongs to, and where the camera sits in the arm\u2019s frame', () => {
    const first = rig({
      device: {
        ...rig().device,
        serials: { arm: 'SO101-A', leader: 'L-1', gripper: 'G-1' },
        cameras: [
          {
            id: 'overhead',
            serial: 'OV9782-0417',
            width: 640,
            height: 480,
            fps: 30,
            exposureMs: null,
            intrinsics: null,
            intrinsicsAt: null,
            extrinsic: [1, 0, 0, 0.31, 0, 1, 0, -0.2, 0, 0, 1, 0.5, 0, 0, 0, 1],
          },
        ],
      },
    });
    const other = rig({
      device: {
        ...first.device,
        cameras: [{ ...first.device.cameras[0]!, serial: 'OV9782-0512', extrinsic: [1, 0, 0, 0.32, 0, 1, 0, -0.2, 0, 0, 1, 0.5, 0, 0, 0, 1] }],
      },
    });
    const compared = rigEquivalence(first, other);
    const rows = compared.rows.filter((row) => ['cameraSerial', 'exposure', 'extrinsics', 'leaderSerial', 'gripperSerial'].includes(row.key));
    expect(rows.map((row) => [row.key, row.verdict, row.matters])).toEqual([
      ['cameraSerial', 'differs', true],
      ['exposure', 'unknown', true],
      ['extrinsics', 'differs', true],
      ['leaderSerial', 'same', false],
      ['gripperSerial', 'same', false],
    ]);
    // Two cameras of one model are two calibrations, so the pair is apart for a reason a score feels.
    expect(compared.verdict).toBe('apart');
    expect(compared.sentence).toContain('camera serial');
  });

  it('treats a field neither record measured as agreement rather than as a difference', () => {
    const left = rig({ attemptId: '1' });
    const right = rig({ attemptId: '2' });
    expect(compareRigs(left, right).differences).toEqual([]);
    const moved = rig({ attemptId: '2', device: { ...left.device, controlLoopPeriodMs: 16.7 } });
    const compared = compareRigs(left, moved);
    expect(compared.differences.map((difference) => difference.field)).toEqual(['controlLoop']);
    expect(compared.differences[0].left).toBeNull();
  });
});
