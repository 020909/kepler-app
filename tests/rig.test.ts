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
import { collectRig, readRigs, rigDirectory, writeRig } from '../src/main/rig/index.ts';
import { diffRigs, rigAbsences, rigLine, type RigRecord } from '../src/shared/rig.ts';

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-rig-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

function rig(overrides: Partial<RigRecord> = {}): RigRecord {
  return {
    version: 1,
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
    expect(rigLine(rig())).toBe('alys-macbook-pro \u00b7 darwin 25.0.0 x64 \u00b7 8 cores \u00b7 16 GB \u00b7 python 3.11.9');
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
