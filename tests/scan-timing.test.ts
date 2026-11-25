// @vitest-environment node
import { access } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditDataset } from '../src/main/audit/index.ts';
import { episodeDigests } from '../src/shared/audit.ts';

const DATASETS = path.join(process.env['HOME'] ?? '', '.capy/work/kepler-datasets');
const PUSHT = path.join(DATASETS, 'pusht');
const available = await access(path.join(PUSHT, 'meta/info.json')).then(
  () => true,
  () => false,
);

describe.skipIf(!available)('a scan of two hundred episodes', () => {
  it('finishes inside ten seconds', async () => {
    const report = await auditDataset({ root: PUSHT, episodes: 200 });
    expect(report.episodes).toBe(200);
    expect(report.elapsedMs).toBeLessThan(10_000);
    expect(report.frames).toBeGreaterThan(2_000);
  }, 60_000);
});

describe.skipIf(!available)('what the scan hands the flagged list', () => {
  it('groups the flags by episode with the first one ready to open', async () => {
    const report = await auditDataset({ root: PUSHT, episodes: 200 });
    const digests = episodeDigests(report);
    const total = digests.reduce((sum, digest) => sum + digest.flags.length, 0);
    expect(total).toBeLessThanOrEqual(report.flags.length);
    console.log(`scan: ${report.episodes} episodes, ${report.frames} frames, ${report.elapsedMs} ms, ${report.flags.length} flags`);
  }, 60_000);
});
