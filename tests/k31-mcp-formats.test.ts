/**
 * K31: the MCP server reads what the app reads: data quality in any format, training curves from
 * TensorBoard or W&B, results imported from any eval and reported as Markdown.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { serverTools } from '../src/main/mcp-server/server.ts';

const ROOT = path.join(__dirname, '..');

describe('the MCP server in every format', () => {
  const profile = mkdtempSync(path.join(tmpdir(), 'kepler-mcp-profile-'));
  const tools = serverTools({ root: ROOT, profile });
  const call = (name: string, args: Record<string, unknown>) => tools.find((tool) => tool.name === name)!.call(args) as Promise<Record<string, unknown>>;

  it('ranks a Zarr dataset the same way the Data screen does', async () => {
    const answer = await call('kepler_data_quality', { root: path.join(ROOT, 'fixtures', 'zarr', 'pusht.zarr') });
    expect(answer['sentence']).toMatch(/Kepler read 3 Zarr episodes/);
    expect((answer['worst'] as { episode: number }[])[0]!.episode).toBe(1);
  });

  it('reads the loss at the steps asked for', async () => {
    const answer = await call('kepler_training_log', { run: path.join(ROOT, 'fixtures', 'training-logs', 'tensorboard'), steps: [1000, 250] });
    expect(answer['source']).toBe('tensorboard');
    expect((answer['loss'] as { tag: string; at: { step: number; value: number }[] }).at.map((one) => one.step)).toEqual([1000, 250]);
  });

  it('imports rows and reports two runs compared', async () => {
    const rows = (skill: number): string => {
      const folder = path.join(mkdtempSync(path.join(tmpdir(), 'kepler-mcp-rows-')), `ckpt-${String(skill)}`);
      mkdirSync(folder, { recursive: true });
      const lines = Array.from({ length: 60 }, (_, seed) => JSON.stringify({ task: seed % 2 === 0 ? 'pick' : 'place', episode: seed, seed, success: ((seed * 37) % 100) / 100 < skill }));
      writeFileSync(path.join(folder, 'kepler_rows.jsonl'), `${lines.join('\n')}\n`);
      return folder;
    };
    const first = await call('kepler_import_results', { path: rows(0.3), eval_name: 'bench' });
    const second = await call('kepler_import_results', { path: rows(0.8), eval_name: 'bench' });
    expect(String(first['id'])).toMatch(/^rw-/);
    const report = await call('kepler_report', { id: second['id'], against: first['id'] });
    expect(String(report['markdown'])).toMatch(/^### /);
    expect(String(report['markdown'])).toContain('60 paired episodes');
  });
});
