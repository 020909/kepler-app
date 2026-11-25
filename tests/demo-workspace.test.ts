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

  it('writes a dataset the product reads as a v3 export and the audit finds the defect in', async () => {
    await run(process.execPath, [path.join(root, 'scripts/demo-workspace.mjs'), '--out', workspace], {
      cwd: root,
    });
    const dataset = path.join(workspace, 'dataset');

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
