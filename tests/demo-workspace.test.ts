// @vitest-environment node
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auditDataset } from '../src/main/audit/index.ts';
import { ingestFossils } from '../src/main/fossil/index.ts';
import { readDatasetIndex } from '../src/main/lerobot/index.ts';
import { findPrefixPair } from '../src/renderer/src/stations/brief/brief.ts';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-demo-workspace-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

/**
 * The demo's comparison beat has no content without two evaluations that share their
 * seeds, and the workspace it reads is generated rather than committed. This is the test
 * that says the generator still produces what the beat needs: if the prefix pair stops
 * existing, the four minutes has an empty comparison and nobody finds out from a timeout.
 */
describe('the generated demo workspace', () => {
  it('holds two evaluations the comparison can pair, one a prefix of the other', async () => {
    await run(process.execPath, [path.join(root, 'scripts/demo-workspace.mjs'), '--out', workspace], {
      cwd: root,
    });

    const ingest = await ingestFossils({ root: workspace, indexFile: path.join(workspace, 'index.db') });
    expect(ingest.totals.evaluations).toBe(2);

    const pair = findPrefixPair(ingest.evaluations);
    expect(pair).not.toBeNull();
    expect(pair?.slice.rollouts).toBe(50);
    expect(pair?.whole.rollouts).toBe(500);
    expect(pair?.slice.seedMin).toBe(pair?.whole.seedMin);
  });

  /**
   * The demo's sentence is a comparison of two intervals, so the lab has to carry the shape
   * that makes it worth saying: the smaller sample looks better and is twice as uncertain.
   * And the fifty must be the first fifty seeds of the five hundred, or a reader who
   * recomputes one number from the other finds they were arranged rather than measured.
   */
  it('scores the fifty better and the five hundred tighter, over one set of seeds', async () => {
    await run(process.execPath, [path.join(root, 'scripts/demo-workspace.mjs'), '--out', workspace], {
      cwd: root,
    });
    const ingest = await ingestFossils({ root: workspace, indexFile: path.join(workspace, 'index.db') });
    const whole = ingest.evaluations.find((evaluation) => evaluation.rollouts === 500);
    const slice = ingest.evaluations.find((evaluation) => evaluation.rollouts === 50);
    expect(whole?.rate).toBeCloseTo(65.4, 1);
    expect(slice?.rate).toBeCloseTo(74.0, 1);
    expect(slice?.seedMin).toBe(whole?.seedMin);
    expect(slice?.seedMax).toBe((whole?.seedMin ?? 0) + 49);
  });

  /**
   * The demo's last object is a claim somebody else can check with no application. The
   * verifier existed and had no producer in the product, so this asserts the script that
   * produces one runs, and that the bundle it writes comes back `ok`.
   */
  it('writes a bundle with the application’s own writer and verifies it in six lines', async () => {
    const { stdout } = await run(process.execPath, [
      '--experimental-strip-types',
      '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
      path.join(root, 'scripts/demo-bundle.mjs'),
    ]);
    const lines = stdout.trim().split('\n').map((line) => line.replace(/^demo-bundle: /, ''));
    const verdict = lines.find((line) => line.startsWith('verdict'));
    expect(verdict).toBe('verdict  ok');
    expect(lines.filter((line) => /^(bundle|files|root|claim|signed|verdict)/.test(line))).toHaveLength(6);
    expect(lines.find((line) => line.startsWith('signed'))).toContain('signed, not notarized');
  });

  it('writes a dataset the product reads as a v3 export and the audit finds the defect in', async () => {
    await run(process.execPath, [path.join(root, 'scripts/demo-workspace.mjs'), '--out', workspace], {
      cwd: root,
    });
    const dataset = workspace;

    const index = await readDatasetIndex(dataset);
    expect(index.episodes).toHaveLength(24);
    expect(index.tasks).toEqual(['push the T block onto the target']);

    const report = await auditDataset({ root: dataset });
    expect(report.complete).toBe(true);
    expect(report.totalEpisodes).toBe(24);
    const stalls = report.flags.filter((flag) => flag.kind === 'stall');
    expect(stalls.map((flag) => flag.episode)).toEqual([4, 5]);
    expect(report.flags.filter((flag) => flag.kind === 'duplicate-initial-state')).toHaveLength(2);
  });
});
