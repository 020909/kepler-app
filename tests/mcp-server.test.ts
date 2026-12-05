// @vitest-environment node
/**
 * Kepler as an MCP server (K31, M8), spoken to the way Claude Code would: the stdio entry started as
 * a child process, a real MCP client listing its tools and calling them.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildEvalKernel, readKernelSources } from '../src/main/model-test/kernel.ts';
import { benchmarkById } from '../src/shared/model-test.ts';

const ROOT = path.join(__dirname, '..');
let client: Client;
let folder: string;

beforeAll(async () => {
  const work = mkdtempSync(path.join(tmpdir(), 'kepler-mcp-'));
  writeFileSync(
    path.join(work, 'k.py'),
    buildEvalKernel(
      { runId: 'mt-mcp-0001', models: [{ label: 'a', id: 'lerobot/fake_a', revision: '1'.repeat(40), renameMap: {} }], benchmark: benchmarkById('libero-spatial')!, episodesPerTask: 6, seed: 1000, extras: ['evaluation'] },
      await readKernelSources(path.join(ROOT, 'sim')),
    ),
  );
  folder = path.join(work, 'out');
  const done = spawnSync('python3', [path.join(work, 'k.py')], {
    env: { ...process.env, PYTHONPATH: path.join(ROOT, 'fixtures', 'model-test', 'fake-lerobot'), FAKE_TASKS: '5', KEPLER_OUT: folder, KEPLER_WORK: path.join(work, 'w'), KEPLER_SKIP_INSTALL: '1', KEPLER_PYTHON: 'python3' },
    encoding: 'utf8',
  });
  if (done.status !== 0) throw new Error(done.stderr);
  client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', path.join(ROOT, 'bin', 'kepler-mcp.mjs')],
      cwd: ROOT,
      stderr: 'ignore',
    }),
  );
}, 60_000);

afterAll(async () => {
  await client?.close();
});

describe('Kepler over MCP', () => {
  it('lists its tools with their inputs', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(
      ['kepler_audit', 'kepler_check_model', 'kepler_compare', 'kepler_data_quality', 'kepler_import_results', 'kepler_report', 'kepler_score', 'kepler_test_model', 'kepler_test_status', 'kepler_training_log', 'kepler_verify'].sort(),
    );
    expect(tools.find((tool) => tool.name === 'kepler_test_model')?.description).toMatch(/SPENDS that week's Kaggle GPU time/);
  });

  it('scores a finished run folder with the same numbers the app shows', async () => {
    const answer = await client.callTool({ name: 'kepler_score', arguments: { folder } });
    const body = JSON.parse((answer.content as { text: string }[])[0]!.text) as { successes: number; episodes: number; method: string };
    expect(body.episodes).toBe(30);
    expect(body.method).toBe('cluster-robust-wilson');
  });

  it('answers a bad call as an error with the sentence, not a crash', async () => {
    const relative = await client.callTool({ name: 'kepler_score', arguments: { folder: 'relative/path' } });
    expect(relative.isError).toBe(true);
    expect((relative.content as { text: string }[])[0]!.text).toBe('folder must be an absolute path');
    const missing = await client.callTool({ name: 'kepler_nope', arguments: {} });
    expect(missing.isError).toBe(true);
  });
});
