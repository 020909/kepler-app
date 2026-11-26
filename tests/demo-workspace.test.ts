// @vitest-environment node
import { execFile } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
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
  it('holds six evaluations the comparison can pair, one a prefix of the other', async () => {
    await run(process.execPath, [path.join(root, 'scripts/demo-workspace.mjs'), '--out', workspace], {
      cwd: root,
    });

    const ingest = await ingestFossils({ root: workspace, indexFile: path.join(workspace, 'index.db') });
    // Six, not two: a folder holding one prefix pair is a fixture that only proves itself.
    expect(ingest.totals.evaluations).toBe(6);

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

/**
 * The demo's numbers have to be auditable in git, and a generated evaluation is only as good as
 * the generator. So the folder carries the published run and its own prefixes too, and this test
 * holds them to the file that is committed rather than to what the generator believes.
 */
describe('the numbers a stranger can check', () => {
  it('carries the published run byte for byte, and its first fifty as a real prefix', async () => {
    await run(process.execPath, [path.join(root, 'scripts/demo-workspace.mjs'), '--out', workspace], {
      cwd: root,
    });
    const published = JSON.parse(
      await readFile(path.join(root, 'fixtures/published/diffusion_pusht/eval_info.json'), 'utf8'),
    ) as { per_episode: { seed: number; success: boolean }[]; aggregated: { pc_success: number } };
    const copied = JSON.parse(
      await readFile(
        path.join(workspace, 'outputs/eval/2025-11-18/09-12-44_pusht_published/eval_info.json'),
        'utf8',
      ),
    ) as { per_episode: { seed: number; success: boolean }[]; aggregated: { pc_success: number } };

    expect(copied).toEqual(published);
    expect(copied.per_episode).toHaveLength(500);
    expect(copied.aggregated.pc_success).toBe(65.4);

    const prefix = JSON.parse(
      await readFile(
        path.join(workspace, 'outputs/eval/2025-11-18/09-12-44_pusht_published-first-fifty/eval_info.json'),
        'utf8',
      ),
    ) as { per_episode: { seed: number; success: boolean }[] };
    expect(prefix.per_episode).toHaveLength(50);
    expect(prefix.per_episode).toEqual(published.per_episode.slice(0, 50));
    // The specification's own number: the opening fifty of this run score 74 percent, and the
    // 8.6 points to the five hundredth is not a fact about any policy.
    expect(prefix.per_episode.filter((row) => row.success).length).toBe(37);
  });

  it('carries two attempt configs, so "what changed" is a sentence about two runs', async () => {
    await run(process.execPath, [path.join(root, 'scripts/demo-workspace.mjs'), '--out', workspace], {
      cwd: root,
    });
    const generated = JSON.parse(
      await readFile(path.join(workspace, 'outputs/train/2025-11-25/13-04-11_pusht_1/train_config.json'), 'utf8'),
    ) as { policy: { type: string } };
    const published = JSON.parse(
      await readFile(
        path.join(workspace, 'outputs/train/2025-11-25/17-40-02_pusht_published/train_config.json'),
        'utf8',
      ),
    ) as { policy: { type: string } };
    expect(generated.policy.type).toBe('diffusion');
    expect(published.policy.type).toBe('diffusion');
    // Two configs with the same policy are still two attempts: the seed and batch size differ, so
    // the brief has a second row to compare rather than a duplicate of the first.
    expect(published).not.toEqual(generated);
  });
});
describe('the fixture, counted rather than described', () => {
  it('states in FIXTURE.md the counts the folder actually holds, including the one mp4 the spec asks two of', async () => {
    await run(process.execPath, [path.join(root, 'scripts/demo-workspace.mjs'), '--out', workspace], {
      cwd: root,
    });
    const evaluations: string[] = [];
    const configs: string[] = [];
    const videos: string[] = [];
    const walk = async (relative: string): Promise<void> => {
      for (const entry of await readdir(path.join(workspace, relative), { withFileTypes: true })) {
        const next = relative === '' ? entry.name : `${relative}/${entry.name}`;
        if (entry.isDirectory()) {
          await walk(next);
          continue;
        }
        if (entry.name === 'eval_info.json') evaluations.push(next);
        if (entry.name === 'train_config.json') configs.push(next);
        if (entry.name.endsWith('.mp4')) videos.push(next);
      }
    };
    await walk('');

    const videoFixtures = await readdir(path.join(root, 'fixtures/video')).then((names) =>
      names.filter((name) => name.endsWith('.mp4')),
    );
    const note = await readFile(path.join(workspace, 'FIXTURE.md'), 'utf8');
    expect(note).toContain(`**${evaluations.length} evaluations.**`);
    expect(note).toContain(`**${configs.length} training configs.**`);
    expect(note).toContain(videos.length === 0 ? 'No mp4 in this folder' : `**${videos.length} mp4.**`);
    // The specification's 1.24 asks for two mp4s and six evaluations copied verbatim. The folder
    // holds one mp4 and two files from `fixtures/published/`; the note has to say so, and this is
    // the assertion that keeps the sentence and the tree from drifting apart.
    expect(videos).toHaveLength(0);
    expect(videoFixtures).toHaveLength(1);
    expect(note).toContain('asks for two');
    expect(note).toContain('copied byte for byte');
  });
});
