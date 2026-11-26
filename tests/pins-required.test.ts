// @vitest-environment node
/**
 * A claim that pins nothing is not a claim, and a bundle must not carry one.
 *
 * `writeClaim` builds seven pins or calls the claim incomplete, so a complete claim with an empty
 * pin list can only arrive from a hand written object. That stranger is exactly who the bundle has
 * to survive: the writer's own guarantees say nothing about somebody else's file. Both halves are
 * checked here, against the real writer and the real verifier.
 */
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BundleRefusal, writeBundle } from '../src/main/bundle/index.ts';
import { newEnvelopeKey } from '../src/main/envelope/index.ts';

/** A person at the machine, standing in for the press that writes a bundle in the application. */
const HUMAN = { present: true, how: 'a person at this machine' } as const;

const run = promisify(execFile);
let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-pins-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

const bare = {
  id: 'blake3-0000000000000000000000000000000000000000000000000000000000000000',
  status: 'complete' as const,
  pins: [],
  missing: [],
  assisted_by: [],
};

describe('the writer', () => {
  it('refuses a claim that is complete and pins nothing', async () => {
    const error = await writeBundle({ human: HUMAN, claim: bare, evidence: [], into: path.join(workspace, 'bundle'), key: newEnvelopeKey('somebody') }).catch(
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(BundleRefusal);
    expect((error as BundleRefusal).code).toBe('no-pins');
    expect((error as BundleRefusal).message).toContain('nothing pinned is nothing claimed');
  });
});

describe('the verifier', () => {
  const refuse = async (claim: Record<string, unknown>, evidence: boolean): Promise<string> => {
    const directory = path.join(workspace, `case-${Math.random().toString(36).slice(2)}`);
    await mkdir(path.join(directory, 'evidence'), { recursive: true });
    if (evidence) await writeFile(path.join(directory, 'evidence', 'trace.json'), '{"episode":0}\n');
    await writeFile(path.join(directory, 'claim.json'), `${JSON.stringify(claim, null, 2)}\n`);
    await writeFile(
      path.join(directory, 'bundle.json'),
      `${JSON.stringify({ files: evidence ? [{ path: 'evidence/trace.json', hash: 'x', size: 13 }] : [], root: 'x', claimId: claim['id'], egress: [] }, null, 2)}\n`,
    );
    const answer = await run(process.execPath, ['bin/kepler-verify.mjs', directory], { cwd: process.cwd() }).catch(
      (thrown: { stdout?: string; code?: number }) => thrown,
    );
    expect((answer as { code?: number }).code).toBe(1);
    return (answer as { stdout?: string }).stdout ?? '';
  };

  it('refuses a complete claim with no pins even when the bundle carries evidence', async () => {
    const stdout = await refuse(bare, true);
    expect(stdout).toContain('complete and names no pins');
    expect(stdout).not.toContain('verdict  ok');
  });

  it('refuses a claim that calls itself complete while listing what it is missing', async () => {
    const stdout = await refuse({ ...bare, pins: [{ name: 'policy', value: 'a', why: 'b' }], missing: ['checkpoint'] }, true);
    expect(stdout).toContain('lists what it is missing');
    expect(stdout).not.toContain('verdict  ok');
  });
});
