// @vitest-environment node
/**
 * The bundled sample really promises what the first-launch flow says (M6).
 *
 * A stranger clicks "Open a sample" and must land on a populated Data station, not a download or an
 * empty folder. The shipped folder is read here exactly as the app reads it: the LeRobot index counts
 * its episodes, the quality pass finds flags a person can act on, and the audit finds the action/state
 * lag the sample is chosen for. No network, no GPU.
 */
import { statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readDatasetIndex } from '../src/main/lerobot/index.ts';
import { datasetQuality } from '../src/main/data/quality.ts';
import { auditDataset } from '../src/main/audit/index.ts';

const SAMPLE = path.join(process.cwd(), 'examples', 'datasets', 'sample-pusht');

describe('the bundled PushT sample', () => {
  it('ships as a complete LeRobot v3 folder with its licence and camera videos', async () => {
    expect(statSync(SAMPLE).isDirectory()).toBe(true);
    expect(statSync(path.join(SAMPLE, 'meta', 'info.json')).isFile()).toBe(true);
    expect(statSync(path.join(SAMPLE, 'README.md')).isFile()).toBe(true);
    expect(statSync(path.join(SAMPLE, 'LICENSE')).isFile()).toBe(true);
    const index = await readDatasetIndex(SAMPLE);
    expect(index.info.codebaseVersion).toBe('v3.0');
    expect(index.info.totalEpisodes).toBe(206);
    expect(index.info.videoKeys).toContain('observation.image');
    const videos = statSync(path.join(SAMPLE, 'videos', 'observation.image')).isDirectory();
    expect(videos).toBe(true);
  });

  it('has quality flags a stranger can see, and the action/state lag it was chosen for', async () => {
    const quality = await datasetQuality(SAMPLE, 60_000);
    expect(quality.episodes.filter((episode) => episode.flags.length > 0).length).toBeGreaterThan(3);
    const codes = new Set(quality.episodes.flatMap((episode) => episode.flags.map((flag) => flag.code)));
    expect([...codes]).toEqual(expect.arrayContaining(['jerky', 'high-freq']));
    const audit = await auditDataset({ root: SAMPLE, budgetMs: 120_000 });
    expect(audit.flags.some((flag) => flag.kind === 'action-lag')).toBe(true);
  });
});
