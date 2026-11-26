// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runRehearsal } from '../src/main/rehearsal/index.ts';

let folder = '';

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'kepler-rehearsal-module-'));
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

/** The stranger's verifier, replaced: the rehearsal's case six only needs an answer. */
const refusing = async (): Promise<{ accepted: boolean; sentence: string }> => ({
  accepted: false,
  sentence: 'the manifest hashes an evidence file that is not there',
});

describe('the rehearsal as a module, which is what the window runs', () => {
  it('refuses four of six and accepts two, and says which in the verdict', async () => {
    const run = await runRehearsal({ folder, verifyBundle: refusing });
    expect(run.results).toHaveLength(6);
    expect(run.results.filter((one) => one.verdict === 'refused')).toHaveLength(4);
    expect(run.results.filter((one) => one.verdict === 'accepted')).toHaveLength(2);
    expect(run.verdict.broken).toHaveLength(0);
    expect(run.verdict.refused).toBe(4);
    expect(run.verdict.accepted).toBe(2);
    expect(run.lines).toHaveLength(6);
  });

  it('prints the six lines in the order a person meets them, one per claim', async () => {
    const run = await runRehearsal({ folder, verifyBundle: refusing });
    expect(run.lines.map((one) => one.slice(0, 12).trim())).toEqual([
      'claim 1',
      'claim 2',
      'claim 3',
      'claim 4',
      'claim 5',
      'claim 6',
    ]);
    // Each line carries the product's own sentence rather than a template's placeholder.
    expect(run.lines[0]).toContain('7 of 7 pins');
    expect(run.lines[2]).toContain('reference');
    expect(run.lines[5]).toContain('evidence file that is not there');
  });

  it('fails the run when a verifier accepts a bundle whose evidence is gone', async () => {
    const run = await runRehearsal({
      folder,
      verifyBundle: async () => ({ accepted: true, sentence: 'accepted' }),
    });
    // The verdict is the part that makes this a rehearsal: every line above can read fine.
    expect(run.verdict.broken.map((one) => one.number)).toEqual([6]);
    expect(run.verdict.sentence).toContain('claim 6');
  });

  it('writes only inside the folder it was given', async () => {
    const run = await runRehearsal({ folder, verifyBundle: refusing });
    expect(run.folder).toBe(folder);
    expect(run.bundle.startsWith(folder)).toBe(true);
  });
});
