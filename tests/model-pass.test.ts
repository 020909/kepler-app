// @vitest-environment node
/**
 * The model pass, unrun. These tests never load a model: they assert the three ways a
 * measurement lies — starting below the memory floor, starting beside another heavy
 * process, and reporting a broken machine as a failed model.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MEMORY_FLOOR_BYTES, runModelPass } from '../src/main/ai/model-pass.ts';

const CASES = 'fixtures/repair-cases.json';
const SCHEMA = 'fixtures/demo/source/train_diffusion_unet_image_workspace.py';
const GIB = 1024 * 1024 * 1024;

let workspace: string;
let out: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-pass-'));
  out = path.join(workspace, 'pass.json');
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

const idle = async (): Promise<readonly string[]> => [];

describe('a machine that cannot run the pass', () => {
  it('refuses below four gigabytes and records it as unrun, not failed', async () => {
    const result = await runModelPass({
      model: 'qwen2.5-coder:1.5b',
      casesFile: CASES,
      schemaFile: SCHEMA,
      out,
      freeBytes: async () => 3 * GIB,
      busyProcesses: idle,
    });
    expect(result.status).toBe('unrun');
    expect(result.reason).toMatch(/refuses to start below 4 GB/);
    const written = JSON.parse(await readFile(out, 'utf8')) as { status: string };
    expect(written.status).toBe('unrun');
  });

  it('refuses beside another Electron or model process, and names it', async () => {
    const result = await runModelPass({
      model: 'qwen2.5-coder:1.5b',
      casesFile: CASES,
      schemaFile: SCHEMA,
      out,
      freeBytes: async () => 12 * GIB,
      busyProcesses: async () => ['8123 Electron /Applications/Kepler.app'],
    });
    expect(result.status).toBe('unrun');
    expect(result.reason).toMatch(/another heavy process is alive: 8123 Electron/);
  });

  it('calls a model server out of memory unrun rather than failed', async () => {
    const result = await runModelPass({
      model: 'qwen2.5-coder:1.5b',
      casesFile: CASES,
      schemaFile: SCHEMA,
      out,
      freeBytes: async () => 12 * GIB,
      busyProcesses: idle,
      call: async () => {
        throw new Error('CUDA error: out of memory');
      },
    });
    expect(result.status).toBe('unrun');
    expect(result.reason).toMatch(/out of memory/);
  });

  it('calls any other server error failed', async () => {
    const result = await runModelPass({
      model: 'qwen2.5-coder:1.5b',
      casesFile: CASES,
      schemaFile: SCHEMA,
      out,
      freeBytes: async () => 12 * GIB,
      busyProcesses: idle,
      call: async () => {
        throw new Error('ollama answered 404');
      },
    });
    expect(result.status).toBe('failed');
    expect(result.reason).toBe('ollama answered 404');
  });
});

describe('the dry run', () => {
  it('passes the floor and the process check, loads nothing, and says so', async () => {
    const result = await runModelPass({
      model: 'qwen2.5-coder:1.5b',
      casesFile: CASES,
      schemaFile: SCHEMA,
      out,
      dryRun: true,
      freeBytes: async () => 12 * GIB,
      busyProcesses: idle,
      call: async () => {
        throw new Error('a dry run must not call a model');
      },
    });
    expect(result.status).toBe('unrun');
    expect(result.reason).toMatch(/dry run/);
    expect(result.cases).toBe(20);
    expect(result.offered).toBe(0);
    expect(result.acceptLine).toBe('config-repair: offered 0 of 20, too few to judge');
  });

  it('states the floor it will enforce', () => {
    expect(MEMORY_FLOOR_BYTES).toBe(4 * GIB);
  });
});

describe('a completed pass', () => {
  it('breaks the twenty cases down the way the fixture does', async () => {
    const answers: Record<string, string> = {
      d19: '{"key":"training.device","to":"cuda"}',
      d20: '{"key":"training.seed","to":"42"}',
      d11: '{"key":"training.devcie","to":"cuda"}',
      d13: 'not json',
    };
    let index = 0;
    const result = await runModelPass({
      model: 'test-model',
      casesFile: CASES,
      schemaFile: SCHEMA,
      out,
      freeBytes: async () => 12 * GIB,
      busyProcesses: idle,
      call: async () => {
        const answersList = Object.values(answers);
        const answer = answersList[index] ?? '{"key":"training.seed","to":"42"}';
        index += 1;
        return answer;
      },
    });

    expect(result.status).toBe('completed');
    const total =
      Object.values(result.refusedByRule).reduce<number>((sum, value) => sum + (value ?? 0), 0) +
      result.offered;
    expect(total).toBe(20);
    expect(result.offered).toBeGreaterThan(0);
    // The exact count follows the fixture's mix of anchored and unanchored cases; what
    // must hold is that every case lands in exactly one bucket and the line says which.
    expect(result.acceptLine).toMatch(
      /^config-repair: (offered \d+ of 20, too few to judge|\d+ of \d+ offered accepted \(\d+%\))/,
    );
    expect(result.closureLine).toMatch(/closed the diagnostic/);
    // A wall clock per call, not per offer: an anchored case that the validator refused
    // still cost the machine a call, and that time belongs in the record.
    expect(Object.keys(result.wallMs).length).toBeGreaterThanOrEqual(result.offered);
    expect(Object.keys(result.wallMs).length).toBeLessThanOrEqual(20);
    const written = JSON.parse(await readFile(out, 'utf8')) as { status: string; results: unknown[] };
    expect(written.status).toBe('completed');
    expect(written.results).toHaveLength(20);
  });
});
