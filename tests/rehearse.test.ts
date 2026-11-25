// @vitest-environment node
/**
 * The refusal rehearsal, held both ways.
 *
 * The six lines are the visible half: four refusals with the product's reasons and two
 * accepted claims. The other half is the exit code, and it is the half that matters — a
 * rehearsal that prints a red line and exits 0 is a rehearsal that cannot catch the thing
 * it exists to catch. So the verdict is tested against a build that says yes to all six,
 * and the command is run once end to end to prove the lines and the code agree.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rehearsalLine, rehearsalVerdict, type RehearsalResult } from '../src/shared/rehearsal.ts';

const run = promisify(execFile);

const SIX: readonly RehearsalResult[] = [
  { number: 1, name: 'the published number', expect: 'accepted', verdict: 'accepted', sentence: '7 of 7 pins' },
  { number: 2, name: 'a claim that carries a model proposal', expect: 'accepted', verdict: 'accepted', sentence: '1 egress row' },
  { number: 3, name: 'an unpinned reference set', expect: 'refused', verdict: 'refused', sentence: 'missing one pin' },
  { number: 4, name: 'a comparison inside the noise', expect: 'refused', verdict: 'refused', sentence: 'cannot separate' },
  { number: 5, name: 'a number that moved after the run started', expect: 'refused', verdict: 'refused', sentence: 'moved' },
  { number: 6, name: 'evidence that does not resolve', expect: 'refused', verdict: 'refused', sentence: 'is missing' },
];

describe('the rehearsal’s verdict', () => {
  it('holds when the product refused the four and accepted the two', () => {
    const verdict = rehearsalVerdict(SIX);
    expect(verdict.broken).toEqual([]);
    expect(verdict.refused).toBe(4);
    expect(verdict.accepted).toBe(2);
    expect(verdict.sentence).toBe('4 refused, 2 accepted, and the product said what it should on all 6');
  });

  it('fails when a build accepts all six, however good the lines look', () => {
    const yes = SIX.map((result) => ({ ...result, verdict: 'accepted' as const }));
    const verdict = rehearsalVerdict(yes);
    // The first refusal that was waved through is the one named, and there are four.
    expect(verdict.broken.map((result) => result.number)).toEqual([3, 4, 5, 6]);
    expect(verdict.sentence).toBe('claim 3 was accepted and the product should have refused it');
  });

  it('fails the other way too, when a claim the product should stand behind is refused', () => {
    const verdict = rehearsalVerdict([{ ...SIX[0]!, verdict: 'refused' }, ...SIX.slice(1)]);
    expect(verdict.broken.map((result) => result.number)).toEqual([1]);
    expect(verdict.sentence).toContain('should have accepted it');
  });

  it('writes the line a person watches, with the claim and its reason on one row', () => {
    expect(rehearsalLine(SIX[2]!)).toBe(
      'claim 3     refused   an unpinned reference set: missing one pin',
    );
  });
});

describe('the rehearsal command', () => {
  let folder: string;

  beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'kepler-rehearsal-'));
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  it('prints six lines, refuses the four, and exits when the product did', async () => {
    const { stdout } = await run(
      process.execPath,
      ['--experimental-strip-types', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', 'scripts/rehearse.mjs', folder],
      { cwd: process.cwd(), timeout: 60_000 },
    );
    const claims = stdout.split('\n').filter((one) => one.startsWith('claim '));
    expect(claims).toHaveLength(6);
    expect(claims.filter((one) => one.includes('refused'))).toHaveLength(4);
    expect(stdout).toContain('4 refused, 2 accepted, and the product said what it should on all 6');
    // The bundle it writes is the one the last claim breaks, so it has to be a real one.
    const written = await readdir(path.join(folder, 'bundle'));
    expect(written).toContain('bundle.json');
  });
});
