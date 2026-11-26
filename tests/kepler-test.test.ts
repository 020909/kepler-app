// @vitest-environment node
/**
 * `kepler test`, run as a person runs it.
 *
 * The exit code is part of the interface: a belief that is refuted has to fail the way a test
 * fails, or CI cannot gate on it, and a stale belief is a different answer from a refuted one —
 * it says the evidence moved, not that the claim was wrong.
 */
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { corpusDigest, parseHypothesis, rowsOf, testFolder } from '../src/main/hypothesis/index.ts';
import { readTakes } from '../src/main/rollout/index.ts';

const run = promisify(execFile);
const ROOT = path.resolve('.');
const CLI = 'bin/kepler-test.mjs';
const FIXTURES = 'fixtures/hypotheses';

async function keplerTest(folder: string): Promise<{ code: number; stdout: string }> {
  try {
    const { stdout } = await run(
      process.execPath,
      ['--experimental-strip-types', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', CLI, folder],
      { cwd: ROOT },
    );
    return { code: 0, stdout };
  } catch (error) {
    const failed = error as { code?: number; stdout?: string; stderr?: string };
    return { code: failed.code ?? -1, stdout: `${failed.stdout ?? ''}${failed.stderr ?? ''}` };
  }
}

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-hypotheses-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

/** A folder with a takes folder and whichever hypothesis files a test needs. */
async function folderWith(files: Record<string, string>): Promise<string> {
  const folder = path.join(workspace, 'beliefs');
  await mkdir(folder, { recursive: true });
  for (const [name, body] of Object.entries(files)) await writeFile(path.join(folder, name), body);
  return folder;
}

const HYPOTHESIS = `id: H-1
claim: low coverage predicts failure
scope: ${'./takes'}
predicate: coverage < 0.45
discriminator: success
direction: lower
threshold: 0.2
`;

describe('the shipped hypothesis folder', () => {
  it('tests a belief the corpus supports, and one the corpus cannot decide', async () => {
    const { code, stdout } = await keplerTest(FIXTURES);
    expect(code).toBe(0);
    expect(stdout).toContain('H-14 · episodes under 45% coverage fail more often · supported 3/12 v 10/12');
    expect(stdout).toContain('H-15 · the lamp being off predicts failure · undecidable');
    expect(stdout).toContain('the corpus measures no `lamp`');
    expect(stdout).toMatch(/2 hypotheses · 1 supported · 1 undecidable · corpus sha256:[0-9a-f]{16}/);
  });
});

describe('the verdict a run reports', () => {
  it('exits 1 when a belief is refuted, because a wrong belief must fail the way a test fails', async () => {
    const folder = await folderWith({
      'H-1.yaml': HYPOTHESIS.replace('direction: lower', 'direction: higher'),
    });
    /** `scope: ./takes` resolves beside the hypothesis file, so the corpus goes there. */
    await run('cp', ['-R', path.join(ROOT, FIXTURES, 'takes'), path.join(folder, 'takes')]);

    const { code, stdout } = await keplerTest(folder);
    expect(code).toBe(1);
    expect(stdout).toContain('· refuted 3/12 v 10/12');
  });

  it('exits 2 when the evidence was computed over a corpus that has moved', async () => {
    const folder = await folderWith({
      'H-1.yaml': `${HYPOTHESIS}evidence:
  corpus: sha256:0000000000000000
  tested_at: 2025-11-25T11:00:00.000Z
  subset: 3/12
  complement: 10/12
`,
    });
    /** `scope: ./takes` resolves beside the hypothesis file, so the corpus goes there. */
    await run('cp', ['-R', path.join(ROOT, FIXTURES, 'takes'), path.join(folder, 'takes')]);

    const { code, stdout } = await keplerTest(folder);
    expect(code).toBe(2);
    expect(stdout).toContain('· stale 3/12 v 10/12');
    expect(stdout).toContain('the corpus moved since this was last tested');
  });

  it('exits 3 and names the file when a hypothesis cannot be read', async () => {
    const folder = await folderWith({
      'broken.yaml': 'id: H-2\nclaim: [unclosed\n',
      'thin.yaml': 'id: H-3\nclaim: no scope or predicate\n',
    });
    /** `scope: ./takes` resolves beside the hypothesis file, so the corpus goes there. */
    await run('cp', ['-R', path.join(ROOT, FIXTURES, 'takes'), path.join(folder, 'takes')]);

    const { code, stdout } = await keplerTest(folder);
    expect(code).toBe(3);
    expect(stdout).toContain('refused  broken.yaml');
    expect(stdout).toContain('thin.yaml: a hypothesis needs scope, predicate, discriminator');
  });

  it('says the folder holds no hypothesis rather than failing on an empty one', async () => {
    const folder = await folderWith({ 'README.md': 'nothing here yet\n' });
    const { code, stdout } = await keplerTest(folder);
    expect(code).toBe(0);
    expect(stdout).toContain('0 hypotheses · none tested');
  });

  it('refuses a predicate that is not a comparison, naming the file', async () => {
    const folder = await folderWith({ 'H-9.yaml': HYPOTHESIS.replace('coverage < 0.45', 'the lamp was off') });
    const { code, stdout } = await keplerTest(folder);
    expect(code).toBe(3);
    expect(stdout).toContain('H-9.yaml:');
    expect(stdout).toContain('is not a comparison');
  });
});

describe('the folder a hypothesis names', () => {
  it('resolves a relative scope against the file, so a folder can be moved together', () => {
    const parsed = parseHypothesis(HYPOTHESIS, path.join(workspace, 'beliefs', 'H-1.yaml'));
    expect(parsed.hypothesis?.scope).toBe(path.join(workspace, 'beliefs', 'takes'));
  });

  it('digests the rows, not the file paths, so a moved folder is not a moved corpus', async () => {
    const takes = await readTakes(path.join(ROOT, FIXTURES, 'takes'));
    const copied = path.join(workspace, 'takes');
    await run('cp', ['-R', path.join(ROOT, FIXTURES, 'takes'), copied]);
    const moved = await readTakes(copied);
    expect(corpusDigest(rowsOf(moved))).toBe(corpusDigest(rowsOf(takes)));
  });

  it('counts the checks in a folder as the run does', async () => {
    const result = await testFolder(path.join(ROOT, FIXTURES), Date.parse('2025-11-26T00:00:00.000Z'));
    expect(result.files).toHaveLength(2);
    expect(result.refusals).toEqual([]);
    expect(result.tested.map((entry) => entry.result.verdict)).toEqual(['supported', 'undecidable']);
    expect(await readFile(path.join(ROOT, FIXTURES, 'H-14.yaml'), 'utf8')).toContain('direction: lower');
  });
});
